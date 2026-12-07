"""Account request and response bodies. Field names match frontend/src/types/models.ts."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, field_validator

from app.common.schemas import Model
from app.modules.accounts.constants import (
    NAME_MAX,
    NAME_MIN,
    REJECTION_REASON_MAX,
    REJECTION_REASON_MIN,
    AccountStatus,
    Role,
    VerificationStatus,
)
from app.modules.profiles.constants import EXPECTED_GRADUATION_PATTERN, StudentLevel
from app.modules.profiles.schemas import MentorDetailsIn

Name = Annotated[str, Field(min_length=NAME_MIN, max_length=NAME_MAX)]


# ---- Accounts --------------------------------------------------------------------


class MeOut(Model):
    """The logged-in user. The only response that ever includes an email address (R7)."""

    id: int
    name: str
    email: str
    role: Role
    account_status: AccountStatus
    verification_status: VerificationStatus
    rejection_reason: str | None
    can_resubmit: bool
    avatar_url: str | None
    created_at: datetime
    # The profile has a pathway and a domain, so the account is in the admin's verification queue.
    # Always true for admins. Set by accounts.service.me_out.
    profile_complete: bool = False


class PersonSummary(Model):
    """Another user as everyone else sees them: never contact details (R7)."""

    id: int
    name: str
    role: Role
    avatar_url: str | None


class UpdateMeIn(Model):
    name: Name | None = None


# ---- Google sign-in and sign-up ------------------------------------------------------


class GoogleSignInIn(Model):
    credential: str = Field(min_length=1, max_length=8192, description="The ID token from Google's button.")


class LoggedIn(Model):
    status: Literal["LOGGED_IN"] = "LOGGED_IN"
    user: MeOut


class SignupRequired(Model):
    """No account yet: send `signup_token` with the sign-up form for `role`."""

    status: Literal["SIGNUP_REQUIRED"] = "SIGNUP_REQUIRED"
    signup_token: str
    role: Literal[Role.STUDENT, Role.MENTOR]
    email: str
    name: str
    avatar_url: str | None


class StudentSignupIn(Model):
    google_signup_token: str = Field(min_length=1, max_length=4096)
    name: Name | None = Field(default=None, description="Defaults to the name on the Google account.")
    level: StudentLevel
    expected_graduation: str = Field(pattern=EXPECTED_GRADUATION_PATTERN)


class MentorApplicationIn(MentorDetailsIn):
    google_signup_token: str = Field(min_length=1, max_length=4096)
    name: Name | None = Field(default=None, description="Defaults to the name on the Google account.")
    confirms_graduate: bool

    @field_validator("confirms_graduate")
    @classmethod
    def _confirms(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Only IITM BS graduates can mentor (D-10).")
        return value


# ---- Admin verification ------------------------------------------------------------------


class VerificationQueueItem(Model):
    user: PersonSummary
    submitted_at: datetime
    resubmitted: bool
    # Facts the admin checks. Mentor facts are self-declared claims.
    details: list[str]
    # Always true now that every account is an IITM Google account; kept for the frontend contract.
    iitm_email: bool = True


class AdminUserRow(Model):
    """One account in the admin's user list. Never an email address (R7)."""

    id: int
    name: str
    role: Role
    account_status: AccountStatus
    verification_status: VerificationStatus
    # An admin hid their profile from search and suggestions (R5).
    hidden: bool
    created_at: datetime
    # Reports about them that are still OPEN.
    open_reports: int


class RejectIn(Model):
    reason: str = Field(min_length=REJECTION_REASON_MIN, max_length=REJECTION_REASON_MAX)
