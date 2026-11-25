"""The mentoring_requests table (REQUIREMENTS-ANALYSIS.md §2, MENTORING_REQUEST)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.profiles.constants import Mode
from app.modules.requests.constants import (
    DECLINE_NOTE_MAX,
    MAX_REMINDERS,
    PENDING_PAIR_INDEX,
    REQUESTS_TABLE,
    DeclineReason,
    RequestStatus,
)
from app.modules.tags.constants import TAGS_TABLE

if TYPE_CHECKING:
    from app.modules.accounts.models import User
    from app.modules.mentorships.models import Mentorship
    from app.modules.tags.models import Tag


class MentoringRequest(Base):
    __tablename__ = REQUESTS_TABLE
    __table_args__ = (
        Index(
            PENDING_PAIR_INDEX,
            "student_id",
            "mentor_id",
            unique=True,
            postgresql_where=text(f"status = '{RequestStatus.PENDING.value}'"),
            sqlite_where=text(f"status = '{RequestStatus.PENDING.value}'"),  # USE_MOCK_DATA
        ),
        Index(f"ix_{REQUESTS_TABLE}_student_id_status", "student_id", "status"),
        Index(f"ix_{REQUESTS_TABLE}_mentor_id_status", "mentor_id", "status"),
        # The sweep looks for PENDING requests that are due to expire or due a reminder.
        Index(f"ix_{REQUESTS_TABLE}_status_expires_at", "status", "expires_at"),
        CheckConstraint(f"reminders_sent BETWEEN 0 AND {MAX_REMINDERS}", name="reminders_sent_range"),
        CheckConstraint("student_id <> mentor_id", name="not_self"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    mentor_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    # The decision the student faces: a PATHWAY tag.
    decision_tag_id: Mapped[int] = mapped_column(fk(TAGS_TABLE))
    already_tried: Mapped[str] = mapped_column(Text)
    question: Mapped[str] = mapped_column(Text)
    mode: Mapped[Mode] = mapped_column(enum_column(Mode, "mode"))
    status: Mapped[RequestStatus] = mapped_column(enum_column(RequestStatus, "status"), default=RequestStatus.PENDING)
    decline_reason: Mapped[DeclineReason | None] = mapped_column(enum_column(DeclineReason, "decline_reason"))
    decline_note: Mapped[str | None] = mapped_column(String(DECLINE_NOTE_MAX))
    referred_mentor_id: Mapped[int | None] = mapped_column(fk(USERS_TABLE))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    # When it was accepted, declined, withdrawn, expired or cancelled. Cooldowns run from here (D-03).
    decided_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    reminders_sent: Mapped[int] = mapped_column(default=0)

    student: Mapped[User] = relationship(foreign_keys=[student_id])
    mentor: Mapped[User] = relationship(foreign_keys=[mentor_id])
    referred_mentor: Mapped[User | None] = relationship(foreign_keys=[referred_mentor_id])
    decision: Mapped[Tag] = relationship()
    mentorship: Mapped[Mentorship | None] = relationship(back_populates="request")
