"""Session and feedback rules (E5, PRODUCT.md §3 "Session", R8, R15, D-07, D-13).

A session is only a proposal until the other participant confirms it. A one-off mentorship gets one agreed
session: declined and withdrawn proposals don't use it up, but once one is confirmed it stays used, even if that
session is later cancelled or missed.

Every change locks the mentorship first (mentorships.service.lock_own), then the session. Two proposals or two
confirmations for one mentorship therefore happen one after the other, and the second sees the first.
"""

from sqlalchemy import exists, select
from sqlalchemy.orm import Session, selectinload

from app.common.clock import utcnow
from app.common.locks import get_for_update
from app.common.transitions import require_transition
from app.errors import ApiError, conflict, forbidden, not_found
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.discovery import links
from app.modules.discovery.schemas import RatingSummary
from app.modules.mentorships import service as mentorships
from app.modules.mentorships.constants import OPEN_STATUSES, MentorshipStatus
from app.modules.mentorships.models import Mentorship
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.profiles.constants import Mode
from app.modules.rules.service import get_rules
from app.modules.sessions.constants import SESSION_TRANSITIONS, SessionAuditAction, SessionStatus
from app.modules.sessions.models import Feedback, MentoringSession, SessionMiss
from app.modules.sessions.schemas import GiveFeedbackIn, MarkMissedIn, ProposeSessionIn, SessionOut, UpdateSessionIn
from app.modules.sessions.views import session_views


def _view(db: Session, session: MentoringSession, viewer: User) -> SessionOut:
    return session_views(db, [session], viewer.id)[0]


def _notify(db: Session, user_id: int, mentorship: Mentorship, kind: NotificationType, title: str, body: str) -> None:
    notifications.notify(db, user_id, kind, title, body, link=mentorships.mentorship_page(mentorship.id))


def _lock_own(db: Session, user: User, session_id: int) -> tuple[MentoringSession, Mentorship]:
    """The session and its mentorship, both locked. Another pair's session is 404, so its existence isn't revealed."""
    mentorship_id = db.scalar(select(MentoringSession.mentorship_id).where(MentoringSession.id == session_id))
    if mentorship_id is None:
        raise not_found("That session")
    try:
        mentorship = mentorships.lock_own(db, user, mentorship_id)
    except ApiError as exc:
        raise not_found("That session") from exc
    session = get_for_update(db, MentoringSession, session_id)
    assert session is not None
    return session, mentorship


def _move(
    db: Session,
    session: MentoringSession,
    mentorship: Mentorship,
    actor: User,
    target: SessionStatus,
    action: SessionAuditAction,
) -> None:
    """Changes a locked session's status, with its audit row. Counts as activity (R12). The caller commits."""
    previous = session.status
    session.status = target
    mentorships.touch(mentorship)
    audit.record(
        db,
        actor_id=actor.id,
        entity=AuditEntity.SESSION,
        entity_id=session.id,
        action=action,
        from_status=previous,
        to_status=target,
    )


def _require(session: MentoringSession, target: SessionStatus) -> None:
    require_transition(SESSION_TRANSITIONS, session.status, target, f"This session is already {session.status.lower()}.")


# ---- Reading -----------------------------------------------------------------------------


def list_for(db: Session, user: User, mentorship_id: int) -> list[SessionOut]:
    """Every session of the user's own mentorship, latest scheduled time first."""
    mentorship = mentorships.own(db, user, mentorship_id)
    query = (
        select(MentoringSession)
        .where(MentoringSession.mentorship_id == mentorship.id)
        .options(selectinload(MentoringSession.proposed_by))
        .order_by(MentoringSession.scheduled_at.desc(), MentoringSession.id.desc())
    )
    return session_views(db, list(db.scalars(query)), user.id)


# ---- Agreeing a time (D-13, R15) ------------------------------------------------------------


def _require_bookable(db: Session, mentorship: Mentorship) -> None:
    """Proposing and confirming need an ACTIVE mentorship, two ACTIVE accounts, and no block between the two."""
    if mentorship.status != MentorshipStatus.ACTIVE:
        raise conflict(
            "NOT_ACTIVE",
            f"Sessions can only be booked while the mentorship is active. It is {mentorship.status.lower()}.",
        )
    # Read from the database, not this session's copies; lock_own keeps them from changing until commit.
    statuses = db.scalars(select(User.account_status).where(User.id.in_((mentorship.student_id, mentorship.mentor_id))))
    if any(status != AccountStatus.ACTIVE for status in statuses):
        raise conflict("NOT_ACTIVE", "Both participants need active accounts to book a session.")
    if links.is_blocked_pair(db, mentorship.student_id, mentorship.mentor_id):
        raise conflict("BLOCKED", "You can't book sessions with this person.")


