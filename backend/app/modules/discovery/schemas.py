"""Discovery response bodies. Field names match frontend/src/types/models.ts."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field

from app.common.schemas import Model
from app.modules.discovery.constants import Availability
from app.modules.profiles.constants import ModesOffered
from app.modules.profiles.schemas import CareerEntry, ProfileLinks
from app.modules.tags.schemas import TagGroups


class PendingRequestLink(Model):
    kind: Literal["PENDING_REQUEST"] = "PENDING_REQUEST"
    request_id: int


class MentorshipLink(Model):
    kind: Literal["MENTORSHIP"] = "MENTORSHIP"
    mentorship_id: int


class CooldownLink(Model):
    kind: Literal["COOLDOWN"] = "COOLDOWN"
    until: datetime


MentorRelationship = Annotated[PendingRequestLink | MentorshipLink | CooldownLink, Field(discriminator="kind")]


class RatingSummary(Model):
    count: int
    # Null until the mentor has at least min_count ratings (D-07).
    average: float | None
    min_count: int


class Eligibility(Model):
    """Whether this student can send this mentor a request now, and if not, why (the error code a request would get)."""

    allowed: bool
    code: str | None = None
    message: str | None = None


class MentorCard(TagGroups):
    id: int
    name: str
    avatar_url: str | None
    graduation_year: int
    current_role: str
    organisation: str
    modes_offered: ModesOffered
    # Whether the mentor can take a request (OPEN, FULL or NOT_ACCEPTING). Students never see how many
    # places a mentor has or has used; the mentor sees that on /me/mentor-profile.
    availability: Availability
    # Only for the calling student; null for mentors, admins, or when there's no link.
    relationship: MentorRelationship | None
    # With a keyword search (`q`): the cosine similarity of the search and this profile, as 0-100 (relevance.py).
    # Null without one.
    keyword_match: int | None = None


class MentorSuggestion(MentorCard):
    score: int
    reasons: list[str]


class MentorDetail(MentorCard, ProfileLinks):
    experience: str
    career: list[CareerEntry]
    rating: RatingSummary
    median_reply_days: float | None
    request_eligibility: Eligibility
    # R4: the calling student already has the most ongoing mentorships allowed, so only a one-off call is possible.
    ongoing_limit_reached: bool
