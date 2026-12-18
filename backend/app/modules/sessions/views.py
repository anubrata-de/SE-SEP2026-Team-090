"""Sessions as a participant sees them.

Kept apart from service.py because a mentorship's response includes its next session, and the session
rules in service.py need the mentorship rules: this file imports neither service.
"""

from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.modules.accounts.schemas import PersonSummary
from app.modules.rules.service import get_rules
from app.modules.sessions.constants import SessionStatus
from app.modules.sessions.models import Feedback, MentoringSession, SessionMiss
from app.modules.sessions.schemas import FeedbackGiven, SessionFeedback, SessionOut


def session_views(db: Session, sessions: Sequence[MentoringSession], viewer_id: int) -> list[SessionOut]:
    """Each session, with the viewer's own feedback and whether they can still give it."""
    if not sessions:
        return []
    window = timedelta(days=get_rules(db).feedback_window_days)
    now = utcnow()
    given = select(Feedback).where(Feedback.session_id.in_([s.id for s in sessions]), Feedback.given_by_id == viewer_id)
    mine = {feedback.session_id: feedback for feedback in db.scalars(given)}
    missed = [s.id for s in sessions if s.status == SessionStatus.MISSED]
    missed_by = {miss.session_id: miss.missed_by for miss in db.scalars(select(SessionMiss).where(SessionMiss.session_id.in_(missed)))}

    views = []
    for session in sessions:
        own = mine.get(session.id)
        closes_at = session.completed_at + window if session.completed_at else None
        views.append(
            SessionOut(
                id=session.id,
                mentorship_id=session.mentorship_id,
                scheduled_at=session.scheduled_at,
                duration_min=session.duration_min,
                meet_link=session.meet_link,
                agenda=session.agenda,
                shared_notes=session.shared_notes,
                status=session.status,
                proposed_by=PersonSummary.model_validate(session.proposed_by),
                confirmed_at=session.confirmed_at,
                created_at=session.created_at,
                completed_at=session.completed_at,
                missed_by=missed_by.get(session.id),
                feedback=SessionFeedback(
                    open=session.status == SessionStatus.COMPLETED and own is None and closes_at is not None and closes_at > now,
                    closes_at=closes_at,
                    mine=FeedbackGiven.model_validate(own) if own else None,
                ),
            )
        )
    return views
