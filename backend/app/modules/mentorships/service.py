"""Mentorship rules (E5, PRODUCT.md §3 "Mentorship"): the lifecycle, the message thread, and what each side sees.

A participant's change goes through `lock_own`, and an admin's through `_lock_as_admin`. Both hold the two
participants' user rows and lock the mentorship, so changes to one mentorship, its thread and its sessions happen
one at a time.
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.orm.interfaces import ORMOption

from app.common.clock import utcnow
from app.common.locks import get_for_update, hold_rows
from app.common.transitions import require_transition
from app.errors import conflict, not_found
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.accounts.schemas import PersonSummary
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.discovery import links
from app.modules.mentorships.constants import (
    ADMIN_TRANSITIONS,
    DEACTIVATION_END_REASON,
    LINKED_STATUSES,
    LIST_ORDER,
    ONE_OFF_COMPLETED_REASON,
    OPEN_REPORT_REASON,
    OPEN_STATUSES,
    PARTICIPANT_SUSPENDED_REASON,
    PARTICIPANT_TRANSITIONS,
    MentorshipAuditAction,
    MentorshipStatus,
)
from app.modules.mentorships.models import Mentorship, Message
from app.modules.mentorships.schemas import AdminMentorshipOut, MentorshipOut, MessageOut
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import MESSAGE_PREVIEW_CHARS, NotificationType
from app.modules.profiles import service as profiles
from app.modules.profiles.constants import Mode
from app.modules.profiles.models import MentorProfile
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import get_rules
from app.modules.safety.constants import ReportStatus
from app.modules.safety.models import Report
from app.modules.sessions.constants import SessionStatus
from app.modules.sessions.models import MentoringSession
from app.modules.sessions.views import session_views
from app.modules.tags.schemas import TagOut


def mentorship_page(mentorship_id: int) -> str:
    return f"/mentorships/{mentorship_id}"


def _audit(
    db: Session,
    actor_id: int | None,
    mentorship: Mentorship,
    action: MentorshipAuditAction,
    previous: MentorshipStatus | None = None,
    reason: str | None = None,
) -> None:
    audit.record(
        db,
        actor_id=actor_id,
        entity=AuditEntity.MENTORSHIP,
        entity_id=mentorship.id,
        action=action,
        from_status=previous,
        to_status=mentorship.status,
        reason=reason,
    )


# ---- Views -------------------------------------------------------------------------------


def _loaded() -> tuple[ORMOption, ...]:
    """What a view reads from a mentorship. Built on use: app/jobs.py imports this file before every model is loaded."""
    return (
        selectinload(Mentorship.student),
        selectinload(Mentorship.mentor),
        selectinload(Mentorship.request).selectinload(MentoringRequest.decision),
    )


def _next_session(sessions: Sequence[MentoringSession], now: datetime) -> MentoringSession | None:
    """The next booked session, or else the earliest proposal."""
    booked = [s for s in sessions if s.status == SessionStatus.SCHEDULED and s.scheduled_at >= now]
    proposed = [s for s in sessions if s.status == SessionStatus.PROPOSED]
    return min(booked or proposed, key=lambda s: (s.scheduled_at, s.id), default=None)


def _stale_since(db: Session) -> datetime:
    """An open mentorship with no activity since then is stale (R12, D-08)."""
    return utcnow() - timedelta(days=get_rules(db).stale_flag_days)


def _views(db: Session, mentorships: Sequence[Mentorship], viewer: User) -> list[MentorshipOut]:
    now = utcnow()
    stale_since = _stale_since(db)
    by_mentorship: defaultdict[int, list[MentoringSession]] = defaultdict(list)
    query = (
        select(MentoringSession)
        .where(MentoringSession.mentorship_id.in_([m.id for m in mentorships]))
        .options(selectinload(MentoringSession.proposed_by))
    )
    for session in db.scalars(query):
        by_mentorship[session.mentorship_id].append(session)
    upcoming = [s for s in (_next_session(by_mentorship[m.id], now) for m in mentorships) if s is not None]
    next_sessions = {view.mentorship_id: view for view in session_views(db, upcoming, viewer.id)}
    blocked = links.blocked_by(db, viewer.id)

    views = []
    for mentorship in mentorships:
        sessions = by_mentorship[mentorship.id]
        agreed = sum(s.confirmed_at is not None for s in sessions)
        views.append(
            MentorshipOut(
                id=mentorship.id,
                request_id=mentorship.request_id,
                mode=mentorship.mode,
                status=mentorship.status,
                started_at=mentorship.started_at,
                ended_at=mentorship.ended_at,
                end_reason=mentorship.end_reason,
                student=PersonSummary.model_validate(mentorship.student),
                mentor=PersonSummary.model_validate(mentorship.mentor),
                decision=TagOut.model_validate(mentorship.request.decision),
                last_activity_at=mentorship.last_activity_at,
                agreed_session_count=agreed,
                pending_proposals=sum(s.status == SessionStatus.PROPOSED for s in sessions),
                next_session=next_sessions.get(mentorship.id),
                one_off_used=mentorship.mode == Mode.ONE_OFF and agreed > 0,
                blocked_by_me=mentorship.other_participant(viewer.id) in blocked,
                is_stale=mentorship.status in OPEN_STATUSES and mentorship.last_activity_at <= stale_since,
            )
        )
    return views


# ---- Reading -----------------------------------------------------------------------------


def list_for(db: Session, user: User, status: MentorshipStatus | None = None) -> list[MentorshipOut]:
    """The user's mentorships: active, paused, suspended, completed, ended, then latest activity first."""
    query = select(Mentorship).where(or_(Mentorship.student_id == user.id, Mentorship.mentor_id == user.id)).options(*_loaded())
    if status is not None:
        query = query.where(Mentorship.status == status)
    newest_first = sorted(db.scalars(query), key=lambda m: (m.last_activity_at, m.id), reverse=True)
    return _views(db, sorted(newest_first, key=lambda m: LIST_ORDER.index(m.status)), user)


