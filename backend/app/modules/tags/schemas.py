from typing import Annotated, Literal

from pydantic import Field

from app.common.schemas import Model
from app.modules.tags.constants import TAG_NAME_MAX, TAG_NAME_MIN, TagType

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


class CreateTagIn(Model):
    type: TagType
    name: TagName


class UpdateTagIn(Model):
    name: TagName | None = None
    active: bool | None = None
