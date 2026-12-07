"""The request sweep (D-02): expires unanswered requests and reminds mentors before they do.

`app/jobs.py` runs it before reads that depend on it, so an expired request is never shown as
pending, and every few minutes in the background. Rows are taken with FOR UPDATE SKIP LOCKED,
so two sweeps at once never handle the same request twice. The people involved are held first
(common/locks.py), so a sweep can't deadlock with one of them being suspended or deactivated; a
request whose student or mentor is locked waits for the next sweep.
"""

import math
from datetime import timedelta

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, selectinload

from app.common.clock import utcnow
from app.common.locks import hold_free_rows
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.requests.constants import (
    FIND_MENTORS_PAGE,
    MAX_REMINDERS,
    MENTOR_REQUESTS_PAGE,
    RequestAuditAction,
    RequestStatus,
)
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import get_rules

_DAY = timedelta(days=1)


def _first_name(name: str) -> str:
    return name.split(" ")[0]


def sweep(db: Session) -> int:
    """Expires overdue PENDING requests and sends due reminders. Returns how many requests it changed."""
    rules = get_rules(db)
    now = utcnow()
    is_due = (
        MentoringRequest.status == RequestStatus.PENDING,
        or_(
            MentoringRequest.expires_at <= now,
            and_(
                MentoringRequest.reminders_sent < MAX_REMINDERS,
                MentoringRequest.created_at <= now - timedelta(days=rules.reminder_first_day),
            ),
        ),
    )
    pairs = db.execute(select(MentoringRequest.student_id, MentoringRequest.mentor_id).where(*is_due)).all()
    if not pairs:
        return 0
    held = hold_free_rows(db, User, {user_id for pair in pairs for user_id in pair})
    due = (
        select(MentoringRequest)
        .where(*is_due, MentoringRequest.student_id.in_(held), MentoringRequest.mentor_id.in_(held))
        .options(selectinload(MentoringRequest.student), selectinload(MentoringRequest.mentor))
        .with_for_update(skip_locked=True, of=MentoringRequest)
    )
    changed = 0
    for request in db.scalars(due):
        if request.expires_at <= now:
            request.status = RequestStatus.EXPIRED
            request.decided_at = request.expires_at  # The cooldown runs from the expiry time (D-03).
            audit.record(
                db,
                actor_id=None,
                entity=AuditEntity.MENTORING_REQUEST,
                entity_id=request.id,
                action=RequestAuditAction.EXPIRE,
                from_status=RequestStatus.PENDING,
                to_status=request.status,
            )
            notifications.notify(
                db,
                request.student_id,
                NotificationType.REQUEST_EXPIRED,
                f"Your request to {_first_name(request.mentor.name)} expired",
                f"No reply within {rules.request_expiry_days} days. Try one of your suggested mentors.",
                link=FIND_MENTORS_PAGE,
            )
            changed += 1
            continue

        age_in_days = (now - request.created_at) / _DAY
        reminders_due = 2 if age_in_days >= rules.reminder_second_day else 1 if age_in_days >= rules.reminder_first_day else 0
        if reminders_due > request.reminders_sent:
            request.reminders_sent = reminders_due
            days_left = max(1, math.ceil((request.expires_at - now) / _DAY))
            notifications.notify(
                db,
                request.mentor_id,
                NotificationType.REQUEST_REMINDER,
                f"Reminder: {_first_name(request.student.name)} is waiting for a reply",
                f"The request expires in {days_left} day{'' if days_left == 1 else 's'}.",
                link=MENTOR_REQUESTS_PAGE,
            )
            changed += 1
    db.commit()  # Even if nothing changed, so the read that follows doesn't keep these locks.
    return changed
