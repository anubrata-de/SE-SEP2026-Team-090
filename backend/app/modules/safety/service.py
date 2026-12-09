"""Reporting and blocking (E6, PRODUCT.md §3 "Report"), and how an admin resolves a report."""

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.common.clock import utcnow
from app.common.locks import get_for_update, hold_rows
from app.common.transitions import require_transition
from app.errors import ApiError, not_found
from app.modules.accounts import service as accounts
from app.modules.accounts.constants import AccountStatus, Role
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.mentorships import service as mentorships
from app.modules.safety.constants import REPORT_TRANSITIONS, AdminAction, ReportAuditAction, ReportStatus
from app.modules.safety.models import Block, Report
from app.modules.safety.schemas import CreateReportIn, ReportOut


def _another_person(db: Session, user: User, other_id: int, field: str, message: str) -> User:
    """Another student or mentor. Reporting or blocking yourself or an admin is refused."""
    other = db.get(User, other_id)
    if other is None:
        raise not_found("That user")
    if other.id == user.id or other.role == Role.ADMIN:
        raise ApiError(400, "VALIDATION", message, {field: message})
    return other


# ---- Reports ------------------------------------------------------------------------------


def create_report(db: Session, reporter: User, body: CreateReportIn) -> ReportOut:
    """A new OPEN report. The reported person isn't told."""
    reported = _another_person(db, reporter, body.reported_user_id, "reported_user_id", "Choose the person you want to report.")
    if body.mentorship_id is not None:
        mentorship = mentorships.own(db, reporter, body.mentorship_id)
        if mentorship.other_participant(reporter.id) != reported.id:
            message = "That mentorship is with someone else."
            raise ApiError(400, "VALIDATION", message, {"mentorship_id": message})

    hold_rows(db, User, (reporter.id, reported.id))  # The report points at the users and the mentorship: users first.
    report = Report(
        reporter=reporter, reported=reported, mentorship_id=body.mentorship_id, reason=body.reason, status=ReportStatus.OPEN
    )
    db.add(report)
    db.flush()
    _audit(db, reporter, report, ReportAuditAction.CREATE)
    db.commit()
    return ReportOut.model_validate(report)


def _audit(
    db: Session,
    actor: User,
    report: Report,
    action: ReportAuditAction,
    previous: ReportStatus | None = None,
    reason: str | None = None,
) -> None:
    audit.record(
        db,
        actor_id=actor.id,
        entity=AuditEntity.REPORT,
        entity_id=report.id,
        action=action,
        from_status=previous,
        to_status=report.status,
        reason=reason,
    )


def list_reports(db: Session, status: ReportStatus | None = None) -> list[ReportOut]:
    """Every report, newest first, for an admin."""
    query = (
        select(Report)
        .options(selectinload(Report.reporter), selectinload(Report.reported), selectinload(Report.resolved_by))
        .order_by(Report.created_at.desc(), Report.id.desc())
    )
    if status is not None:
        query = query.where(Report.status == status)
    return [ReportOut.model_validate(report) for report in db.scalars(query)]


def resolve_report(db: Session, admin: User, report_id: int, action: AdminAction) -> ReportOut:
    """OPEN → RESOLVED with the action taken. SUSPENSION also suspends the reported account if it's still active (R10)."""
    report = db.get(Report, report_id)
    if report is None:
        raise not_found("That report")
    # The account before the report, as everywhere (common/locks.py).
    reported = accounts.lock_leaving(db, report.reported_user_id) if action == AdminAction.SUSPENSION else None
    report = get_for_update(db, Report, report_id)
    assert report is not None
    require_transition(REPORT_TRANSITIONS, report.status, ReportStatus.RESOLVED, "This report is already resolved.")

    previous = report.status
    report.status = ReportStatus.RESOLVED
    report.admin_action = action
    report.resolved_at = utcnow()
    report.resolved_by = admin
    _audit(db, admin, report, ReportAuditAction.RESOLVE, previous, action)
    if reported is not None and reported.account_status == AccountStatus.ACTIVE:
        accounts.suspend_locked(db, admin, reported)
    db.commit()
    return ReportOut.model_validate(report)


# ---- Blocks -------------------------------------------------------------------------------


def block(db: Session, user: User, other_id: int) -> None:
    """Blocks another person. They aren't told, and blocking them again changes nothing."""
    other = _another_person(db, user, other_id, "user_id", "You can't block this account.")
    if db.get(Block, (user.id, other.id)) is not None:
        return
    db.add(Block(blocker_id=user.id, blocked_id=other.id))
    try:
        db.commit()
    except IntegrityError:  # The same block, sent twice at once. The other one is saved.
        db.rollback()


def unblock(db: Session, user: User, other_id: int) -> None:
    """Removes the user's own block, if there is one. A block in the other direction stays."""
    db.execute(delete(Block).where(Block.blocker_id == user.id, Block.blocked_id == other_id))
    db.commit()
