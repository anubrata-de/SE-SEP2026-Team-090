"""Audit log: table, entity types and limits (R11, frontend/src/mocks/README.md "Audit log").

Each module lists its own actions next to its lifecycles, e.g. accounts.constants.UserAuditAction.
"""

from enum import StrEnum

AUDIT_LOG_TABLE = "audit_log"

# A trigger refuses UPDATE and DELETE on audit_log, so not even an admin can change history.
APPEND_ONLY_FUNCTION = "audit_log_refuse_change"
APPEND_ONLY_TRIGGER = "audit_log_append_only"


class AuditEntity(StrEnum):
    USER = "USER"
    MENTORING_REQUEST = "MENTORING_REQUEST"
    MENTORSHIP = "MENTORSHIP"
    SESSION = "SESSION"
    REPORT = "REPORT"
    TAG = "TAG"
    SETTING = "SETTING"


ACTION_MAX = 40  # e.g. "VERIFY", or "SET <rule key>" for settings
# Statuses, or the old and new value for RENAME (tag names) and SET (rule values).
STATUS_MAX = 80
REASON_MAX = 500

AUDIT_PAGE_SIZE = 25
