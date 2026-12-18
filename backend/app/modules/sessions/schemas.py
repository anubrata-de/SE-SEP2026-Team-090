"""Session and feedback bodies. Field names match frontend/src/types/models.ts (Session)."""

from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AwareDatetime, BeforeValidator, Field, field_validator

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.sessions.constants import (
    AGENDA_MAX,
    AGENDA_MIN,
    COMMENT_MAX,
    DURATION_MAX,
    DURATION_MIN,
    MEET_LINK_MAX,
    RATING_MAX,
    RATING_MIN,
    SHARED_NOTES_MAX,
    MissedBy,
    SessionStatus,
)


def _meet_link(value: object) -> object:
    """A full https link. Empty means no link."""
    if not isinstance(value, str):
        return value
    value = value.strip()
    if not value:
        return None
    if len(value) > MEET_LINK_MAX:
        raise ValueError(f"Keep the meeting link to at most {MEET_LINK_MAX} characters.")
    try:
        parts = urlsplit(value)
        valid = parts.scheme == "https" and bool(parts.hostname) and not any(c.isspace() for c in value)
    except ValueError:  # e.g. an unclosed [ in the host
        valid = False
    if not valid:
        raise ValueError("The meeting link must start with https://")
    return value


MeetLink = Annotated[str | None, BeforeValidator(_meet_link)]
Agenda = Annotated[str, Field(min_length=AGENDA_MIN, max_length=AGENDA_MAX)]


class ProposeSessionIn(Model):
    # With a UTC offset, so the time can't be misread. It must be in the future, which the service checks.
    scheduled_at: AwareDatetime
    duration_min: int = Field(ge=DURATION_MIN, le=DURATION_MAX)
    agenda: Agenda
    meet_link: MeetLink = None

    @field_validator("scheduled_at")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        try:
            return value.astimezone(UTC)
        except OverflowError as exc:  # The last or first hours of the calendar, in another time zone.
            raise ValueError("Choose a date and time.") from exc


class UpdateSessionIn(Model):
    """Fields left out are kept. An empty `meet_link` removes the link."""

    agenda: Agenda | None = None
    meet_link: MeetLink = None
    shared_notes: str | None = None

    @field_validator("shared_notes")
    @classmethod
    def _cut(cls, notes: str | None) -> str | None:
        return None if notes is None else notes[:SHARED_NOTES_MAX]


class MarkMissedIn(Model):
    missed_by: MissedBy


class GiveFeedbackIn(Model):
    rating: int = Field(ge=RATING_MIN, le=RATING_MAX)
    comment: str | None = None

    @field_validator("comment")
    @classmethod
    def _cut(cls, comment: str | None) -> str:
        return (comment or "")[:COMMENT_MAX]


class FeedbackGiven(Model):
    rating: int
    comment: str
    created_at: datetime


class SessionFeedback(Model):
    """The caller's own side only: nobody sees what the other participant gave (D-07)."""

    # The caller can give feedback now.
    open: bool
    # Null until the session is completed.
    closes_at: datetime | None
    mine: FeedbackGiven | None


class SessionOut(Model):
    id: int
    mentorship_id: int
    scheduled_at: datetime
    duration_min: int
    meet_link: str | None
    agenda: str
    shared_notes: str
    status: SessionStatus
    proposed_by: PersonSummary
    confirmed_at: datetime | None
    created_at: datetime
    completed_at: datetime | None
    # Who missed a MISSED session, as the mentor marked it. Null otherwise, and for one marked before this was asked.
    missed_by: MissedBy | None
    feedback: SessionFeedback
