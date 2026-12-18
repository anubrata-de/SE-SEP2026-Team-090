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

# Suggestions while a student types a term: at most this many, and the model's cosine one needs when it's only
# close in meaning. Looser than the duplicates list (0.84): the student chooses, so a near miss costs nothing. The
# model only reads text with enough letters to mean something.
TERM_MATCH_LIMIT = 6
TERM_MATCH_MEANING_MIN = 0.8
TERM_MATCH_MODEL_MIN_LETTERS = 4


# The from/to values audit rows record when a tag is switched on or off.
ACTIVE, INACTIVE = "ACTIVE", "INACTIVE"