def _require_one_off_unused(db: Session, mentorship: Mentorship) -> None:
    """A one-off mentorship gets one agreed session, ever. `confirmed_at` outlives a cancelled or missed session."""
    if mentorship.mode != Mode.ONE_OFF:
        return
    agreed = exists().where(MentoringSession.mentorship_id == mentorship.id, MentoringSession.confirmed_at.is_not(None))
    if db.scalar(select(agreed)):
        raise conflict("ONE_OFF_USED", "This one-off mentorship already has its agreed session.")


def propose(db: Session, user: User, mentorship_id: int, body: ProposeSessionIn) -> SessionOut:
    """A new PROPOSED session, waiting for the other participant to confirm it."""
    mentorship = mentorships.lock_own(db, user, mentorship_id)
    now = utcnow()
    if body.scheduled_at <= now:
        message = "Pick a time in the future."
        raise ApiError(400, "VALIDATION", message, {"scheduled_at": message})
    _require_bookable(db, mentorship)
    _require_one_off_unused(db, mentorship)
    if mentorship.mode == Mode.ONE_OFF:
        waiting = exists().where(
            MentoringSession.mentorship_id == mentorship.id, MentoringSession.status == SessionStatus.PROPOSED
        )
        if db.scalar(select(waiting)):
            raise conflict("PROPOSAL_PENDING", "A proposal is already waiting for a reply.")

    session = MentoringSession(
        mentorship_id=mentorship.id,
        scheduled_at=body.scheduled_at,
        duration_min=body.duration_min,
        agenda=body.agenda,
        meet_link=body.meet_link,
        shared_notes="",
        status=SessionStatus.PROPOSED,
        proposed_by=user,
        created_at=now,
    )
    db.add(session)
    db.flush()
    mentorships.touch(mentorship)
    audit.record(
        db,
        actor_id=user.id,
        entity=AuditEntity.SESSION,
        entity_id=session.id,
        action=SessionAuditAction.PROPOSE,
        to_status=session.status,
    )
    _notify(
        db,
        mentorship.other_participant(user.id),
        mentorship,
        NotificationType.SESSION_PROPOSED,
        f"{user.name} proposed a session",
        "Confirm it so it counts as booked.",
    )
    db.commit()
    return _view(db, session, user)


def confirm(db: Session, user: User, session_id: int) -> SessionOut:
    """PROPOSED → SCHEDULED by the participant who didn't propose it, which makes it an agreed session (R15)."""
    session, mentorship = _lock_own(db, user, session_id)
    if session.proposed_by_id == user.id:
        raise forbidden("Only the other participant can confirm a session you proposed.")
    _require(session, SessionStatus.SCHEDULED)
    _require_bookable(db, mentorship)
    _require_one_off_unused(db, mentorship)
    now = utcnow()
    if session.scheduled_at <= now:
        raise conflict("TOO_LATE", "This proposed time has passed. Decline it and propose a new time.")

    session.confirmed_at = now
    _move(db, session, mentorship, user, SessionStatus.SCHEDULED, SessionAuditAction.CONFIRM)
    for participant_id in (mentorship.student_id, mentorship.mentor_id):
        _notify(
            db,
            participant_id,
            mentorship,
            NotificationType.SESSION_CONFIRMED,
            "Session booked",
            "Both of you agreed a time. The meeting link is on the mentorship page.",
        )
    db.commit()
    return _view(db, session, user)


def decline(db: Session, user: User, session_id: int) -> SessionOut:
    """PROPOSED → DECLINED by the participant who didn't propose it. Doesn't use up a one-off's allowance."""
    session, mentorship = _lock_own(db, user, session_id)
    if session.proposed_by_id == user.id:
        raise forbidden("You proposed this session. Withdraw it instead.")
    _require(session, SessionStatus.DECLINED)
    _move(db, session, mentorship, user, SessionStatus.DECLINED, SessionAuditAction.DECLINE)
    _notify(
        db,
        session.proposed_by_id,
        mentorship,
        NotificationType.SESSION_DECLINED,
        f"{user.name} declined your proposed session",
        "Propose a different time.",
    )
    db.commit()
    return _view(db, session, user)


