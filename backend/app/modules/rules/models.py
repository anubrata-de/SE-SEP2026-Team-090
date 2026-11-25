"""The rule_settings table: an admin's value for a rule, overriding its default."""

from datetime import datetime

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.rules.constants import RULE_KEY_MAX, RULE_SETTINGS_TABLE, RULE_VALUE_MAX, RULE_VALUE_MIN


class RuleSetting(Base):
    __tablename__ = RULE_SETTINGS_TABLE
    __table_args__ = (CheckConstraint(f"value BETWEEN {RULE_VALUE_MIN} AND {RULE_VALUE_MAX}", name="value_range"),)

    key: Mapped[str] = mapped_column(String(RULE_KEY_MAX), primary_key=True)
    value: Mapped[int]
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)
    updated_by_id: Mapped[int | None] = mapped_column(fk(USERS_TABLE))
