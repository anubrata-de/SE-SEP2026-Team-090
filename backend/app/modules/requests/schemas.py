"""Mentoring request bodies. Field names match frontend/src/types/models.ts (MentoringRequest)."""

from datetime import datetime

from pydantic import Field, field_validator

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.profiles.constants import Mode, StudentLevel
from app.modules.requests.constants import (
    ALREADY_TRIED_MAX,
    ALREADY_TRIED_MIN,
    DECLINE_NOTE_MAX,
    CoachTipCode,
    FitLevel,
    QUESTION_STORED_MAX,
    DeclineReason,
    RequestStatus,
)
from app.modules.tags.schemas import TagOut


class CreateRequestIn(Model):
    mentor_id: int
    # The decision the student faces: an active PATHWAY tag.
    decision_tag_id: int
    already_tried: str = Field(min_length=ALREADY_TRIED_MIN, max_length=ALREADY_TRIED_MAX)
    # From question_min_chars to question_max_chars (D-06), checked against the current rules.
    question: str = Field(max_length=QUESTION_STORED_MAX)
    mode: Mode


class CoachIn(Model):
    """A draft request, for the coach. Nothing is saved, so the fields can be incomplete."""

    mentor_id: int
    decision_tag_id: int | None = None
    already_tried: str = Field(default="", max_length=ALREADY_TRIED_MAX)
    question: str = Field(default="", max_length=QUESTION_STORED_MAX)


class CoachTip(Model):
    code: CoachTipCode
    message: str


class CoachMentor(Model):
    id: int
    name: str
    current_role: str


class CoachFit(Model):
    level: FitLevel
    message: str
    # Open mentors whose experience is closer to the question, when the fit is weak.
    better: list[CoachMentor]


class CoachOut(Model):
    tips: list[CoachTip]
    # None when the draft is too short to judge, or names nothing to compare without the text model.
    fit: CoachFit | None


class ReferralSuggestion(Model):
    """A mentor to refer the student to, for the mentor declining their request."""

    id: int
    name: str
    current_role: str
    organisation: str
    reasons: list[str]


class ReferralOption(Model):
    id: int
    name: str
    pathways: list[str]


class ReferralsOut(Model):
    # The best fits, best first.
    suggestions: list[ReferralSuggestion]
    # Everyone else on the request's pathway the student could ask now, by name.
    others: list[ReferralOption]


class DeclineRequestIn(Model):
    reason: DeclineReason
    note: str | None = None
    # Another discoverable mentor to suggest instead (US-05).
    referred_mentor_id: int | None = None

    @field_validator("note")
    @classmethod
    def _cut(cls, note: str | None) -> str | None:
        return note[:DECLINE_NOTE_MAX] if note else None


class StudentBrief(PersonSummary):
    level: StudentLevel
    expected_graduation: str


class MentoringRequestOut(Model):
    id: int
    student: StudentBrief
    mentor: PersonSummary
    decision: TagOut
    already_tried: str
    question: str
    mode: Mode
    status: RequestStatus
    decline_reason: DeclineReason | None
    decline_note: str | None
    referred_mentor: PersonSummary | None
    created_at: datetime
    expires_at: datetime
    decided_at: datetime | None
    # Set once the request is accepted.
    mentorship_id: int | None
    # End of the cooldown after DECLINED or EXPIRED (D-03).
    can_request_again_at: datetime | None
