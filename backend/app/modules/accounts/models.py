"""The users and sign_ins tables (REQUIREMENTS-ANALYSIS.md §2). Names, enums and limits come from constants.py."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import (
    AVATAR_URL_MAX,
    EMAIL_MAX,
    GOOGLE_SUB_MAX,
    NAME_MAX,
    REJECTION_REASON_MAX,
    SIGN_INS_TABLE,
    USERS_TABLE,
    AccountStatus,
    Role,
    VerificationStatus,
)

if TYPE_CHECKING:
    from app.modules.profiles.models import MentorProfile, StudentProfile


class User(Base):
    """One account, one role. Every account signs in with an IITM Google account; there are no passwords."""

    __tablename__ = USERS_TABLE

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(EMAIL_MAX), unique=True)
    # Google's stable account ID. Accounts are found by this, never by email.
    google_sub: Mapped[str] = mapped_column(String(GOOGLE_SUB_MAX), unique=True)
    name: Mapped[str] = mapped_column(String(NAME_MAX))
    # Google profile photo, refreshed on every sign-in.
    avatar_url: Mapped[str | None] = mapped_column(String(AVATAR_URL_MAX))
    role: Mapped[Role] = mapped_column(enum_column(Role, "role"))
    account_status: Mapped[AccountStatus] = mapped_column(
        enum_column(AccountStatus, "account_status"), default=AccountStatus.ACTIVE
    )
    verification_status: Mapped[VerificationStatus] = mapped_column(
        enum_column(VerificationStatus, "verification_status"), default=VerificationStatus.PENDING
    )
    rejection_reason: Mapped[str | None] = mapped_column(String(REJECTION_REASON_MAX))
    verified_by_id: Mapped[int | None] = mapped_column(fk(USERS_TABLE))
    verified_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    rejected_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    profile_edited_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    submitted_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    resubmitted: Mapped[bool] = mapped_column(default=False)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)

    student_profile: Mapped[StudentProfile | None] = relationship(back_populates="user", cascade="all, delete-orphan")
    mentor_profile: Mapped[MentorProfile | None] = relationship(back_populates="user", cascade="all, delete-orphan")

    @property
    def can_resubmit(self) -> bool:
        """True when REJECTED and the profile was edited after the rejection (D-11)."""
        return (
            self.verification_status == VerificationStatus.REJECTED
            and self.profile_edited_at is not None
            and self.rejected_at is not None
            and self.profile_edited_at > self.rejected_at
        )


class SignIn(Base):
    """One sign-in, sign-up included: who and when, nothing else (D-16). Kept for SIGN_IN_KEEP_DAYS."""

    __tablename__ = SIGN_INS_TABLE
    # The activity chart reads the last few weeks; the daily job deletes the oldest.
    __table_args__ = (Index(f"ix_{SIGN_INS_TABLE}_signed_in_at", "signed_in_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"))
    signed_in_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
