"""Report bodies. Field names match frontend/src/types/models.ts (Report, CreateReportInput)."""

from datetime import datetime

from pydantic import Field

from app.common.schemas import Model
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.schemas import PersonSummary
from app.modules.safety.constants import REPORT_REASON_MAX, REPORT_REASON_MIN, AdminAction, ReportStatus


class CreateReportIn(Model):
    reported_user_id: int
    mentorship_id: int | None = Field(default=None, description="Your mentorship with that person, if it happened there.")
    reason: str = Field(min_length=REPORT_REASON_MIN, max_length=REPORT_REASON_MAX)


class ResolveReportIn(Model):
    action: AdminAction


class ReportedPerson(PersonSummary):
    account_status: AccountStatus


class ReportOut(Model):
    """The reporter's own description, and never any message or note (D-12)."""

    id: int
    reporter: PersonSummary
    reported: ReportedPerson
    mentorship_id: int | None
    reason: str
    status: ReportStatus
    admin_action: AdminAction | None
    created_at: datetime
    resolved_at: datetime | None
    resolved_by: PersonSummary | None
