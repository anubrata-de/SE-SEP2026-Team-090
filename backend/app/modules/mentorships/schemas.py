"""Mentorship and message bodies. Field names match frontend/src/types/models.ts (Mentorship, Message)."""

from datetime import datetime

from pydantic import Field

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.mentorships.constants import END_REASON_MAX, END_REASON_MIN, MESSAGE_MAX, MESSAGE_MIN, MentorshipStatus
from app.modules.profiles.constants import Mode
from app.modules.sessions.schemas import SessionOut
from app.modules.tags.schemas import TagOut


class EndMentorshipIn(Model):
    reason: str = Field(min_length=END_REASON_MIN, max_length=END_REASON_MAX)


class PostMessageIn(Model):
    body: str = Field(min_length=MESSAGE_MIN, max_length=MESSAGE_MAX)


class MentorshipOut(Model):
    """A mentorship as its student or mentor sees it."""

    id: int
    request_id: int
    mode: Mode
    status: MentorshipStatus
    started_at: datetime
    ended_at: datetime | None
    end_reason: str | None
    student: PersonSummary
    mentor: PersonSummary
    # The decision the student asked about: the request's pathway.
    decision: TagOut
    last_activity_at: datetime
    # Sessions both agreed to (R15), including any later cancelled or missed.
    agreed_session_count: int
    pending_proposals: int
    # The next booked session, or else the earliest proposal.
    next_session: SessionOut | None
    # One-off only: a session has been confirmed, so there can be no new proposals (D-13).
    one_off_used: bool
    blocked_by_me: bool
    # No activity for stale_flag_days (R12).
    is_stale: bool


class AdminMentorshipOut(Model):
    """All an admin ever sees of a mentorship: never messages, agendas, links or notes (R9, D-12)."""

    mentorship_status: MentorshipStatus
    agreed_session_count: int


class MessageOut(Model):
    id: int
    mentorship_id: int
    sender: PersonSummary
    body: str
    created_at: datetime
