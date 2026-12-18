"""The sessions and feedback tables (REQUIREMENTS-ANALYSIS.md §2, SESSION and FEEDBACK)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.mentorships.constants import MENTORSHIPS_TABLE
from app.modules.sessions.constants import (
    AGENDA_MAX,
    COMMENT_MAX,
    DURATION_MAX,
    DURATION_MIN,
    FEEDBACK_TABLE,
    MEET_LINK_MAX,
    RATING_MAX,
    RATING_MIN,
    SESSION_MISSES_TABLE,
    SESSIONS_TABLE,
    MissedBy,
    SessionStatus,
)

if TYPE_CHECKING:
    from app.modules.accounts.models import User


class MentoringSession(Base):
    """One call. Named so it isn't mistaken for a database session or a login session."""

    __tablename__ = SESSIONS_TABLE
    __table_args__ = (
        Index(f"ix_{SESSIONS_TABLE}_mentorship_id_scheduled_at", "mentorship_id", "scheduled_at"),
        CheckConstraint(f"duration_min BETWEEN {DURATION_MIN} AND {DURATION_MAX}", name="duration_min_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    mentorship_id: Mapped[int] = mapped_column(fk(MENTORSHIPS_TABLE))
    scheduled_at: Mapped[datetime] = mapped_column(UTCDateTime())
    duration_min: Mapped[int]
    meet_link: Mapped[str | None] = mapped_column(String(MEET_LINK_MAX))
    agenda: Mapped[str] = mapped_column(String(AGENDA_MAX))
    shared_notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[SessionStatus] = mapped_column(enum_column(SessionStatus, "status"), default=SessionStatus.PROPOSED)
    proposed_by_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    # Set when the other participant agrees (R15), and kept if the session is later cancelled or missed: it's what
    # uses up a one-off mentorship's allowance, and what admins see counted.
    confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    # Feedback stays open for feedback_window_days from here (D-07).
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    proposed_by: Mapped[User] = relationship()


class Feedback(Base):
    """One participant's rating of a completed session. Never edited (R8)."""

    __tablename__ = FEEDBACK_TABLE
    __table_args__ = (
        UniqueConstraint("session_id", "given_by_id"),  # R8: one per participant per session.
        CheckConstraint(f"rating BETWEEN {RATING_MIN} AND {RATING_MAX}", name="rating_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(fk(SESSIONS_TABLE))
    given_by_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    rating: Mapped[int]
    comment: Mapped[str] = mapped_column(String(COMMENT_MAX), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class SessionMiss(Base):
    """Who missed a MISSED session, as the mentor marked it. Its own table so existing databases get it without a
    migration. A MISSED session without a row was marked before this was asked, and counts against the student."""

    __tablename__ = SESSION_MISSES_TABLE

    session_id: Mapped[int] = mapped_column(fk(SESSIONS_TABLE), primary_key=True)
    missed_by: Mapped[MissedBy] = mapped_column(enum_column(MissedBy, "missed_by"))
