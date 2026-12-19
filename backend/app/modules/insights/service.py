"""Admin insights (E6, US-09, US-11), worked out from the current rows on every read.

The queries select ids, statuses, times and ratings, never message, note, agenda or comment text (D-12).
"""

import csv
import io
import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import ColumnElement, case, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from app.common.clock import utcnow
from app.common.numbers import median_days, one_decimal
from app.modules.accounts.constants import AccountStatus, Role, VerificationStatus
from app.modules.accounts.models import SignIn, User
from app.modules.accounts.schemas import PersonSummary
from app.modules.discovery import links
from app.modules.discovery import service as discovery
from app.modules.discovery.constants import Availability
from app.modules.discovery.schemas import RatingSummary
from app.modules.insights import progress
from app.modules.insights.bands import mentor_band
from app.modules.insights.constants import (
    ACTIVITY_TIMEZONE,
    ACTIVITY_WEEKS,
    BAND_ORDER,
    CSV_COLUMNS,
    DEMAND_TAG_TYPES,
    EXPIRED_BUCKET,
    ENGAGEMENT_MIN_WEEKS,
    PERIOD_DAYS,
    RATING_PRIOR_FALLBACK,
    RECENT_DAYS,
    REPLY_BUCKETS,
    SIGN_IN_DAYS,
    InsightsPeriod,
)
from app.modules.insights.schemas import (
    ActivityInsight,
    ActivityWeek,
    DayCount,
    FeedbackInsight,
    FunnelInsight,
    MentorLoadInsight,
    MentorLoadRow,
    MentorPerformanceRow,
    PerformanceInsight,
    RatingCount,
    ReplyBucket,
    ResponseTimeInsight,
    StudentPerformanceRow,
    StudentProgress,
    UnmetDemandRow,
)
from app.modules.mentorships import service as mentorships
from app.modules.mentorships.constants import OPEN_STATUSES, MentorshipStatus
from app.modules.mentorships.models import Mentorship, Message
from app.modules.profiles import service as profiles
from app.modules.profiles.models import ProfileTag
from app.modules.requests.constants import REPLIED_STATUSES, RequestStatus
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import Rules, get_rules
from app.modules.sessions.constants import RATING_MAX, RATING_MIN, MissedBy, SessionStatus
from app.modules.sessions.models import Feedback, MentoringSession, SessionMiss
from app.modules.tags.models import Tag
from app.modules.tags.schemas import TagOut


def _within(period: InsightsPeriod, column: InstrumentedAttribute[datetime]) -> list[ColumnElement[bool]]:
    """The conditions that keep rows whose `column` falls in the period: none for ALL."""
    days = PERIOD_DAYS.get(period)
    return [] if days is None else [column >= utcnow() - timedelta(days=days)]


# ---- Requests ----------------------------------------------------------------------------


def funnel(db: Session, period: InsightsPeriod) -> FunnelInsight:
    """How far the requests sent in the period got, whenever the later steps happened."""
    sent = _within(period, MentoringRequest.created_at)
    outcomes = dict.fromkeys(RequestStatus, 0)
    by_status = select(MentoringRequest.status, func.count()).where(*sent).group_by(MentoringRequest.status)
    for status, count in db.execute(by_status):
        outcomes[status] = count
    agreed_sessions = db.scalars(
        select(func.count())
        .select_from(MentoringSession)
        .join(Mentorship, Mentorship.id == MentoringSession.mentorship_id)
        .join(MentoringRequest, MentoringRequest.id == Mentorship.request_id)
        .where(MentoringSession.confirmed_at.is_not(None), *sent)
        .group_by(Mentorship.id)
    ).all()
    return FunnelInsight(
        requests=sum(outcomes.values()),
        accepted=outcomes[RequestStatus.ACCEPTED],
        first_session=len(agreed_sessions),
        continued=sum(count >= 2 for count in agreed_sessions),
        outcomes=outcomes,
    )


