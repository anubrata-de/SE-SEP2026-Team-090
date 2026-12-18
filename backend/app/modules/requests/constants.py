"""Mentoring requests: table, statuses, lifecycle, limits and audit actions
(PRODUCT.md §3 "MentoringRequest" and §4, frontend/src/mocks/README.md "Mentoring requests")."""

from collections.abc import Mapping
from enum import StrEnum

REQUESTS_TABLE = "mentoring_requests"
# R2: at most one PENDING request per student and mentor.
PENDING_PAIR_INDEX = "uq_mentoring_requests_pending_pair"


class RequestStatus(StrEnum):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    DECLINED = "DECLINED"
    WITHDRAWN = "WITHDRAWN"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


# PENDING moves on once; every other status is final (R13).
REQUEST_TRANSITIONS: Mapping[RequestStatus, frozenset[RequestStatus]] = {
    RequestStatus.PENDING: frozenset(
        {
            RequestStatus.ACCEPTED,  # the mentor
            RequestStatus.DECLINED,  # the mentor
            RequestStatus.WITHDRAWN,  # the student
            RequestStatus.EXPIRED,  # the expiry job
            RequestStatus.CANCELLED,  # a participant was deactivated or suspended
        }
    ),
}

# D-03: after these, the same mentor can't be asked again for rerequest_cooldown_days.
COOLDOWN_STATUSES = frozenset({RequestStatus.DECLINED, RequestStatus.EXPIRED})
# Replies that count towards a mentor's median reply time.
REPLIED_STATUSES = frozenset({RequestStatus.ACCEPTED, RequestStatus.DECLINED})


class DeclineReason(StrEnum):
    OUTSIDE_EXPERIENCE = "OUTSIDE_EXPERIENCE"
    NO_TIME = "NO_TIME"
    NOT_A_FIT = "NOT_A_FIT"
    OTHER = "OTHER"


class RequestAuditAction(StrEnum):
    CREATE = "CREATE"
    ACCEPT = "ACCEPT"
    DECLINE = "DECLINE"
    WITHDRAW = "WITHDRAW"
    EXPIRE = "EXPIRE"
    CANCEL = "CANCEL"


class CoachTipCode(StrEnum):
    """What the request coach suggests changing (coach.py)."""

    NO_QUESTION = "NO_QUESTION"
    TOO_MANY_QUESTIONS = "TOO_MANY_QUESTIONS"
    VAGUE = "VAGUE"
    TRIED_THIN = "TRIED_THIN"
    REPEATS_TRIED = "REPEATS_TRIED"
    PATHWAY_NOT_OFFERED = "PATHWAY_NOT_OFFERED"


class FitLevel(StrEnum):
    GOOD = "GOOD"
    PARTIAL = "PARTIAL"
    WEAK = "WEAK"


ALREADY_TRIED_MIN, ALREADY_TRIED_MAX = 10, 1000
# The question's length is the question_min_chars and question_max_chars rules (D-06); this caps what's stored.
QUESTION_STORED_MAX = 1000
DECLINE_NOTE_MAX = 300  # Longer notes are cut to this.
MAX_REMINDERS = 2  # On reminder_first_day and reminder_second_day (D-02).
CANCEL_REASON = "A participant is no longer active"

# Frontend pages that notifications link to.
STUDENT_REQUESTS_PAGE = "/student/requests"
MENTOR_REQUESTS_PAGE = "/mentor/requests"
FIND_MENTORS_PAGE = "/mentors"
