"""Starting and ending mentorships. Phase 4 adds pause, resume, complete, end and the admin actions."""

from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.mentorships.constants import (
    DEACTIVATION_END_REASON,
    LINKED_STATUSES,
    MentorshipAuditAction,
    MentorshipStatus,
)
from app.modules.mentorships.models import Mentorship
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.requests.models import MentoringRequest


def mentorship_page(mentorship_id: int) -> str:
    return f"/mentorships/{mentorship_id}"


def start(db: Session, request: MentoringRequest, actor_id: int, now: datetime) -> Mentorship:
    """An ACTIVE mentorship of the request's mode, with its CREATE audit row. The caller commits."""
    mentorship = Mentorship(
        request_id=request.id,
        student_id=request.student_id,
        mentor_id=request.mentor_id,
        mode=request.mode,
        status=MentorshipStatus.ACTIVE,
        started_at=now,
        last_activity_at=now,
    )
    db.add(mentorship)
    db.flush()
    audit.record(
        db,
        actor_id=actor_id,
        entity=AuditEntity.MENTORSHIP,
        entity_id=mentorship.id,
        action=MentorshipAuditAction.CREATE,
        to_status=mentorship.status,
    )
    return mentorship


def end_all_for(db: Session, user_id: int) -> None:
    """R10: a participant deactivated, so their ACTIVE, PAUSED and SUSPENDED mentorships end. The caller commits."""
    now = utcnow()
    query = (
        select(Mentorship)
        .where(or_(Mentorship.student_id == user_id, Mentorship.mentor_id == user_id), Mentorship.status.in_(LINKED_STATUSES))
        .with_for_update()
    )
    for mentorship in db.scalars(query):
        previous = mentorship.status
        mentorship.status = MentorshipStatus.ENDED
        mentorship.ended_at = now
        mentorship.end_reason = DEACTIVATION_END_REASON
        audit.record(
            db,
            actor_id=None,
            entity=AuditEntity.MENTORSHIP,
            entity_id=mentorship.id,
            action=MentorshipAuditAction.END,
            from_status=previous,
            to_status=mentorship.status,
            reason=DEACTIVATION_END_REASON,
        )
        other = mentorship.mentor_id if mentorship.student_id == user_id else mentorship.student_id
        notifications.notify(
            db,
            other,
            NotificationType.MENTORSHIP_CHANGED,
            "A mentorship ended because the other participant left",
            link=mentorship_page(mentorship.id),
        )
