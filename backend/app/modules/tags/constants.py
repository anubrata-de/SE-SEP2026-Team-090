"""Tags: table, types, limits and audit actions (frontend/src/mocks/README.md "Admin")."""

from enum import StrEnum

TAGS_TABLE = "tags"
TAG_MERGES_TABLE = "tag_merges"
TAG_DISMISSALS_TABLE = "tag_pair_dismissals"
# Names are unique within a type regardless of case: "Job" and "job" can't both be pathways.
TAG_NAME_UNIQUE_INDEX = "uq_tags_type_lower_name"


class TagType(StrEnum):
    PATHWAY = "PATHWAY"
    DOMAIN = "DOMAIN"
    SKILL = "SKILL"


TAG_NAME_MIN, TAG_NAME_MAX = 2, 40


class TagAuditAction(StrEnum):
    CREATE = "CREATE"
    RENAME = "RENAME"
    ACTIVATE = "ACTIVATE"
    DEACTIVATE = "DEACTIVATE"
    MERGE = "MERGE"


class DuplicateSignal(StrEnum):
    """Why two tags are listed as possible duplicates (app/modules/tags/duplicates.py)."""

    SAME_TERM = "SAME_TERM"
    INITIALS = "INITIALS"
    SHORTENED = "SHORTENED"
    SPELLING = "SPELLING"
    MEANING = "MEANING"


# The most possible duplicates the admin list shows at a time, strongest first.
DUPLICATES_LIMIT = 50


# The from/to values audit rows record when a tag is switched on or off.
ACTIVE, INACTIVE = "ACTIVE", "INACTIVE"