def response_times(db: Session, period: InsightsPeriod) -> ResponseTimeInsight:
    """How long mentors took to accept or decline the requests sent in the period, and how many got no reply."""
    sent = _within(period, MentoringRequest.created_at)
    replies = [
        decided_at - created_at
        for created_at, decided_at in db.execute(
            select(MentoringRequest.created_at, MentoringRequest.decided_at).where(
                MentoringRequest.status.in_(REPLIED_STATUSES), MentoringRequest.decided_at.is_not(None), *sent
            )
        )
    ]
    expired = db.scalar(
        select(func.count()).select_from(MentoringRequest).where(MentoringRequest.status == RequestStatus.EXPIRED, *sent)
    )
    days = [reply / timedelta(days=1) for reply in replies]
    buckets = [
        ReplyBucket(label=label, count=sum(start <= day < end for day in days)) for label, start, end in REPLY_BUCKETS
    ]
    return ResponseTimeInsight(
        median_days=median_days(replies), buckets=[*buckets, ReplyBucket(label=EXPIRED_BUCKET, count=expired or 0)]
    )


# ---- Mentors' places ---------------------------------------------------------------------


def mentor_load(db: Session) -> MentorLoadInsight:
    """Every mentor students can find (R5) with the places they've used (R3), fullest first."""
    found = discovery.discoverable_mentors(db)
    places = profiles.places_used_by(db, [user.id for user, _ in found])
    found.sort(key=lambda row: (-places[row[0].id] / row[1].capacity, row[0].name.lower(), row[0].id))
    rows = [
        MentorLoadRow(
            mentor=PersonSummary.model_validate(user),
            places_used=places[user.id],
            capacity=profile.capacity,
            availability=discovery.availability(profile, places[user.id]),
        )
        for user, profile in found
    ]
    return MentorLoadInsight(rows=rows, stale_mentorships=mentorships.count_stale(db))


def unmet_demand(db: Session) -> list[UnmetDemandRow]:
    """The pathways and domains students chose that no mentor with a free place covers, most wanted first."""
    wanted_by = {
        tag_id: count
        for tag_id, count in db.execute(
            select(ProfileTag.tag_id, func.count())
            .join(User, User.id == ProfileTag.user_id)
            .where(
                User.role == Role.STUDENT,
                User.verification_status == VerificationStatus.VERIFIED,
                User.account_status == AccountStatus.ACTIVE,
            )
            .group_by(ProfileTag.tag_id)
        )
    }
    found = discovery.discoverable_mentors(db)
    mentor_ids = [user.id for user, _ in found]
    places, chosen = profiles.places_used_by(db, mentor_ids), profiles.tags_by_user(db, mentor_ids)
    mentors_total: Counter[int] = Counter()
    mentors_with_room: Counter[int] = Counter()
    for user, profile in found:
        tag_ids = [tag.id for tag in chosen[user.id]]
        mentors_total.update(tag_ids)
        if discovery.availability(profile, places[user.id]) == Availability.OPEN:
            mentors_with_room.update(tag_ids)

    tags = db.scalars(select(Tag).where(Tag.active.is_(True), Tag.type.in_(DEMAND_TAG_TYPES), Tag.id.in_(wanted_by)))
    unmet = [
        UnmetDemandRow(
            tag=TagOut.model_validate(tag),
            students=wanted_by[tag.id],
            mentors_total=mentors_total[tag.id],
            mentors_with_room=0,
        )
        for tag in tags
        if not mentors_with_room[tag.id]
    ]
    return sorted(unmet, key=lambda row: (-row.students, row.tag.id))


# ---- Ratings -----------------------------------------------------------------------------


def feedback(db: Session, period: InsightsPeriod) -> FeedbackInsight:
    """The ratings given in the period, by students and mentors alike."""
    query = select(Feedback.rating, func.count()).where(*_within(period, Feedback.created_at)).group_by(Feedback.rating)
    given = {rating: count for rating, count in db.execute(query)}
    count = sum(given.values())
    total = sum(rating * times for rating, times in given.items())
    return FeedbackInsight(
        average=one_decimal(total / count) if count else None,
        count=count,
        distribution=[
            RatingCount(rating=rating, count=given.get(rating, 0)) for rating in range(RATING_MAX, RATING_MIN - 1, -1)
        ],
    )


