"""Account tables (REQUIREMENTS-ANALYSIS.md §2). Names, enums and limits come from constants.py."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import (
    AVATAR_URL_MAX,
    CURRENT_ROLE_MAX,
    EMAIL_MAX,
    EXPECTED_GRADUATION_MAX,
    GOOGLE_SUB_MAX,
    MENTOR_PROFILES_TABLE,
    MIN_CAPACITY,
    NAME_MAX,
    ORGANISATION_MAX,
    REJECTION_REASON_MAX,
    STUDENT_PROFILES_TABLE,
    USERS_TABLE,
    AccountStatus,
    ModesOffered,
    Role,
    StudentLevel,
    VerificationStatus,
)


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


class StudentProfile(Base):
    __tablename__ = STUDENT_PROFILES_TABLE

    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"), primary_key=True)
    level: Mapped[StudentLevel] = mapped_column(enum_column(StudentLevel, "level"))
    expected_graduation: Mapped[str] = mapped_column(String(EXPECTED_GRADUATION_MAX))
    summary: Mapped[str] = mapped_column(Text, default="")
    is_hidden: Mapped[bool] = mapped_column(default=False)

    user: Mapped[User] = relationship(back_populates="student_profile")


class MentorProfile(Base):
    __tablename__ = MENTOR_PROFILES_TABLE
    __table_args__ = (CheckConstraint(f"capacity >= {MIN_CAPACITY}", name="capacity_min"),)

    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"), primary_key=True)
    graduation_year: Mapped[int]
    current_role: Mapped[str] = mapped_column(String(CURRENT_ROLE_MAX))
    organisation: Mapped[str] = mapped_column(String(ORGANISATION_MAX))
    experience: Mapped[str] = mapped_column(Text)
    modes_offered: Mapped[ModesOffered] = mapped_column(enum_column(ModesOffered, "modes_offered"))
    capacity: Mapped[int]
    accepting_requests: Mapped[bool] = mapped_column(default=True)
    is_hidden: Mapped[bool] = mapped_column(default=False)

    user: Mapped[User] = relationship(back_populates="mentor_profile")
