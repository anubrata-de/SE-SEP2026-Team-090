"""Profile tables (REQUIREMENTS-ANALYSIS.md §2): STUDENT_PROFILE, MENTOR_PROFILE, PROFILE_TAG and CAREER_STEP."""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.profiles.constants import (
    CAREER_EARLIEST_YEAR,
    CAREER_ORGANISATION_MAX,
    CAREER_STEPS_TABLE,
    CAREER_SUMMARY_MAX,
    CAREER_TITLE_MAX,
    CURRENT_ROLE_MAX,
    EXPECTED_GRADUATION_MAX,
    MENTOR_PROFILES_TABLE,
    MIN_CAPACITY,
    ORGANISATION_MAX,
    PROFILE_TAGS_TABLE,
    STUDENT_PROFILES_TABLE,
    CareerKind,
    ModesOffered,
    StudentLevel,
)
from app.modules.tags.constants import TAGS_TABLE

if TYPE_CHECKING:
    from app.modules.accounts.models import User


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
    # Newest first: current steps, then by end year, then by start year. Saved in that order, so ties keep it.
    career_steps: Mapped[list[CareerStep]] = relationship(
        back_populates="mentor",
        cascade="all, delete-orphan",
        order_by=lambda: (CareerStep.end_year.desc().nulls_first(), CareerStep.start_year.desc(), CareerStep.id),
    )


class ProfileTag(Base):
    """A pathway, domain or skill on a student's or mentor's profile."""

    __tablename__ = PROFILE_TAGS_TABLE

    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), primary_key=True, index=True)


class CareerStep(Base):
    """One job, or one course of study after the BS, on a mentor's career path."""

    __tablename__ = CAREER_STEPS_TABLE
    __table_args__ = (
        CheckConstraint(f"start_year >= {CAREER_EARLIEST_YEAR}", name="start_year_min"),
        CheckConstraint("end_year IS NULL OR end_year >= start_year", name="end_after_start"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey(f"{MENTOR_PROFILES_TABLE}.user_id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[CareerKind] = mapped_column(enum_column(CareerKind, "kind"))
    title: Mapped[str] = mapped_column(String(CAREER_TITLE_MAX))
    organisation: Mapped[str] = mapped_column(String(CAREER_ORGANISATION_MAX))
    start_year: Mapped[int]
    # Null while this is still what they do.
    end_year: Mapped[int | None]
    summary: Mapped[str] = mapped_column(String(CAREER_SUMMARY_MAX), default="")

    mentor: Mapped[MentorProfile] = relationship(back_populates="career_steps")
