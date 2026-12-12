"""The mentorships and messages tables (REQUIREMENTS-ANALYSIS.md §2, MENTORSHIP and MESSAGE)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.mentorships.constants import END_REASON_MAX, MENTORSHIPS_TABLE, MESSAGES_TABLE, MentorshipStatus
from app.modules.profiles.constants import Mode
from app.modules.requests.constants import REQUESTS_TABLE

if TYPE_CHECKING:
    from app.modules.accounts.models import User
    from app.modules.requests.models import MentoringRequest


class Mentorship(Base):
    __tablename__ = MENTORSHIPS_TABLE
    __table_args__ = (
        Index(f"ix_{MENTORSHIPS_TABLE}_mentor_id_status", "mentor_id", "status"),
        Index(f"ix_{MENTORSHIPS_TABLE}_student_id_status", "student_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # One mentorship per accepted request, so an accept can't be processed twice.
    request_id: Mapped[int] = mapped_column(fk(REQUESTS_TABLE), unique=True)
    student_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    mentor_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    mode: Mapped[Mode] = mapped_column(enum_column(Mode, "mode"))
    status: Mapped[MentorshipStatus] = mapped_column(
        enum_column(MentorshipStatus, "status"), default=MentorshipStatus.ACTIVE
    )
    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    end_reason: Mapped[str | None] = mapped_column(String(END_REASON_MAX))
    # A message or any session action counts as activity (R12).
    last_activity_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    nudged_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    request: Mapped[MentoringRequest] = relationship(back_populates="mentorship")
    student: Mapped[User] = relationship(foreign_keys=[student_id])
    mentor: Mapped[User] = relationship(foreign_keys=[mentor_id])

    def other_participant(self, user_id: int) -> int:
        return self.mentor_id if user_id == self.student_id else self.student_id


class Message(Base):
    """One message in a mentorship's thread. Only its two participants can ever read it (R9, D-12)."""

    __tablename__ = MESSAGES_TABLE
    # A thread, oldest first.
    __table_args__ = (Index(f"ix_{MESSAGES_TABLE}_mentorship_id_created_at", "mentorship_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    mentorship_id: Mapped[int] = mapped_column(fk(MENTORSHIPS_TABLE))
    sender_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)

    sender: Mapped[User] = relationship()
