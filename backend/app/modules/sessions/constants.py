"""Sessions and feedback: tables, statuses, lifecycle, limits and audit actions
(PRODUCT.md §3 "Session", R8, R15, D-07, D-13)."""

from collections.abc import Mapping
from enum import StrEnum

SESSIONS_TABLE = "sessions"
FEEDBACK_TABLE = "feedback"
SESSION_MISSES_TABLE = "session_misses"


class SessionStatus(StrEnum):
    PROPOSED = "PROPOSED"
    SCHEDULED = "SCHEDULED"
    DECLINED = "DECLINED"
    COMPLETED = "COMPLETED"
    MISSED = "MISSED"
    CANCELLED = "CANCELLED"


# DECLINED, COMPLETED, MISSED and CANCELLED are final (R13).
SESSION_TRANSITIONS: Mapping[SessionStatus, frozenset[SessionStatus]] = {
    SessionStatus.PROPOSED: frozenset(
        {
            SessionStatus.SCHEDULED,  # the other participant confirms it, which makes it an agreed session (R15)
            SessionStatus.DECLINED,  # the other participant
            SessionStatus.CANCELLED,  # the proposer withdraws it
        }
    ),
    SessionStatus.SCHEDULED: frozenset(
        {
            SessionStatus.COMPLETED,  # the mentor, once its time has passed
            SessionStatus.MISSED,  # the mentor, once its time has passed, saying who missed it
            SessionStatus.CANCELLED,  # either participant, before it starts
        }
    ),
}



class MissedBy(StrEnum):
    """Who missed a session, as the mentor marks it. Only a session the student missed counts against them."""

    STUDENT = "STUDENT"
    MENTOR = "MENTOR"
    BOTH = "BOTH"


class SessionAuditAction(StrEnum):
    PROPOSE = "PROPOSE"
    CONFIRM = "CONFIRM"
    DECLINE = "DECLINE"
    CANCEL = "CANCEL"
    COMPLETE = "COMPLETE"
    MISSED = "MISSED"


DURATION_MIN, DURATION_MAX = 15, 180  # Minutes
AGENDA_MIN, AGENDA_MAX = 3, 500
MEET_LINK_MAX = 500
SHARED_NOTES_MAX = 4000  # Longer notes are cut to this.

RATING_MIN, RATING_MAX = 1, 5
COMMENT_MAX = 500  # Longer comments are cut to this.
