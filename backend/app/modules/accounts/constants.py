"""Accounts: tables, statuses, field limits and lifecycles (PRODUCT.md §1 and §3, REQUIREMENTS-ANALYSIS.md §2)."""

from collections.abc import Mapping
from enum import StrEnum

# ---- Tables ------------------------------------------------------------------------------

USERS_TABLE = "users"
STUDENT_PROFILES_TABLE = "student_profiles"
MENTOR_PROFILES_TABLE = "mentor_profiles"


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


class StudentLevel(StrEnum):
    FOUNDATION = "FOUNDATION"
    DIPLOMA = "DIPLOMA"
    DEGREE = "DEGREE"


class ModesOffered(StrEnum):
    ONE_OFF = "ONE_OFF"
    ONGOING = "ONGOING"
    BOTH = "BOTH"


# ---- Field limits, shared by the columns and the request bodies -----------------------------

EMAIL_MAX = 254
GOOGLE_SUB_MAX = 255
AVATAR_URL_MAX = 2048
NAME_MIN, NAME_MAX = 2, 80
REJECTION_REASON_MIN, REJECTION_REASON_MAX = 5, 300
EXPECTED_GRADUATION_MAX = 7
CURRENT_ROLE_MIN, CURRENT_ROLE_MAX = 2, 80
ORGANISATION_MIN, ORGANISATION_MAX = 2, 80
EXPERIENCE_MIN, EXPERIENCE_MAX = 20, 1000
FIRST_GRADUATION_YEAR = 2021  # The first IITM BS graduates (D-10).
MIN_CAPACITY = 1  # R3. The maximum is the max_capacity rule setting.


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
