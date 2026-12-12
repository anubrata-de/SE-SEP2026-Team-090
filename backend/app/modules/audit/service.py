"""Writes the audit log (R11), and reads it for an admin."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.common.pagination import Page
from app.modules.accounts.models import User
from app.modules.accounts.schemas import PersonSummary
from app.modules.audit.constants import AUDIT_PAGE_SIZE, REASON_MAX, AuditEntity
from app.modules.audit.models import AuditLog
from app.modules.audit.schemas import AuditEntry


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


def list_entries(
    db: Session,
    entity_type: AuditEntity | None = None,
    entity_id: int | None = None,
    page: int = 1,
    page_size: int = AUDIT_PAGE_SIZE,
) -> Page[AuditEntry]:
    """Newest first. The log only grows, so the database does the paging."""
    conditions = []
    if entity_type is not None:
        conditions.append(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        conditions.append(AuditLog.entity_id == entity_id)
    total = db.scalar(select(func.count()).select_from(AuditLog).where(*conditions)) or 0
    rows = db.execute(
        select(AuditLog, User)
        .outerjoin(User, User.id == AuditLog.actor_id)
        .where(*conditions)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    entries = [
        AuditEntry(
            id=row.id,
            actor=PersonSummary.model_validate(actor) if actor is not None else None,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            action=row.action,
            from_status=row.from_status,
            to_status=row.to_status,
            reason=row.reason,
            created_at=row.created_at,
        )
        for row, actor in rows
    ]
    return Page[AuditEntry](items=entries, total=total, page=page, page_size=page_size)
