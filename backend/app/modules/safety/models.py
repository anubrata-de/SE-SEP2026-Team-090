"""The reports and blocks tables (REQUIREMENTS-ANALYSIS.md §2, REPORT and BLOCK)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.common.clock import utcnow
from app.db.base import Base, UTCDateTime, enum_column, fk
from app.modules.accounts.constants import USERS_TABLE
from app.modules.mentorships.constants import MENTORSHIPS_TABLE
from app.modules.safety.constants import BLOCKS_TABLE, REPORT_REASON_MAX, REPORTS_TABLE, AdminAction, ReportStatus

if TYPE_CHECKING:
    from app.modules.accounts.models import User


class Report(Base):
    """One person's complaint about another, in their own words. No message or note is ever attached (D-12)."""

    __tablename__ = REPORTS_TABLE
    __table_args__ = (
        Index(f"ix_{REPORTS_TABLE}_reported_user_id_status", "reported_user_id", "status"),
        CheckConstraint("reporter_id <> reported_user_id", name="not_self"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    reporter_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    reported_user_id: Mapped[int] = mapped_column(fk(USERS_TABLE))
    # The mentorship it happened in, if the reporter named one: always one between these two people.
    mentorship_id: Mapped[int | None] = mapped_column(fk(MENTORSHIPS_TABLE), index=True)
    reason: Mapped[str] = mapped_column(String(REPORT_REASON_MAX))
    status: Mapped[ReportStatus] = mapped_column(enum_column(ReportStatus, "status"), default=ReportStatus.OPEN)
    admin_action: Mapped[AdminAction | None] = mapped_column(enum_column(AdminAction, "admin_action"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    resolved_by_id: Mapped[int | None] = mapped_column(fk(USERS_TABLE))

    reporter: Mapped[User] = relationship(foreign_keys=[reporter_id])
    reported: Mapped[User] = relationship(foreign_keys=[reported_user_id])
    resolved_by: Mapped[User | None] = relationship(foreign_keys=[resolved_by_id])


class Block(Base):
    """`blocker` has blocked `blocked`. It works both ways (discovery/links.py), but only the blocker sees it."""

    __tablename__ = BLOCKS_TABLE
    __table_args__ = (CheckConstraint("blocker_id <> blocked_id", name="not_self"),)

    blocker_id: Mapped[int] = mapped_column(fk(USERS_TABLE), primary_key=True)
    blocked_id: Mapped[int] = mapped_column(fk(USERS_TABLE), primary_key=True, index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
