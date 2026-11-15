"""Writes the audit log (R11)."""

from sqlalchemy.orm import Session

from app.modules.audit.constants import REASON_MAX, AuditEntity
from app.modules.audit.models import AuditLog


def record(
    db: Session,
    *,
    actor_id: int | None,
    entity: AuditEntity,
    entity_id: int,
    action: str,
    from_status: str | None = None,
    to_status: str | None = None,
    reason: str | None = None,
) -> AuditLog:
    """Adds one audit row to this transaction, so it's saved with the change it describes, or not at all.

    `actor_id` None means the system. Statuses may be passed as enum members; they're stored as text.
    """
    row = AuditLog(
        actor_id=actor_id,
        entity_type=entity,
        entity_id=entity_id,
        action=str(action),
        from_status=None if from_status is None else str(from_status),
        to_status=None if to_status is None else str(to_status),
        reason=None if reason is None else reason[:REASON_MAX],
    )
    db.add(row)
    return row
