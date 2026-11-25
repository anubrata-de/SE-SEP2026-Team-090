"""Profile tables (REQUIREMENTS-ANALYSIS.md §2): STUDENT_PROFILE, MENTOR_PROFILE, PROFILE_TAG and CAREER_STEP."""

# Both profiles have a career timeline: career_steps rows keyed by the user, newest first.

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, String, Text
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
    PROFILE_LINK_MAX,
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
    # Optional public profile links (https only; see constants.PROFILE_LINK_FIELDS).
    linkedin_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))
    github_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))
    cv_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))

    user: Mapped[User] = relationship(back_populates="student_profile")
    # The student's experience so far: jobs, internships and study. Newest first, as for mentors.
    career_steps: Mapped[list[CareerStep]] = relationship(
        primaryjoin="StudentProfile.user_id == foreign(CareerStep.user_id)",
        cascade="all, delete-orphan",
        # A user is a student or a mentor, never both, so the two timelines never share rows.
        overlaps="career_steps",
        order_by=lambda: (CareerStep.end_year.desc().nulls_first(), CareerStep.start_year.desc(), CareerStep.id),
    )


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
    # Optional public profile links (https only; see constants.PROFILE_LINK_FIELDS).
    linkedin_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))
    github_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))
    cv_url: Mapped[str | None] = mapped_column(String(PROFILE_LINK_MAX))

    user: Mapped[User] = relationship(back_populates="mentor_profile")
    # Newest first: current steps, then by end year, then by start year. Saved in that order, so ties keep it.
    career_steps: Mapped[list[CareerStep]] = relationship(
        primaryjoin="MentorProfile.user_id == foreign(CareerStep.user_id)",
        cascade="all, delete-orphan",
        # A user is a student or a mentor, never both, so the two timelines never share rows.
        overlaps="career_steps",
        order_by=lambda: (CareerStep.end_year.desc().nulls_first(), CareerStep.start_year.desc(), CareerStep.id),
    )


class ProfileTag(Base):
    """A pathway, domain or skill on a student's or mentor's profile."""

    __tablename__ = PROFILE_TAGS_TABLE

    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE), primary_key=True, index=True)


class CareerStep(Base):
    """One job or course of study on a student's or mentor's career timeline."""

    __tablename__ = CAREER_STEPS_TABLE
    __table_args__ = (
        CheckConstraint(f"start_year >= {CAREER_EARLIEST_YEAR}", name="start_year_min"),
        CheckConstraint("end_year IS NULL OR end_year >= start_year", name="end_after_start"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(fk(USERS_TABLE, ondelete="CASCADE"), index=True)
    kind: Mapped[CareerKind] = mapped_column(enum_column(CareerKind, "kind"))
    title: Mapped[str] = mapped_column(String(CAREER_TITLE_MAX))
    organisation: Mapped[str] = mapped_column(String(CAREER_ORGANISATION_MAX))
    start_year: Mapped[int]
    # Null while this is still what they do.
    end_year: Mapped[int | None]
    summary: Mapped[str] = mapped_column(String(CAREER_SUMMARY_MAX), default="")
