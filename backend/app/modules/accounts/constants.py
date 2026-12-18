"""Accounts: tables, statuses, field limits and lifecycles (PRODUCT.md §1 and §3, REQUIREMENTS-ANALYSIS.md §2).

Profile tables, levels, modes and their limits are in app/modules/profiles/constants.py."""

from collections.abc import Mapping
from enum import StrEnum

# ---- Tables ------------------------------------------------------------------------------

USERS_TABLE = "users"
# One row per sign-in, for the admin's activity chart (D-16). Only who and when: no IP address or device.
SIGN_INS_TABLE = "sign_ins"

# Sign-ins older than this are deleted (D-16). The activity chart needs the last 30 days.
SIGN_IN_KEEP_DAYS = 90


# ---- Enums (stored as VARCHAR with a CHECK listing these values) ---------------------------


class Role(StrEnum):
    STUDENT = "STUDENT"
    MENTOR = "MENTOR"
    ADMIN = "ADMIN"


class AccountStatus(StrEnum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    DEACTIVATED = "DEACTIVATED"


class VerificationStatus(StrEnum):
    PENDING = "PENDING"
    VERIFIED = "VERIFIED"
    REJECTED = "REJECTED"


# ---- Field limits, shared by the columns and the request bodies -----------------------------

EMAIL_MAX = 254
GOOGLE_SUB_MAX = 255
AVATAR_URL_MAX = 2048
NAME_MIN, NAME_MAX = 2, 80
REJECTION_REASON_MIN, REJECTION_REASON_MAX = 5, 300


# ---- Lifecycles (PRODUCT.md §3). Anything not listed is 409 INVALID_TRANSITION (R13) --------

VERIFICATION_TRANSITIONS: Mapping[VerificationStatus, frozenset[VerificationStatus]] = {
    VerificationStatus.PENDING: frozenset({VerificationStatus.VERIFIED, VerificationStatus.REJECTED}),
    VerificationStatus.REJECTED: frozenset({VerificationStatus.PENDING}),
}

ACCOUNT_TRANSITIONS: Mapping[AccountStatus, frozenset[AccountStatus]] = {
    AccountStatus.ACTIVE: frozenset({AccountStatus.SUSPENDED, AccountStatus.DEACTIVATED}),
    AccountStatus.SUSPENDED: frozenset({AccountStatus.ACTIVE}),
}


class UserAuditAction(StrEnum):
    """Audit log actions on a USER (R11)."""

    REGISTER = "REGISTER"
    VERIFY = "VERIFY"
    REJECT = "REJECT"
    RESUBMIT = "RESUBMIT"
    SUSPEND = "SUSPEND"
    REINSTATE = "REINSTATE"
    DEACTIVATE = "DEACTIVATE"
    HIDE = "HIDE"
    UNHIDE = "UNHIDE"


ADMIN_ALLOWLIST_REASON = "On the admin allowlist"
AUTO_VERIFY_REASON = "Verified automatically: a new student filled in their profile (D-17)"

# The admin's user list: rows per page unless the caller asks for another size, and the longest name to search for.
USERS_PAGE_SIZE = 20
USER_SEARCH_MAX = 100
