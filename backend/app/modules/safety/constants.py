"""Reports and blocks: tables, statuses, lifecycle, limits and audit actions (PRODUCT.md §3 "Report")."""

from collections.abc import Mapping
from enum import StrEnum

REPORTS_TABLE = "reports"
BLOCKS_TABLE = "blocks"


class ReportStatus(StrEnum):
    OPEN = "OPEN"
    RESOLVED = "RESOLVED"


class AdminAction(StrEnum):
    """What the admin did about a report. Only SUSPENSION changes anything: it suspends the reported account."""

    NONE = "NONE"
    WARNING = "WARNING"
    SUSPENSION = "SUSPENSION"


REPORT_TRANSITIONS: Mapping[ReportStatus, frozenset[ReportStatus]] = {
    ReportStatus.OPEN: frozenset({ReportStatus.RESOLVED}),
}


class ReportAuditAction(StrEnum):
    """Audit log actions on a REPORT (R11). Blocking isn't a status change, so it isn't audited."""

    CREATE = "CREATE"
    RESOLVE = "RESOLVE"


REPORT_REASON_MIN, REPORT_REASON_MAX = 20, 1000
