"""Mentorships and their messages: tables, statuses, lifecycle, limits and audit actions (PRODUCT.md §3 "Mentorship")."""

from collections.abc import Mapping
from enum import StrEnum

MENTORSHIPS_TABLE = "mentorships"
MESSAGES_TABLE = "messages"


class MentorshipStatus(StrEnum):
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"
    ENDED = "ENDED"
    SUSPENDED = "SUSPENDED"


# R3 and R4: ACTIVE and PAUSED mentorships use a mentor's place and count towards a student's ongoing limit.
OPEN_STATUSES = frozenset({MentorshipStatus.ACTIVE, MentorshipStatus.PAUSED})
# R2: while a pair has one of these, the student can't send that mentor a new request.
LINKED_STATUSES = frozenset({MentorshipStatus.ACTIVE, MentorshipStatus.PAUSED, MentorshipStatus.SUSPENDED})

MENTORSHIP_TRANSITIONS: Mapping[MentorshipStatus, frozenset[MentorshipStatus]] = {
    MentorshipStatus.ACTIVE: frozenset(
        {MentorshipStatus.PAUSED, MentorshipStatus.COMPLETED, MentorshipStatus.ENDED, MentorshipStatus.SUSPENDED}
    ),
    MentorshipStatus.PAUSED: frozenset(
        {MentorshipStatus.ACTIVE, MentorshipStatus.COMPLETED, MentorshipStatus.ENDED, MentorshipStatus.SUSPENDED}
    ),
    MentorshipStatus.SUSPENDED: frozenset({MentorshipStatus.ACTIVE, MentorshipStatus.ENDED}),
}

# What a participant may do themselves. Only an admin, or the system on deactivation, moves a SUSPENDED mentorship.
PARTICIPANT_TRANSITIONS: Mapping[MentorshipStatus, frozenset[MentorshipStatus]] = {
    MentorshipStatus.ACTIVE: frozenset({MentorshipStatus.PAUSED, MentorshipStatus.COMPLETED, MentorshipStatus.ENDED}),
    MentorshipStatus.PAUSED: frozenset({MentorshipStatus.ACTIVE, MentorshipStatus.COMPLETED, MentorshipStatus.ENDED}),
}

# What an admin may do: suspend an open one, then reinstate it or end it.
ADMIN_TRANSITIONS: Mapping[MentorshipStatus, frozenset[MentorshipStatus]] = {
    MentorshipStatus.ACTIVE: frozenset({MentorshipStatus.SUSPENDED}),
    MentorshipStatus.PAUSED: frozenset({MentorshipStatus.SUSPENDED}),
    MentorshipStatus.SUSPENDED: frozenset({MentorshipStatus.ACTIVE, MentorshipStatus.ENDED}),
}

# A participant's list: open ones first, then latest activity.
LIST_ORDER = (
    MentorshipStatus.ACTIVE,
    MentorshipStatus.PAUSED,
    MentorshipStatus.SUSPENDED,
    MentorshipStatus.COMPLETED,
    MentorshipStatus.ENDED,
)


class MentorshipAuditAction(StrEnum):
    CREATE = "CREATE"
    PAUSE = "PAUSE"
    RESUME = "RESUME"
    COMPLETE = "COMPLETE"
    END = "END"
    SUSPEND = "SUSPEND"
    REINSTATE = "REINSTATE"


END_REASON_MIN, END_REASON_MAX = 5, 300
DEACTIVATION_END_REASON = "A participant deactivated their account"
ONE_OFF_COMPLETED_REASON = "One-off call completed"
OPEN_REPORT_REASON = "Open safety report"
PARTICIPANT_SUSPENDED_REASON = "A participant was suspended"

MESSAGE_MIN, MESSAGE_MAX = 1, 2000
