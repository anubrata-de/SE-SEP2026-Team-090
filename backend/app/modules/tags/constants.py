"""Tags: table, types, limits and audit actions (frontend/src/mocks/README.md "Admin")."""

from enum import StrEnum

TAGS_TABLE = "tags"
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


# The from/to values audit rows record when a tag is switched on or off.
ACTIVE, INACTIVE = "ACTIVE", "INACTIVE"
