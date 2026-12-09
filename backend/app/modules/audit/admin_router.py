"""Admins read the audit log (R11). There is no route that changes it."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.common.pagination import MAX_PAGE_SIZE, Page
from app.deps import DbDep, DueJobs
from app.middlewares.auth import AdminUser
from app.modules.audit import service as audit
from app.modules.audit.constants import AUDIT_PAGE_SIZE, AuditEntity
from app.modules.audit.schemas import AuditEntry

router = APIRouter()


@router.get("/audit-log", dependencies=[DueJobs])
def read_audit_log(
    _: AdminUser,
    db: DbDep,
    entity_type: AuditEntity | None = None,
    entity_id: int | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = AUDIT_PAGE_SIZE,
) -> Page[AuditEntry]:
    """One row per status change, newest first: who did what to which record, and why. Read-only (R11)."""
    return audit.list_entries(db, entity_type, entity_id, page, page_size)
