"""Discovery: availability, sorting, page size and match scoring
(frontend/src/mocks/README.md "Discovery and matching"). Discovery has no tables of its own."""

from collections.abc import Mapping
from enum import StrEnum

from app.modules.tags.constants import TagType


class Availability(StrEnum):
    """Whether a mentor can take a new request now (R5). Worked out on every read, never stored."""

    OPEN = "OPEN"
    FULL = "FULL"
    NOT_ACCEPTING = "NOT_ACCEPTING"


# The "best" sort lists open mentors first, then full ones, then those not accepting requests.
AVAILABILITY_ORDER: Mapping[Availability, int] = {
    Availability.OPEN: 0,
    Availability.FULL: 1,
    Availability.NOT_ACCEPTING: 2,
}


class MentorSort(StrEnum):
    BEST = "best"  # Open first, then by match score, then by name
    FREE = "free"  # Most free places first; not accepting last
    RECENT = "recent"  # Most recent graduates first


class RelationshipKind(StrEnum):
    """Why a student can't send this mentor a new request right now (R2, D-03)."""

    PENDING_REQUEST = "PENDING_REQUEST"
    MENTORSHIP = "MENTORSHIP"
    COOLDOWN = "COOLDOWN"


MENTORS_PAGE_SIZE = 9
SEARCH_TEXT_MAX = 200

# US-10: tag weights for directory overlap and cosine similarity in suggestions.
MATCH_WEIGHTS: Mapping[TagType, int] = {TagType.PATHWAY: 3, TagType.DOMAIN: 2, TagType.SKILL: 1}
SUGGESTION_REASONS_LIMIT = 4


class SuggestionTier(StrEnum):
    """How strong a suggestion is. Strong matches come first, then related fields."""

    STRONG = "STRONG"  # Shares the student's pathway, and the tags are close (STRONG_MATCH_MIN_COSINE).
    RELATED = "RELATED"  # Any other open mentor with something in common, shared or related.


# Up to 10 suggestions: strong matches first, then related fields. Strong matches stop at STRONG_MATCH_LIMIT
# while there are related fields to show, so the list doesn't hide every other field.
SUGGESTION_LIMIT = 10
STRONG_MATCH_LIMIT = 6
# The cosine (not squared) a strong match needs. On the demo data about half the mentors who share a
# student's pathway reach it, and every student with tags has at least one.
STRONG_MATCH_MIN_COSINE = 0.5
