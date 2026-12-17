"""The ai_usage table: one row per AI answer someone received, for the daily limit and the admin's usage chart."""

from datetime import datetime

from sqlalchemy import Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.ai.constants import AI_USAGE_TABLE, FEATURE_MAX


class AiUsage(Base):
    """Who used which feature, and when. Never the prompt or the answer."""

    __tablename__ = AI_USAGE_TABLE
    __table_args__ = (Index(f"ix_{AI_USAGE_TABLE}_user_id_created_at", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"))
    feature: Mapped[str] = mapped_column(String(FEATURE_MAX))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
