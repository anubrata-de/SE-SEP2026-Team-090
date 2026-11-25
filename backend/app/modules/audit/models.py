"""The audit_log table and the trigger that keeps it append-only (R11)."""

from datetime import datetime

from sqlalchemy import DDL, Index, String, event
from sqlalchemy.orm import Mapped, mapped_column

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.audit.constants import (
    ACTION_MAX,
    APPEND_ONLY_FUNCTION,
    APPEND_ONLY_TRIGGER,
    AUDIT_LOG_TABLE,
    REASON_MAX,
    STATUS_MAX,
    AuditEntity,
)


class AuditLog(Base):
    """One row per status change. Never updated or deleted."""

    __tablename__ = AUDIT_LOG_TABLE
    __table_args__ = (Index(f"ix_{AUDIT_LOG_TABLE}_entity", "entity_type", "entity_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # Null means the system (a scheduled job).
    actor_id: Mapped[int | None] = mapped_column(fk(USERS_TABLE))
    entity_type: Mapped[AuditEntity] = mapped_column(enum_column(AuditEntity, "entity_type"))
    entity_id: Mapped[int]
    action: Mapped[str] = mapped_column(String(ACTION_MAX))
    from_status: Mapped[str | None] = mapped_column(String(STATUS_MAX))
    to_status: Mapped[str | None] = mapped_column(String(STATUS_MAX))
    reason: Mapped[str | None] = mapped_column(String(REASON_MAX))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)


event.listen(
    AuditLog.__table__,
    "after_create",
    DDL(
        f"CREATE OR REPLACE FUNCTION {APPEND_ONLY_FUNCTION}() RETURNS trigger LANGUAGE plpgsql AS $$\n"
        "BEGIN\n"
        f"    RAISE EXCEPTION USING MESSAGE = '{AUDIT_LOG_TABLE} is append-only (R11): ' || TG_OP || ' refused';\n"
        "END;\n"
        "$$"
    ).execute_if(dialect="postgresql"),
)
event.listen(
    AuditLog.__table__,
    "after_create",
    DDL(
        f"CREATE TRIGGER {APPEND_ONLY_TRIGGER} BEFORE UPDATE OR DELETE ON {AUDIT_LOG_TABLE}\n"
        f"    FOR EACH ROW EXECUTE FUNCTION {APPEND_ONLY_FUNCTION}()"
    ).execute_if(dialect="postgresql"),
)