# ---- Who's doing well, and who needs support ----------------------------------------------


@dataclass
class _Received:
    """The requests one mentor was sent in the period."""

    total: int = 0
    expired: int = 0
    reply_times: list[timedelta] = field(default_factory=list)  # One for each accepted or declined.


def _received_by_mentor(db: Session, period: InsightsPeriod) -> defaultdict[int, _Received]:
    found: defaultdict[int, _Received] = defaultdict(_Received)
    query = select(
        MentoringRequest.mentor_id, MentoringRequest.status, MentoringRequest.created_at, MentoringRequest.decided_at
    ).where(*_within(period, MentoringRequest.created_at))
    for mentor_id, status, created_at, decided_at in db.execute(query):
        received = found[mentor_id]
        received.total += 1
        received.expired += status == RequestStatus.EXPIRED
        if status in REPLIED_STATUSES and decided_at is not None:
            received.reply_times.append(decided_at - created_at)
    return found


def _due_sessions(db: Session, period: InsightsPeriod) -> defaultdict[int, Counter[SessionStatus]]:
    """Each participant's COMPLETED and MISSED sessions that were due in the period. A mentor's count has every missed
    session; a student's only those the mentor marked as missed by the student, by both, or before that was asked."""
    found: defaultdict[int, Counter[SessionStatus]] = defaultdict(Counter)
    query = (
        select(Mentorship.mentor_id, Mentorship.student_id, MentoringSession.status, SessionMiss.missed_by, func.count())
        .join(Mentorship, Mentorship.id == MentoringSession.mentorship_id)
        .outerjoin(SessionMiss, SessionMiss.session_id == MentoringSession.id)
        .where(
            MentoringSession.status.in_([SessionStatus.COMPLETED, SessionStatus.MISSED]),
            *_within(period, MentoringSession.scheduled_at),
        )
        .group_by(Mentorship.mentor_id, Mentorship.student_id, MentoringSession.status, SessionMiss.missed_by)
    )
    for mentor_id, student_id, status, missed_by, count in db.execute(query):
        found[mentor_id][status] += count
        if missed_by != MissedBy.MENTOR:
            found[student_id][status] += count
    return found


def _ratings_about(db: Session, period: InsightsPeriod, rules: Rules) -> dict[int, RatingSummary]:
    """The ratings each person was given in the period. A rating is about the participant who didn't give it."""
    rated_id = case((Feedback.given_by_id == Mentorship.student_id, Mentorship.mentor_id), else_=Mentorship.student_id)
    query = (
        select(rated_id, func.count(), func.sum(Feedback.rating))
        .select_from(Feedback)
        .join(MentoringSession, MentoringSession.id == Feedback.session_id)
        .join(Mentorship, Mentorship.id == MentoringSession.mentorship_id)
        .where(*_within(period, Feedback.created_at))
        .group_by(rated_id)
    )
    return {user_id: links.summarise_ratings(count, total, rules) for user_id, count, total in db.execute(query)}


def _sessions_rated(db: Session, period: InsightsPeriod) -> dict[int, int]:
    """How many of the COMPLETED sessions due in the period each person has rated, whenever they did."""
    query = (
        select(Feedback.given_by_id, func.count())
        .join(MentoringSession, MentoringSession.id == Feedback.session_id)
        .where(MentoringSession.status == SessionStatus.COMPLETED, *_within(period, MentoringSession.scheduled_at))
        .group_by(Feedback.given_by_id)
    )
    return {user_id: count for user_id, count in db.execute(query)}


def _share(done: int, not_done: int) -> float | None:
    """done / (done + not_done), or None when there was nothing to do."""
    return done / (done + not_done) if done + not_done else None