def own(db: Session, user: User, mentorship_id: int) -> Mentorship:
    """The user's own mentorship. Another pair's is 404, so its existence isn't revealed."""
    mentorship = db.get(Mentorship, mentorship_id, options=_loaded())
    if mentorship is None or user.id not in (mentorship.student_id, mentorship.mentor_id):
        raise not_found("That mentorship")
    return mentorship


def read(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _views(db, [own(db, user, mentorship_id)], user)[0]


def _any(db: Session, mentorship_id: int) -> Mentorship:
    """Anyone's mentorship, for an admin."""
    mentorship = db.get(Mentorship, mentorship_id)
    if mentorship is None:
        raise not_found("That mentorship")
    return mentorship


def read_as_admin(db: Session, mentorship_id: int) -> AdminMentorshipOut:
    return _admin_view(db, _any(db, mentorship_id))


def _admin_view(db: Session, mentorship: Mentorship) -> AdminMentorshipOut:
    """Its status and its number of agreed sessions, and nothing else (R9, D-12)."""
    agreed = db.scalar(
        select(func.count())
        .select_from(MentoringSession)
        .where(MentoringSession.mentorship_id == mentorship.id, MentoringSession.confirmed_at.is_not(None))
    )
    return AdminMentorshipOut(mentorship_status=mentorship.status, agreed_session_count=agreed or 0)


def count_stale(db: Session) -> int:
    """Open mentorships with no activity for stale_flag_days, for the admin's insights."""
    is_stale = (Mentorship.status.in_(OPEN_STATUSES), Mentorship.last_activity_at <= _stale_since(db))
    return db.scalar(select(func.count()).select_from(Mentorship).where(*is_stale)) or 0


# ---- Changing ----------------------------------------------------------------------------


def lock_own(db: Session, user: User, mentorship_id: int) -> Mentorship:
    """The user's own mentorship, locked until commit, with both participants' user rows held (common/locks.py)."""
    mentorship = own(db, user, mentorship_id)
    hold_rows(db, User, (mentorship.student_id, mentorship.mentor_id))
    locked = get_for_update(db, Mentorship, mentorship_id)
    assert locked is not None
    return locked


def touch(mentorship: Mentorship) -> None:
    """Records activity, which also lets the inactivity nudge be sent again later (R12)."""
    mentorship.last_activity_at = utcnow()
    mentorship.nudged_at = None


_DONE = {
    MentorshipAuditAction.PAUSE: "paused",
    MentorshipAuditAction.RESUME: "resumed",
    MentorshipAuditAction.COMPLETE: "completed",
    MentorshipAuditAction.END: "ended",
    MentorshipAuditAction.SUSPEND: "suspended",
    MentorshipAuditAction.REINSTATE: "reinstated",
}


def _move(
    db: Session,
    mentorship: Mentorship,
    actor_id: int | None,
    target: MentorshipStatus,
    action: MentorshipAuditAction,
    reason: str | None = None,
    allowed: Mapping[MentorshipStatus, frozenset[MentorshipStatus]] = PARTICIPANT_TRANSITIONS,
) -> None:
    """Changes a locked mentorship's status, with its audit row. The caller commits."""
    require_transition(
        allowed,
        mentorship.status,
        target,
        f"This mentorship is {mentorship.status.lower()}, so it can't be {_DONE[action]}.",
    )
    previous = mentorship.status
    mentorship.status = target
    if target in (MentorshipStatus.COMPLETED, MentorshipStatus.ENDED):
        mentorship.ended_at = utcnow()
        mentorship.end_reason = reason
    _audit(db, actor_id, mentorship, action, previous, reason)


def _change(
    db: Session,
    user: User,
    mentorship_id: int,
    target: MentorshipStatus,
    action: MentorshipAuditAction,
    news: str,
    reason: str | None = None,
) -> MentorshipOut:
    """A participant changes their mentorship's status, and the other participant is told."""
    mentorship = lock_own(db, user, mentorship_id)
    _move(db, mentorship, user.id, target, action, reason)
    if action == MentorshipAuditAction.RESUME:
        touch(mentorship)
    notifications.notify(
        db,
        mentorship.other_participant(user.id),
        NotificationType.MENTORSHIP_CHANGED,
        f"{user.name} {news}",
        link=mentorship_page(mentorship.id),
    )
    db.commit()
    return _views(db, [mentorship], user)[0]


def pause(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _change(db, user, mentorship_id, MentorshipStatus.PAUSED, MentorshipAuditAction.PAUSE, "paused your mentorship")


def resume(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    """PAUSED → ACTIVE. A paused mentorship already uses the mentor's place, so capacity isn't checked (R3)."""
    return _change(db, user, mentorship_id, MentorshipStatus.ACTIVE, MentorshipAuditAction.RESUME, "resumed your mentorship")


def complete(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _change(
        db, user, mentorship_id, MentorshipStatus.COMPLETED, MentorshipAuditAction.COMPLETE, "marked your mentorship complete"
    )


def end(db: Session, user: User, mentorship_id: int, reason: str) -> MentorshipOut:
    return _change(db, user, mentorship_id, MentorshipStatus.ENDED, MentorshipAuditAction.END, "ended your mentorship", reason)


def complete_one_off(db: Session, mentorship: Mentorship) -> None:
    """The system completes a locked one-off mentorship once its call is completed (PRODUCT.md §3). The caller commits.

    A SUSPENDED one stays suspended for the admin who is reviewing it.
    """
    if mentorship.mode == Mode.ONE_OFF and mentorship.status in OPEN_STATUSES:
        _move(db, mentorship, None, MentorshipStatus.COMPLETED, MentorshipAuditAction.COMPLETE, ONE_OFF_COMPLETED_REASON)


# ---- What an admin changes (E6) ------------------------------------------------------------


def _lock_as_admin(db: Session, mentorship_id: int) -> Mentorship:
    """`lock_own` for an admin."""
    mentorship = _any(db, mentorship_id)
    hold_rows(db, User, (mentorship.student_id, mentorship.mentor_id))
    locked = get_for_update(db, Mentorship, mentorship_id)
    assert locked is not None
    return locked


def _tell_both(db: Session, mentorship: Mentorship, news: str) -> None:
    for user_id in (mentorship.student_id, mentorship.mentor_id):
        notifications.notify(db, user_id, NotificationType.MENTORSHIP_CHANGED, news, link=mentorship_page(mentorship.id))


def _suspension_reason(db: Session, mentorship: Mentorship) -> str | None:
    """Why an admin may suspend this mentorship now: an open report, or a suspended participant. None if they can't."""
    pair = (mentorship.student_id, mentorship.mentor_id)
    reported = exists().where(
        Report.status == ReportStatus.OPEN,
        or_(
            Report.mentorship_id == mentorship.id,
            and_(Report.reporter_id.in_(pair), Report.reported_user_id.in_(pair)),
        ),
    )
    if db.scalar(select(reported)):
        return OPEN_REPORT_REASON
    if db.scalar(select(exists().where(User.id.in_(pair), User.account_status == AccountStatus.SUSPENDED))):
        return PARTICIPANT_SUSPENDED_REASON
    return None


def suspend_as_admin(db: Session, admin: User, mentorship_id: int) -> AdminMentorshipOut:
    """ACTIVE or PAUSED → SUSPENDED, while an admin looks into a report. Frees the mentor's place. Notifies both."""
    mentorship = _lock_as_admin(db, mentorship_id)
    reason = _suspension_reason(db, mentorship)
    if reason is None:
        raise conflict(
            "INVALID_TRANSITION", "A mentorship can only be suspended for an open report or a suspended participant."
        )
    _move(db, mentorship, admin.id, MentorshipStatus.SUSPENDED, MentorshipAuditAction.SUSPEND, reason, ADMIN_TRANSITIONS)
    _tell_both(db, mentorship, "Your mentorship is suspended while an admin reviews a report")
    db.commit()
    return _admin_view(db, mentorship)


def reinstate_as_admin(db: Session, admin: User, mentorship_id: int) -> AdminMentorshipOut:
    """SUSPENDED → ACTIVE, even if it was paused before. Notifies both.

    A suspended mentorship doesn't count towards the mentor's capacity (R3) or the student's ongoing limit (R4), so
    either may have filled up since. The locks are the ones accepting a request takes, so the two can't race.
    """
    mentorship = _any(db, mentorship_id)
    get_for_update(db, User, mentorship.student_id)
    hold_rows(db, User, [mentorship.mentor_id])
    profile = get_for_update(db, MentorProfile, mentorship.mentor_id)
    locked = get_for_update(db, Mentorship, mentorship_id)
    assert profile is not None and locked is not None

    _move(db, locked, admin.id, MentorshipStatus.ACTIVE, MentorshipAuditAction.REINSTATE, allowed=ADMIN_TRANSITIONS)
    # Both counts below include this mentorship now. A refusal leaves nothing saved.
    if profiles.places_used(db, locked.mentor_id) > profile.capacity:
        raise conflict(
            "MENTOR_FULL",
            f"{locked.mentor.name} is at capacity ({profile.capacity} of {profile.capacity}), so this mentorship can't be "
            "reinstated until they have a free place.",
        )
    limit = get_rules(db).ongoing_mentorship_limit
    if locked.mode == Mode.ONGOING and links.student_links(db, locked.student_id).ongoing_count > limit:
        raise conflict(
            "ONGOING_LIMIT",
            f"{locked.student.name} already has {limit} ongoing mentorships, the most allowed, so this one can't be reinstated.",
        )
    touch(locked)
    _tell_both(db, locked, "Your mentorship is active again")
    db.commit()
    return _admin_view(db, locked)


def end_as_admin(db: Session, admin: User, mentorship_id: int, reason: str) -> AdminMentorshipOut:
    """SUSPENDED → ENDED, with a reason both participants see. Notifies both."""
    mentorship = _lock_as_admin(db, mentorship_id)
    _move(db, mentorship, admin.id, MentorshipStatus.ENDED, MentorshipAuditAction.END, reason, ADMIN_TRANSITIONS)
    _tell_both(db, mentorship, "An admin ended your mentorship")
    db.commit()
    return _admin_view(db, mentorship)


# ---- The message thread (US-06, R7) --------------------------------------------------------


def _message_view(message: Message) -> MessageOut:
    return MessageOut(
        id=message.id,
        mentorship_id=message.mentorship_id,
        sender=PersonSummary.model_validate(message.sender),
        body=message.body,
        created_at=message.created_at,
    )


def list_messages(db: Session, user: User, mentorship_id: int) -> list[MessageOut]:
    """The whole thread, oldest first. It stays readable after the mentorship closes."""
    mentorship = own(db, user, mentorship_id)
    query = (
        select(Message)
        .where(Message.mentorship_id == mentorship.id)
        .options(selectinload(Message.sender))
        .order_by(Message.created_at, Message.id)
    )
    return [_message_view(message) for message in db.scalars(query)]


def _preview(body: str) -> str:
    return body if len(body) <= MESSAGE_PREVIEW_CHARS else f"{body[: MESSAGE_PREVIEW_CHARS - 1].rstrip()}…"


def post_message(db: Session, user: User, mentorship_id: int, body: str) -> MessageOut:
    mentorship = lock_own(db, user, mentorship_id)
    if mentorship.status not in OPEN_STATUSES:
        suspended = mentorship.status == MentorshipStatus.SUSPENDED
        raise conflict(
            "THREAD_CLOSED",
            "This mentorship is suspended while an admin reviews it."
            if suspended
            else "This mentorship is closed. The thread is read-only.",
        )
    other_id = mentorship.other_participant(user.id)
    if links.is_blocked_pair(db, user.id, other_id):
        raise conflict("BLOCKED", "You can't message this person.")

    message = Message(mentorship_id=mentorship.id, sender=user, body=body, created_at=utcnow())
    db.add(message)
    touch(mentorship)
    notifications.notify(
        db,
        other_id,
        NotificationType.NEW_MESSAGE,
        f"New message from {user.name}",
        _preview(body),
        link=mentorship_page(mentorship.id),
    )
    db.commit()
    return _message_view(message)


# ---- Starting one, and when a participant leaves (R10) ---------------------------------------


def start(db: Session, request: MentoringRequest, actor_id: int, now: datetime) -> Mentorship:
    """An ACTIVE mentorship of the request's mode, with its CREATE audit row. The caller commits."""
    mentorship = Mentorship(
        request_id=request.id,
        student_id=request.student_id,
        mentor_id=request.mentor_id,
        mode=request.mode,
        status=MentorshipStatus.ACTIVE,
        started_at=now,
        last_activity_at=now,
    )
    db.add(mentorship)
    db.flush()
    _audit(db, actor_id, mentorship, MentorshipAuditAction.CREATE)
    return mentorship


def linked_students(db: Session, mentor_id: int) -> set[int]:
    """The students in this mentor's ACTIVE, PAUSED and SUSPENDED mentorships."""
    query = select(Mentorship.student_id).where(Mentorship.mentor_id == mentor_id, Mentorship.status.in_(LINKED_STATUSES))
    return set(db.scalars(query))


def suspend_all_for(db: Session, admin_id: int, user_id: int) -> None:
    """R10: an admin suspended a participant, so their ACTIVE and PAUSED mentorships are suspended. The caller commits."""
    query = (
        select(Mentorship)
        .where(or_(Mentorship.student_id == user_id, Mentorship.mentor_id == user_id), Mentorship.status.in_(OPEN_STATUSES))
        .order_by(Mentorship.id)
        .with_for_update()
    )
    for mentorship in db.scalars(query):
        _move(
            db,
            mentorship,
            admin_id,
            MentorshipStatus.SUSPENDED,
            MentorshipAuditAction.SUSPEND,
            PARTICIPANT_SUSPENDED_REASON,
            ADMIN_TRANSITIONS,
        )
        notifications.notify(
            db,
            mentorship.other_participant(user_id),
            NotificationType.MENTORSHIP_CHANGED,
            "Your mentorship is suspended while an admin reviews an account",
            link=mentorship_page(mentorship.id),
        )


def end_all_for(db: Session, user_id: int) -> None:
    """R10: a participant deactivated, so their ACTIVE, PAUSED and SUSPENDED mentorships end. The caller commits."""
    now = utcnow()
    query = (
        select(Mentorship)
        .where(or_(Mentorship.student_id == user_id, Mentorship.mentor_id == user_id), Mentorship.status.in_(LINKED_STATUSES))
        .order_by(Mentorship.id)
        .with_for_update()
    )
    for mentorship in db.scalars(query):
        previous = mentorship.status
        mentorship.status = MentorshipStatus.ENDED
        mentorship.ended_at = now
        mentorship.end_reason = DEACTIVATION_END_REASON
        _audit(db, None, mentorship, MentorshipAuditAction.END, previous, DEACTIVATION_END_REASON)
        notifications.notify(
            db,
            mentorship.other_participant(user_id),
            NotificationType.MENTORSHIP_CHANGED,
            "A mentorship ended because the other participant left",
            link=mentorship_page(mentorship.id),
        )
