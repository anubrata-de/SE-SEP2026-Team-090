"""The tags table."""

from sqlalchemy import Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, enum_column
from app.modules.tags.constants import TAG_NAME_MAX, TAG_NAME_UNIQUE_INDEX, TAGS_TABLE, TagType


class Tag(Base):
    """A pathway, domain or skill. Never deleted: an inactive tag stays on the profiles that have it."""

    __tablename__ = TAGS_TABLE

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[TagType] = mapped_column(enum_column(TagType, "type"))
    name: Mapped[str] = mapped_column(String(TAG_NAME_MAX))
    active: Mapped[bool] = mapped_column(default=True)


Index(TAG_NAME_UNIQUE_INDEX, Tag.type, func.lower(Tag.name), unique=True)