def performance(db: Session, period: InsightsPeriod) -> PerformanceInsight:
    """Every verified mentor, and every verified student with a mentorship, banded on their results in the period.

    Requests count by when they were sent, sessions by when they were due and ratings by when they were given.
    Suspended accounts are included and deactivated ones aren't.
    """
    people = db.scalars(
        select(User).where(
            User.role.in_([Role.MENTOR, Role.STUDENT]),
            User.verification_status == VerificationStatus.VERIFIED,
            User.account_status != AccountStatus.DEACTIVATED,
        )
    ).all()
    rules = get_rules(db)
    received, sessions = _received_by_mentor(db, period), _due_sessions(db, period)
    ratings, rated = _ratings_about(db, period, rules), _sessions_rated(db, period)
    unrated = links.summarise_ratings(0, 0, rules)

    mentors: list[MentorPerformanceRow] = []
    for user in (user for user in people if user.role == Role.MENTOR):
        asked, held = received[user.id], sessions[user.id]
        answered, rating = len(asked.reply_times), ratings.get(user.id, unrated)
        band, reasons = mentor_band(rating, answered, asked.expired)
        mentors.append(
            MentorPerformanceRow(
                mentor=PersonSummary.model_validate(user),
                band=band,
                reasons=reasons,
                rating=rating,
                requests_received=asked.total,
                requests_answered=answered,
                requests_expired=asked.expired,
                reply_rate=_share(answered, asked.expired),
                median_reply_days=median_days(asked.reply_times),
                sessions_completed=held[SessionStatus.COMPLETED],
                sessions_missed=held[SessionStatus.MISSED],
            )
        )
    mentors.sort(
        key=lambda row: (
            BAND_ORDER[row.band],
            -(row.rating.average or 0),
            -(row.reply_rate or 0),
            row.mentor.name.lower(),
            row.mentor.id,
        )
    )

    verified_students = [user for user in people if user.role == Role.STUDENT]
    with_mentorship = set(db.scalars(select(Mentorship.student_id).distinct()))
    listed = [user for user in verified_students if user.id in with_mentorship]
    assessed = _progress(db, [user.id for user in listed], rules)
    students: list[StudentPerformanceRow] = []
    for user in listed:
        completed, missed = sessions[user.id][SessionStatus.COMPLETED], sessions[user.id][SessionStatus.MISSED]
        found, recent = assessed[user.id]
        students.append(
            StudentPerformanceRow(
                student=PersonSummary.model_validate(user),
                band=found.band,
                reasons=found.reasons,
                progress=StudentProgress(
                    index=found.index,
                    trend=found.trend,
                    flags=found.flags,
                    attendance=_three_places(found.attendance),
                    rating=_three_places(found.rating),
                    engagement=_three_places(found.engagement),
                    initiative=_three_places(found.initiative),
                ),
                sessions_completed=completed,
                sessions_missed=missed,
                attendance=_share(completed, missed),
                rating=ratings.get(user.id, unrated),
                feedback_given=rated.get(user.id, 0),
                recent_activity=recent,
            )
        )
    students.sort(
        key=lambda row: (
            BAND_ORDER[row.band],
            -(row.progress.index if row.progress.index is not None else -1),
            row.student.name.lower(),
            row.student.id,
        )
    )
    return PerformanceInsight(
        mentors=mentors, students=students, students_without_mentorship=len(verified_students) - len(students)
    )


# ---- The Progress Index (PROGRESS-TRACKING.md) ----------------------------------------------


def _three_places(part: float | None) -> float | None:
    return None if part is None else round(part, 3)


def _monday(moment: datetime) -> date:
    """The Monday of the India-time week `moment` falls in."""
    day = _local_day(moment)
    return day - timedelta(days=day.weekday())