def cancel(db: Session, user: User, session_id: int) -> SessionOut:
    """A proposal is withdrawn by its proposer; a booked session is cancelled by either participant before it starts."""
    session, mentorship = _lock_own(db, user, session_id)
    _require(session, SessionStatus.CANCELLED)
    booked = session.status == SessionStatus.SCHEDULED
    if booked and session.scheduled_at <= utcnow():
        raise conflict("TOO_LATE", "This session has started. Mark it completed or missed instead.")
    if not booked and session.proposed_by_id != user.id:
        raise forbidden("Only the person who proposed this session can withdraw it. Decline it instead.")
    _move(db, session, mentorship, user, SessionStatus.CANCELLED, SessionAuditAction.CANCEL)
    _notify(
        db,
        mentorship.other_participant(user.id),
        mentorship,
        NotificationType.SESSION_CANCELLED,
        f"{user.name} cancelled a session",
        "The booked session is off." if booked else "The proposal was withdrawn.",
    )
    db.commit()
    return _view(db, session, user)


# ---- After the call ------------------------------------------------------------------------


def _require_time_passed(session: MentoringSession, outcome: str) -> None:
    if session.scheduled_at > utcnow():
        raise conflict("TOO_EARLY", f"You can mark a session {outcome} once its time has passed.")


def _require_mentor(user: User, mentorship: Mentorship) -> None:
    """Only the mentor says whether a session happened, so a student can't mark their own attendance, or rate a
    session that didn't take place."""
    if user.id != mentorship.mentor_id:
        raise forbidden("Only the mentor can mark whether a session happened.")


def complete(db: Session, user: User, session_id: int) -> SessionOut:
    """SCHEDULED → COMPLETED, by the mentor. Opens feedback for both (D-07), and completes a one-off mentorship."""
    session, mentorship = _lock_own(db, user, session_id)
    _require_mentor(user, mentorship)
    _require(session, SessionStatus.COMPLETED)
    _require_time_passed(session, "complete")
    session.completed_at = utcnow()
    _move(db, session, mentorship, user, SessionStatus.COMPLETED, SessionAuditAction.COMPLETE)
    window = get_rules(db).feedback_window_days
    for participant_id in (mentorship.student_id, mentorship.mentor_id):
        _notify(
            db,
            participant_id,
            mentorship,
            NotificationType.FEEDBACK_OPEN,
            "How useful was the session?",
            f"Feedback is open for {window} day{'' if window == 1 else 's'}.",
        )
    mentorships.complete_one_off(db, mentorship)
    db.commit()
    return _view(db, session, user)


def mark_missed(db: Session, user: User, session_id: int, body: MarkMissedIn) -> SessionOut:
    """SCHEDULED → MISSED, by the mentor, saying who missed it. It stays an agreed session, so a one-off's allowance
    stays used."""
    session, mentorship = _lock_own(db, user, session_id)
    _require_mentor(user, mentorship)
    _require(session, SessionStatus.MISSED)
    _require_time_passed(session, "missed")
    _move(db, session, mentorship, user, SessionStatus.MISSED, SessionAuditAction.MISSED)
    db.add(SessionMiss(session_id=session.id, missed_by=body.missed_by))
    db.commit()
    return _view(db, session, user)


def update(db: Session, user: User, session_id: int, body: UpdateSessionIn) -> SessionOut:
    """Either participant edits the agenda, meeting link or shared notes. Fields left out are kept."""
    session, mentorship = _lock_own(db, user, session_id)
    if mentorship.status not in OPEN_STATUSES:
        raise conflict("THREAD_CLOSED", "This mentorship is closed, so sessions are read-only.")
    if body.agenda is not None:
        session.agenda = body.agenda
    if "meet_link" in body.model_fields_set:
        session.meet_link = body.meet_link
    if body.shared_notes is not None:
        session.shared_notes = body.shared_notes
    mentorships.touch(mentorship)
    db.commit()
    return _view(db, session, user)


# ---- Feedback (R8, D-07) ---------------------------------------------------------------------


def give_feedback(db: Session, user: User, session_id: int, body: GiveFeedbackIn) -> SessionOut:
    """One rating per participant for a COMPLETED session, within the window. It can't be changed afterwards."""
    session, _ = _lock_own(db, user, session_id)
    if session.status != SessionStatus.COMPLETED:
        raise conflict("INVALID_TRANSITION", "Feedback opens once the session is completed.")
    feedback = _view(db, session, user).feedback
    if feedback.mine is not None:
        raise conflict("FEEDBACK_EXISTS", "You've already given feedback for this session. It can't be edited.")
    if not feedback.open:
        window = get_rules(db).feedback_window_days
        raise conflict("FEEDBACK_CLOSED", f"Feedback closes {window} day{'' if window == 1 else 's'} after a session.")
    db.add(Feedback(session_id=session.id, given_by_id=user.id, rating=body.rating, comment=body.comment or ""))
    db.commit()
    return _view(db, session, user)


def feedback_summary(db: Session, mentor: User) -> RatingSummary:
    """The mentor's own rating: an average once there are enough ratings, never who gave what (D-07)."""
    return links.rating_summary(db, mentor.id, get_rules(db))
