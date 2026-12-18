"""The tags table, and the admins' decisions on possible duplicates."""

from datetime import datetime

from sqlalchemy import CheckConstraint, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.tags.constants import (
    TAG_DISMISSALS_TABLE,
    TAG_MERGES_TABLE,
    TAG_NAME_MAX,
    TAG_NAME_UNIQUE_INDEX,
    TAGS_TABLE,
    TagType,
)


class Tag(Base):
    """A pathway, domain or skill. Never deleted: an inactive tag stays on the profiles that have it."""

    __tablename__ = TAGS_TABLE

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[TagType] = mapped_column(enum_column(TagType, "type"))
    name: Mapped[str] = mapped_column(String(TAG_NAME_MAX))
    active: Mapped[bool] = mapped_column(default=True)


Index(TAG_NAME_UNIQUE_INDEX, Tag.type, func.lower(Tag.name), unique=True)


class TagMerge(Base):
    """A tag merged into another. The merged tag is switched off and its profiles moved; a student who types
    its name later gets the tag it was merged into. Switching the merged tag back on removes this row."""

    __tablename__ = TAG_MERGES_TABLE

    tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), primary_key=True)
    # Always an active tag's id: merging B into C also points everything merged into B at C.
    into_tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), index=True)
    merged_by: Mapped[int] = mapped_column(fk(USERS_TABLE))
    merged_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class TagPairDismissal(Base):
    """Two tags an admin said are not the same, so the possible-duplicates list leaves them out."""

    __tablename__ = TAG_DISMISSALS_TABLE
    __table_args__ = (CheckConstraint("tag_id < other_tag_id", name="ordered"),)

    tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), primary_key=True)  # The lower id of the two.
    other_tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), primary_key=True)
    dismissed_by: Mapped[int] = mapped_column(fk(USERS_TABLE))
    dismissed_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