def _progress(db: Session, student_ids: list[int], rules: Rules) -> dict[int, tuple[progress.Progress, list[DayCount]]]:
    """Each student's Progress Index, from all their history up to now, and what they did on each recent day: counts
    and dates only, never what anyone wrote (D-12), and no sign-ins (D-16)."""
    if not student_ids:
        return {}
    now = utcnow()
    mentorships_of: defaultdict[int, list[Any]] = defaultdict(list)
    student_of: dict[int, int] = {}
    for row in db.execute(
        select(Mentorship.id, Mentorship.student_id, Mentorship.status, Mentorship.started_at, Mentorship.ended_at).where(
            Mentorship.student_id.in_(student_ids)
        )
    ):
        mentorships_of[row.student_id].append(row)
        student_of[row.id] = row.student_id
    sessions_of: defaultdict[int, list[Any]] = defaultdict(list)
    for row in db.execute(
        select(
            MentoringSession.id,
            MentoringSession.mentorship_id,
            MentoringSession.status,
            MentoringSession.scheduled_at,
            MentoringSession.confirmed_at,
            MentoringSession.proposed_by_id,
            SessionMiss.missed_by,
        )
        .outerjoin(SessionMiss, SessionMiss.session_id == MentoringSession.id)
        .where(MentoringSession.mentorship_id.in_(student_of))
    ):
        sessions_of[student_of[row.mentorship_id]].append(row)
    session_student = {row.id: student for student, rows in sessions_of.items() for row in rows}
    ratings_of: defaultdict[int, list[int]] = defaultdict(list)
    feedback_by: defaultdict[int, list[Any]] = defaultdict(list)
    for row in db.execute(
        select(Feedback.session_id, Feedback.given_by_id, Feedback.rating, Feedback.created_at).where(
            Feedback.session_id.in_(session_student)
        )
    ):
        student = session_student[row.session_id]
        if row.given_by_id == student:
            feedback_by[student].append(row)
        else:
            ratings_of[student].append(row.rating)
    messages_by: defaultdict[int, list[datetime]] = defaultdict(list)
    for sender_id, created_at in db.execute(
        select(Message.sender_id, Message.created_at).where(Message.sender_id.in_(student_ids))
    ):
        messages_by[sender_id].append(created_at)
    mentor_ratings = (
        select(func.avg(Feedback.rating))
        .join(MentoringSession, MentoringSession.id == Feedback.session_id)
        .join(Mentorship, Mentorship.id == MentoringSession.mentorship_id)
        .where(Feedback.given_by_id == Mentorship.mentor_id)
    )
    rating_mean = db.scalar(mentor_ratings)

    evidence: dict[int, progress.Evidence] = {}
    recent: dict[int, list[DayCount]] = {}
    for student in student_ids:
        mentorships = mentorships_of[student]
        sessions = sessions_of[student]
        completed = [row for row in sessions if row.status == SessionStatus.COMPLETED]
        agreed = [row for row in sessions if row.confirmed_at is not None]
        evidence[student] = progress.Evidence(
            completed=len(completed),
            # Only the student's own misses count against them. One marked before `missed_by` was asked counts.
            missed=sum(row.status == SessionStatus.MISSED and row.missed_by != MissedBy.MENTOR for row in sessions),
            ratings=ratings_of[student],
            weeks=_weekly_activity(now, mentorships, completed, messages_by[student], feedback_by[student]),
            active=any(row.status == MentorshipStatus.ACTIVE for row in mentorships),
            overdue=_overdue(now, mentorships, sessions),
            agreed=len(agreed),
            proposed=sum(row.proposed_by_id == student for row in agreed),
        )
        recent[student] = _recent_activity(now, completed, messages_by[student], feedback_by[student])
    baselines = sorted(
        progress.baseline(found.weeks)[0] for found in evidence.values() if len(found.weeks) >= ENGAGEMENT_MIN_WEEKS
    )
    platform = progress.Platform(
        rating_mean=float(rating_mean) if rating_mean is not None else RATING_PRIOR_FALLBACK,
        activity_median=statistics.median(baselines) if baselines else 0.0,
        rating_min_count=rules.rating_min_count,
    )
    return {student: (progress.assess(found, platform), recent[student]) for student, found in evidence.items()}


