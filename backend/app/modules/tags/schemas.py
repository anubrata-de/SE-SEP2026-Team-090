from typing import Annotated, Literal

from pydantic import Field

from app.common.schemas import Model
from app.modules.tags.constants import TAG_NAME_MAX, TAG_NAME_MIN, DuplicateSignal, TagType

TagName = Annotated[str, Field(min_length=TAG_NAME_MIN, max_length=TAG_NAME_MAX)]


class TagOut(Model):
    id: int
    type: TagType
    name: str
    active: bool


class TagGroups(Model):
    """A profile's tags by type, each sorted by name."""

    pathways: list[TagOut]
    domains: list[TagOut]
    skills: list[TagOut]


class StudentTermIn(Model):
    type: Literal[TagType.DOMAIN, TagType.SKILL]
    name: Annotated[str, Field(min_length=1, max_length=160)]


class TermMatchesOut(Model):
    """Existing tags for what a student is typing, and whether the text itself can be added."""

    term: str | None  # The name "Add" would save, or None when the text can't be a tag.
    can_add: bool  # False when a tag already has this term (it comes first in suggestions) or it was retired.
    suggestions: list[TagOut]


class CreateTagIn(Model):
    type: TagType
    name: TagName


class UpdateTagIn(Model):
    name: TagName | None = None
    active: bool | None = None


class TagUsageOut(TagOut):
    uses: int  # Profiles with the tag.


class PossibleDuplicateOut(Model):
    """Two active tags of one type that may name the same thing. The more used one comes first."""

    tags: Annotated[list[TagUsageOut], Field(min_length=2, max_length=2)]
    signal: DuplicateSignal  # The strongest reason they're listed.
    score: float  # 0 to 1.


class MergeTagIn(Model):
    into_id: int  # The tag to keep.


class MergeTagOut(Model):
    kept: TagOut
    merged: TagOut  # Now switched off.
    profiles_moved: int  # Profiles that had only the merged tag and now have the kept one.


class DismissDuplicateIn(Model):
    tag_ids: Annotated[list[int], Field(min_length=2, max_length=2)]
