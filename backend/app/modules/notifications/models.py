"""The notifications table."""

from datetime import datetime

from sqlalchemy import Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.notifications.constants import BODY_MAX, LINK_MAX, NOTIFICATIONS_TABLE, TITLE_MAX, NotificationType


class Notification(Base):
    __tablename__ = NOTIFICATIONS_TABLE
    # Each user's list, newest first.
    __table_args__ = (Index(f"ix_{NOTIFICATIONS_TABLE}_user_id_created_at", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"))
    type: Mapped[NotificationType] = mapped_column(enum_column(NotificationType, "type"))
    title: Mapped[str] = mapped_column(String(TITLE_MAX))
    body: Mapped[str] = mapped_column(String(BODY_MAX), default="")
    link: Mapped[str | None] = mapped_column(String(LINK_MAX))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
