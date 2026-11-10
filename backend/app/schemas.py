"""Request and response bodies. Field names match frontend/src/types/models.ts."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import AccountStatus, ModesOffered, Role, StudentLevel, VerificationStatus


class Model(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, from_attributes=True)


Name = Annotated[str, Field(min_length=2, max_length=80)]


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
    expected_graduation: str = Field(pattern=r"^\d{4}$")


class MentorApplicationIn(Model):
    google_signup_token: str = Field(min_length=1, max_length=4096)
    name: Name | None = Field(default=None, description="Defaults to the name on the Google account.")
    graduation_year: int
    current_role: str = Field(min_length=2, max_length=80)
    organisation: str = Field(min_length=2, max_length=80)
    experience: str = Field(min_length=20, max_length=1000)
    modes_offered: ModesOffered
    confirms_graduate: bool

    @field_validator("graduation_year")
    @classmethod
    def _graduated(cls, year: int) -> int:
        this_year = datetime.now(UTC).year
        if not 2021 <= year <= this_year:
            raise ValueError(f"Choose a graduation year from 2021 to {this_year}.")
        return year

    @field_validator("confirms_graduate")
    @classmethod
    def _confirms(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Only IITM BS graduates can mentor (D-10).")
        return value


# ---- Admin -----------------------------------------------------------------------------


class VerificationQueueItem(Model):
    user: PersonSummary
    submitted_at: datetime
    resubmitted: bool
    # Facts the admin checks. Mentor facts are self-declared claims.
    details: list[str]
    # Always true now that every account is an IITM Google account; kept for the frontend contract.
    iitm_email: bool = True


class RejectIn(Model):
    reason: str = Field(min_length=5, max_length=300)
