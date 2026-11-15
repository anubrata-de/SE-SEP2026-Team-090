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

# US-10: a weighted tag overlap, worked out from the current profiles on every call.
MATCH_WEIGHTS: Mapping[TagType, int] = {TagType.PATHWAY: 3, TagType.DOMAIN: 2, TagType.SKILL: 1}
SUGGESTION_LIMIT = 3
SUGGESTION_REASONS_LIMIT = 4