def _recent_activity(now: datetime, completed: list[Any], messages: list[datetime], feedback_given: list[Any]) -> list[DayCount]:
    """Sessions held, messages sent and feedback given on each of the last RECENT_DAYS days in India time."""
    today = _local_day(now)
    counts = Counter(
        _local_day(moment)
        for moment in (*(row.scheduled_at for row in completed), *messages, *(row.created_at for row in feedback_given))
    )
    days = (today - timedelta(days=back) for back in range(RECENT_DAYS - 1, -1, -1))
    return [DayCount(date=day, count=counts[day]) for day in days]


def _weekly_activity(
    now: datetime, mentorships: list[Any], completed: list[Any], messages: list[datetime], feedback_given: list[Any]
) -> list[float]:
    """Activity in each complete India-time week from the one their first mentorship began in. With no open
    mentorship left, the weeks stop at the one the last ended in, so a finished student doesn't look like they stopped."""
    if not mentorships:
        return []
    this_week = _monday(now)
    if any(row.status in OPEN_STATUSES for row in mentorships):
        end = this_week
    else:
        last_end = max(row.ended_at or now for row in mentorships)
        end = min(this_week, _monday(last_end) + timedelta(weeks=1))
    sessions = Counter(_monday(row.scheduled_at) for row in completed)
    sent = Counter(_monday(moment) for moment in messages)
    rated = Counter(_monday(row.created_at) for row in feedback_given)
    week = _monday(min(row.started_at for row in mentorships))
    weeks: list[float] = []
    while week < end:
        weeks.append(progress.weekly_activity(sessions[week], sent[week], rated[week]))
        week += timedelta(weeks=1)
    return weeks


def _overdue(now: datetime, mentorships: list[Any], sessions: list[Any]) -> progress.Overdue | None:
    """What the overdue-session flag needs, from the student's ACTIVE mentorships. None without one, or when a
    session in one is already booked."""
    active = {row.id: row for row in mentorships if row.status == MentorshipStatus.ACTIVE}
    if not active:
        return None
    theirs = [row for row in sessions if row.mentorship_id in active]
    if any(row.status == SessionStatus.SCHEDULED and row.scheduled_at > now for row in theirs):
        return None
    start = min(row.started_at for row in active.values())
    held = [row.scheduled_at for row in theirs if row.status == SessionStatus.COMPLETED]
    day = timedelta(days=1)
    return progress.Overdue(
        sessions=len(held), active_days=(now - start) / day, days_since=(now - max(held, default=start)) / day
    )


# ---- Activity over time (D-16) ---------------------------------------------------------------


def _local_day(moment: datetime) -> date:
    return moment.astimezone(ACTIVITY_TIMEZONE).date()


def _start_of(day: date) -> datetime:
    """Midnight India time at the start of `day`."""
    return datetime.combine(day, time(), ACTIVITY_TIMEZONE)


def _per_week(db: Session, column: InstrumentedAttribute[Any], since: date, *where: ColumnElement[bool]) -> Counter[date]:
    """How many rows have `column` in each week from `since`, keyed by the week's Monday."""
    counts: Counter[date] = Counter()
    for moment in db.scalars(select(column).where(column >= _start_of(since), *where)):
        day = _local_day(moment)
        counts[day - timedelta(days=day.weekday())] += 1
    return counts


