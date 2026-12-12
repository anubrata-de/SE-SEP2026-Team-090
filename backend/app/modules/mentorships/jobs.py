"""The inactivity nudge (R12, D-08): both participants hear once when a mentorship goes quiet.

Run by `app/jobs.py`. Nothing is ever paused or ended automatically, and `is_stale` is worked out when read.
Locks are taken as in app/modules/requests/jobs.py.
"""

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.common.locks import hold_free_rows
from app.modules.accounts.models import User
from app.modules.mentorships.constants import OPEN_STATUSES
from app.modules.mentorships.models import Mentorship
from app.modules.mentorships.service import mentorship_page
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.rules.service import get_rules


def sweep(db: Session) -> int:
    """Nudges both participants of each ACTIVE or PAUSED mentorship with no activity for inactivity_nudge_days.

    Once per quiet spell: new activity clears `nudged_at` (service.touch). Returns how many mentorships it nudged.
    """
    now = utcnow()
    is_quiet = (
        Mentorship.status.in_(OPEN_STATUSES),
        Mentorship.nudged_at.is_(None),
        Mentorship.last_activity_at <= now - timedelta(days=get_rules(db).inactivity_nudge_days),
    )
    pairs = db.execute(select(Mentorship.student_id, Mentorship.mentor_id).where(*is_quiet)).all()
    if not pairs:
        return 0
    held = hold_free_rows(db, User, {user_id for pair in pairs for user_id in pair})
    quiet = (
        select(Mentorship)
        .where(*is_quiet, Mentorship.student_id.in_(held), Mentorship.mentor_id.in_(held))
        .with_for_update(skip_locked=True)
    )
    nudged = 0
    for mentorship in db.scalars(quiet):
        mentorship.nudged_at = now
        for user_id in (mentorship.student_id, mentorship.mentor_id):
            notifications.notify(
                db,
                user_id,
                NotificationType.INACTIVITY_NUDGE,
                "Your mentorship has been quiet for a while",
                "Send a message or propose a session to keep it going.",
                link=mentorship_page(mentorship.id),
            )
        nudged += 1
    db.commit()  # Even if nothing changed, so the read that follows doesn't keep these locks.
    return nudged
