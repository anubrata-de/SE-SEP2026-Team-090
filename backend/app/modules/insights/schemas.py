"""What the insights page shows. Field names match frontend/src/types/models.ts. Counts and ratings only (D-12)."""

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


class PerformanceInsight(Model):
    mentors: list[MentorPerformanceRow]
    students: list[StudentPerformanceRow]
    # Verified students left out because they have no mentorship yet.
    students_without_mentorship: int
