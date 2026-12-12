"""The audit log as an admin reads it. Field names match frontend/src/types/models.ts (AuditEntry)."""

from datetime import datetime

from app.common.schemas import Model
from app.modules.accounts.schemas import PersonSummary
from app.modules.audit.constants import AuditEntity


class AuditEntry(Model):
    id: int
    # Null means the system (a scheduled job).
    actor: PersonSummary | None
    entity_type: AuditEntity
    entity_id: int
    action: str
    from_status: str | None
    to_status: str | None
    reason: str | None
    created_at: datetime
