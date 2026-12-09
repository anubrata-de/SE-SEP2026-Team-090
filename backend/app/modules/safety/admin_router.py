"""Admins review safety reports (E6)."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.safety import service as safety
from app.modules.safety.constants import ReportStatus
from app.modules.safety.schemas import ReportOut, ResolveReportIn

router = APIRouter()


@router.get("/reports")
def list_reports(_: AdminUser, db: DbDep, status: ReportStatus | None = None) -> list[ReportOut]:
    """Every report, newest first. Each has the reporter's description and nothing from the thread (D-12)."""
    return safety.list_reports(db, status)


@router.post("/reports/{report_id}/resolve")
def resolve_report(report_id: int, body: ResolveReportIn, admin: AdminUser, db: DbDep) -> ReportOut:
    """OPEN → RESOLVED, recording the action taken. `SUSPENSION` also suspends the reported account if it's still
    active (R10). `NONE` and `WARNING` are only recorded: nothing is sent to anyone."""
    return safety.resolve_report(db, admin, report_id, body.action)