def activity(db: Session) -> ActivityInsight:
    """Students signing in each day for the last 30 days, and sign-ups, verifications, requests and agreed sessions
    each week for the last 12. Days and weeks are India time."""
    today = _local_day(utcnow())
    days = [today - timedelta(days=back) for back in range(SIGN_IN_DAYS - 1, -1, -1)]
    sign_ins = db.execute(
        select(SignIn.user_id, SignIn.signed_in_at)
        .join(User, User.id == SignIn.user_id)
        .where(User.role == Role.STUDENT, SignIn.signed_in_at >= _start_of(days[0]))
    ).all()
    students_by_day: defaultdict[date, set[int]] = defaultdict(set)
    for user_id, moment in sign_ins:
        students_by_day[_local_day(moment)].add(user_id)
    students_total = db.scalar(
        select(func.count()).where(User.role == Role.STUDENT, User.account_status == AccountStatus.ACTIVE)
    )

    this_week = today - timedelta(days=today.weekday())
    weeks = [this_week - timedelta(weeks=back) for back in range(ACTIVITY_WEEKS - 1, -1, -1)]
    not_admin = User.role != Role.ADMIN
    sign_ups = _per_week(db, User.created_at, weeks[0], not_admin)
    verified = _per_week(db, User.verified_at, weeks[0], not_admin)
    requests = _per_week(db, MentoringRequest.created_at, weeks[0])
    sessions = _per_week(db, MentoringSession.confirmed_at, weeks[0])
    return ActivityInsight(
        student_sign_ins=[DayCount(date=day, count=len(students_by_day[day])) for day in days],
        students_signed_in=len({user_id for user_id, _ in sign_ins}),
        students_total=students_total or 0,
        weeks=[
            ActivityWeek(
                week_start=week,
                sign_ups=sign_ups[week],
                verified=verified[week],
                requests=requests[week],
                sessions=sessions[week],
            )
            for week in weeks
        ],
    )


# ---- Export ------------------------------------------------------------------------------


def _cell(value: object) -> str:
    """One CSV cell. People choose their own names, so text a spreadsheet would run as a formula gets a leading quote."""
    text = "" if value is None else str(value)
    return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


def export_csv(db: Session, period: InsightsPeriod) -> str:
    """All the insights as one CSV of section, metric and value."""
    requests, times, ratings = funnel(db, period), response_times(db, period), feedback(db, period)
    load, results, recent = mentor_load(db), performance(db, period), activity(db)
    weekly = {"sign-ups": "sign_ups", "verified": "verified", "requests": "requests", "agreed sessions": "sessions"}
    rows: list[tuple[str, str, object]] = [
        ("funnel", "requests sent", requests.requests),
        ("funnel", "accepted", requests.accepted),
        ("funnel", "first agreed session", requests.first_session),
        ("funnel", "continued after first session", requests.continued),
        *(("request outcome", status.value, count) for status, count in requests.outcomes.items()),
        ("response time", "median days", times.median_days),
        *(("response time", bucket.label, bucket.count) for bucket in times.buckets),
        ("feedback", "average rating", ratings.average),
        ("feedback", "ratings", ratings.count),
        ("activity", "stale mentorships", load.stale_mentorships),
        # Activity over time has fixed windows, whatever the period.
        ("activity", "students signed in, last 30 days", recent.students_signed_in),
        ("activity", "student accounts", recent.students_total),
        *(("students signing in", day.date.isoformat(), day.count) for day in recent.student_sign_ins),
        *(
            ("weekly activity", f"week of {week.week_start.isoformat()}: {label}", getattr(week, field))
            for week in recent.weeks
            for label, field in weekly.items()
        ),
        # "1 of 2", because a spreadsheet would read 1/2 as a date.
        *(("mentor load", row.mentor.name, f"{row.places_used} of {row.capacity}") for row in load.rows),
        *(("unmet demand", row.tag.name, row.students) for row in unmet_demand(db)),
        *(("mentor performance", row.mentor.name, row.band.value) for row in results.mentors),
        *(("student performance", row.student.name, row.band.value) for row in results.students),
        # As of now, whatever the period. Blank with no data yet.
        *(("student progress index", row.student.name, row.progress.index) for row in results.students),
        *(
            ("student progress flag", row.student.name, flag.value)
            for row in results.students
            for flag in row.progress.flags
        ),
    ]
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    writer.writerows([_cell(value) for value in row] for row in rows)
    return out.getvalue()
