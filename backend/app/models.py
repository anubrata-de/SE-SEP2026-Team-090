"""Tables for accounts and profiles (REQUIREMENTS-ANALYSIS.md §2)."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from sqlalchemy import Enum, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, UTCDateTime, utcnow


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


def _enum(cls: type[StrEnum]) -> Enum:
    return Enum(cls, native_enum=False, length=16, validate_strings=True)


class User(Base):
    """One account, one role. Every account signs in with an IITM Google account; there are no passwords."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    # Google's stable account ID. Accounts are found by this, never by email.
    google_sub: Mapped[str] = mapped_column(String(255), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    # Google profile photo, refreshed on every sign-in.
    avatar_url: Mapped[str | None] = mapped_column(String(2048))
    role: Mapped[Role] = mapped_column(_enum(Role))
    account_status: Mapped[AccountStatus] = mapped_column(_enum(AccountStatus), default=AccountStatus.ACTIVE)
    verification_status: Mapped[VerificationStatus] = mapped_column(
        _enum(VerificationStatus), default=VerificationStatus.PENDING
    )
    rejection_reason: Mapped[str | None] = mapped_column(String(300))
    verified_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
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


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    level: Mapped[StudentLevel] = mapped_column(_enum(StudentLevel))
    expected_graduation: Mapped[str] = mapped_column(String(7))
    summary: Mapped[str] = mapped_column(Text, default="")
    is_hidden: Mapped[bool] = mapped_column(default=False)

    user: Mapped[User] = relationship(back_populates="student_profile")


class MentorProfile(Base):
    __tablename__ = "mentor_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    graduation_year: Mapped[int]
    current_role: Mapped[str] = mapped_column(String(80))
    organisation: Mapped[str] = mapped_column(String(80))
    experience: Mapped[str] = mapped_column(Text)
    modes_offered: Mapped[ModesOffered] = mapped_column(_enum(ModesOffered))
    capacity: Mapped[int]
    accepting_requests: Mapped[bool] = mapped_column(default=True)
    is_hidden: Mapped[bool] = mapped_column(default=False)

    user: Mapped[User] = relationship(back_populates="mentor_profile")
