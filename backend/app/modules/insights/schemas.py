"""What the insights page shows. Field names match frontend/src/types/models.ts. Counts and ratings only (D-12)."""

import datetime as dt

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.discovery.constants import Availability
from app.modules.discovery.schemas import RatingSummary
from app.modules.insights.constants import PerformanceBand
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


class StudentPerformanceRow(Model):
    student: PersonSummary
    band: PerformanceBand
    reasons: list[str]
    sessions_completed: int
    sessions_missed: int
    # completed / (completed + missed); null before any agreed session was due.
    attendance: float | None
    # Ratings mentors gave their sessions with this student. The average stays null below min_count (D-07).
    rating: RatingSummary
    # Completed sessions this student has rated.
    feedback_given: int
    # How close they are to the ideal mentee (PerformanceInsight.student_ideal), 0-100; null before any agreed
    # session was due.
    ideal_score: int | None
    # Where they're furthest from the ideal, biggest gap first, in plain words.
    ideal_gaps: list[str]


class PerformanceInsight(Model):
    mentors: list[MentorPerformanceRow]
    students: list[StudentPerformanceRow]
    # Verified students left out because they have no mentorship yet.
    students_without_mentorship: int
    # What the ideal mentee does, which each student's ideal_score measures against.
    student_ideal: list[str]


class DayCount(Model):
    # A day in India time (D-16).
    date: dt.date
    count: int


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
