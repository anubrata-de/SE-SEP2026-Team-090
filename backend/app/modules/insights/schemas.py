"""What the insights page shows. Field names match frontend/src/types/models.ts. Counts and ratings only (D-12)."""

import datetime as dt

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.discovery.constants import Availability
from app.modules.discovery.schemas import RatingSummary
from app.modules.insights.constants import PerformanceBand, ProgressFlag, Trend
from app.modules.requests.constants import RequestStatus
from app.modules.tags.schemas import TagOut


class FunnelInsight(Model):
    requests: int
    accepted: int
    # Mentorships from those requests with at least one, and at least two, agreed sessions (D-13).
    first_session: int
    continued: int
    # Every status, with 0 for those no request has.
    outcomes: dict[RequestStatus, int]


class MentorLoadRow(Model):
    mentor: PersonSummary
    places_used: int
    capacity: int
    availability: Availability


class MentorLoadInsight(Model):
    rows: list[MentorLoadRow]
    stale_mentorships: int


class ReplyBucket(Model):
    label: str
    count: int


class ResponseTimeInsight(Model):
    # Null until someone has accepted or declined a request.
    median_days: float | None
    buckets: list[ReplyBucket]


class UnmetDemandRow(Model):
    tag: TagOut
    # Verified, active students whose profile lists this pathway or domain.
    students: int
    mentors_total: int
    mentors_with_room: int


class RatingCount(Model):
    rating: int
    count: int


class FeedbackInsight(Model):
    average: float | None
    count: int
    # From 5 down to 1.
    distribution: list[RatingCount]


class MentorPerformanceRow(Model):
    mentor: PersonSummary
    band: PerformanceBand
    # The facts behind the band in plain words, the one that decided it first.
    reasons: list[str]
    # Ratings from students. The average stays null below min_count (D-07).
    rating: RatingSummary
    requests_received: int
    # Accepted or declined before the request expired.
    requests_answered: int
    requests_expired: int
    # answered / (answered + expired); null when neither happened.
    reply_rate: float | None
    median_reply_days: float | None
    sessions_completed: int
    sessions_missed: int


class DayCount(Model):
    # A day in India time.
    date: dt.date
    count: int


class StudentProgress(Model):
    """The Progress Index (PROGRESS-TRACKING.md), as of now: it uses all of a student's history, whatever the period."""

    # 0 to 100; null until an agreed session is due.
    index: int | None
    # The weekly activity EWMA against 4 weeks ago; null until there are 5 complete weeks.
    trend: Trend | None
    # Needs-help signals. Any one makes the band LOW, whatever the index.
    flags: list[ProgressFlag]
    # The parts of the index, each from 0 to 1, null without data: attendance as the centre of its Wilson interval
    # (only sessions the student missed count against them), mentors' Bayesian-averaged rating (only from min_count
    # ratings, D-07), activity against their usual, and the Wilson centre of the agreed sessions they proposed.
    attendance: float | None
    rating: float | None
    engagement: float | None
    initiative: float | None


class StudentPerformanceRow(Model):
    student: PersonSummary
    # From the Progress Index: 75+ HIGH, 50 to 74 STEADY, under 50 or any flag LOW, no data NEW.
    band: PerformanceBand
    # The facts behind the index in plain words, the ones behind a flag first.
    reasons: list[str]
    progress: StudentProgress
    sessions_completed: int
    sessions_missed: int
    # completed / (completed + missed); null before any agreed session was due.
    attendance: float | None
    # Ratings mentors gave their sessions with this student. The average stays null below min_count (D-07).
    rating: RatingSummary
    # Completed sessions this student has rated.
    feedback_given: int
    # What they did on each of the last 30 days, oldest first and today last, whatever the period: sessions held,
    # messages sent (counted, never read) and feedback given. Sign-ins aren't in it (D-16).
    recent_activity: list[DayCount]


class PerformanceInsight(Model):
    mentors: list[MentorPerformanceRow]
    students: list[StudentPerformanceRow]
    # Verified students left out because they have no mentorship yet.
    students_without_mentorship: int


class ActivityWeek(Model):
    # The Monday the week starts on, in India time.
    week_start: dt.date
    # Student and mentor accounts created, and verified, that week. Admins aren't counted.
    sign_ups: int
    verified: int
    requests: int
    # Agreed that week (D-13).
    sessions: int


class ActivityInsight(Model):
    # Students who signed in on each of the last 30 days, oldest first, today last. Each student counts once a day.
    student_sign_ins: list[DayCount]
    # Different students who signed in at least once in those 30 days.
    students_signed_in: int
    # Student accounts that can sign in: active, whether verified or not.
    students_total: int
    # The last 12 weeks, oldest first, this week last.
    weeks: list[ActivityWeek]
