"""Mentorship rules (E5, PRODUCT.md §3 "Mentorship"): the lifecycle, the message thread, and what each side sees.

Phase 5 adds the admin actions: suspend, reinstate and end.

Every change goes through `lock_own`, which holds both participants' user rows and locks the mentorship, so
changes to one mentorship, its thread and its sessions happen one at a time.
"""

from collections import defaultdict
from collections.abc import Sequence
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.orm.interfaces import ORMOption

from app.common.clock import utcnow
from app.common.locks import get_for_update, hold_rows
from app.common.transitions import require_transition
from app.errors import conflict, not_found
from app.modules.accounts.models import User
from app.modules.accounts.schemas import PersonSummary
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.discovery import links
from app.modules.mentorships.constants import (
    DEACTIVATION_END_REASON,
    LINKED_STATUSES,
    LIST_ORDER,
    ONE_OFF_COMPLETED_REASON,
    OPEN_STATUSES,
    PARTICIPANT_TRANSITIONS,
    MentorshipAuditAction,
    MentorshipStatus,
)
from app.modules.mentorships.models import Mentorship, Message
from app.modules.mentorships.schemas import AdminMentorshipOut, MentorshipOut, MessageOut
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import MESSAGE_PREVIEW_CHARS, NotificationType
from app.modules.profiles.constants import Mode
from app.modules.requests.models import MentoringRequest
from app.modules.rules.service import get_rules
from app.modules.sessions.constants import SessionStatus
from app.modules.sessions.models import MentoringSession
from app.modules.sessions.views import session_views
from app.modules.tags.schemas import TagOut


def mentorship_page(mentorship_id: int) -> str:
    return f"/mentorships/{mentorship_id}"


def _audit(
    db: Session,
    actor_id: int | None,
    mentorship: Mentorship,
    action: MentorshipAuditAction,
    previous: MentorshipStatus | None = None,
    reason: str | None = None,
) -> None:
    audit.record(
        db,
        actor_id=actor_id,
        entity=AuditEntity.MENTORSHIP,
        entity_id=mentorship.id,
        action=action,
        from_status=previous,
        to_status=mentorship.status,
        reason=reason,
    )


# ---- Views -------------------------------------------------------------------------------


def _loaded() -> tuple[ORMOption, ...]:
    """What a view reads from a mentorship. Built on use: app/jobs.py imports this file before every model is loaded."""
    return (
        selectinload(Mentorship.student),
        selectinload(Mentorship.mentor),
        selectinload(Mentorship.request).selectinload(MentoringRequest.decision),
    )


def _next_session(sessions: Sequence[MentoringSession], now: datetime) -> MentoringSession | None:
    """The next booked session, or else the earliest proposal."""
    booked = [s for s in sessions if s.status == SessionStatus.SCHEDULED and s.scheduled_at >= now]
    proposed = [s for s in sessions if s.status == SessionStatus.PROPOSED]
    return min(booked or proposed, key=lambda s: (s.scheduled_at, s.id), default=None)


def _views(db: Session, mentorships: Sequence[Mentorship], viewer: User) -> list[MentorshipOut]:
    now = utcnow()
    stale_before = now - timedelta(days=get_rules(db).stale_flag_days)
    by_mentorship: defaultdict[int, list[MentoringSession]] = defaultdict(list)
    query = (
        select(MentoringSession)
        .where(MentoringSession.mentorship_id.in_([m.id for m in mentorships]))
        .options(selectinload(MentoringSession.proposed_by))
    )
    for session in db.scalars(query):
        by_mentorship[session.mentorship_id].append(session)
    upcoming = [s for s in (_next_session(by_mentorship[m.id], now) for m in mentorships) if s is not None]
    next_sessions = {view.mentorship_id: view for view in session_views(db, upcoming, viewer.id)}
    blocked = links.blocked_by(db, viewer.id)

    views = []
    for mentorship in mentorships:
        sessions = by_mentorship[mentorship.id]
        agreed = sum(s.confirmed_at is not None for s in sessions)
        views.append(
            MentorshipOut(
                id=mentorship.id,
                request_id=mentorship.request_id,
                mode=mentorship.mode,
                status=mentorship.status,
                started_at=mentorship.started_at,
                ended_at=mentorship.ended_at,
                end_reason=mentorship.end_reason,
                student=PersonSummary.model_validate(mentorship.student),
                mentor=PersonSummary.model_validate(mentorship.mentor),
                decision=TagOut.model_validate(mentorship.request.decision),
                last_activity_at=mentorship.last_activity_at,
                agreed_session_count=agreed,
                pending_proposals=sum(s.status == SessionStatus.PROPOSED for s in sessions),
                next_session=next_sessions.get(mentorship.id),
                one_off_used=mentorship.mode == Mode.ONE_OFF and agreed > 0,
                blocked_by_me=mentorship.other_participant(viewer.id) in blocked,
                is_stale=mentorship.status in OPEN_STATUSES and mentorship.last_activity_at <= stale_before,
            )
        )
    return views


# ---- Reading -----------------------------------------------------------------------------


def list_for(db: Session, user: User, status: MentorshipStatus | None = None) -> list[MentorshipOut]:
    """The user's mentorships: active, paused, suspended, completed, ended, then latest activity first."""
    query = select(Mentorship).where(or_(Mentorship.student_id == user.id, Mentorship.mentor_id == user.id)).options(*_loaded())
    if status is not None:
        query = query.where(Mentorship.status == status)
    newest_first = sorted(db.scalars(query), key=lambda m: (m.last_activity_at, m.id), reverse=True)
    return _views(db, sorted(newest_first, key=lambda m: LIST_ORDER.index(m.status)), user)


def own(db: Session, user: User, mentorship_id: int) -> Mentorship:
    """The user's own mentorship. Another pair's is 404, so its existence isn't revealed."""
    mentorship = db.get(Mentorship, mentorship_id, options=_loaded())
    if mentorship is None or user.id not in (mentorship.student_id, mentorship.mentor_id):
        raise not_found("That mentorship")
    return mentorship


def read(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _views(db, [own(db, user, mentorship_id)], user)[0]


def read_as_admin(db: Session, mentorship_id: int) -> AdminMentorshipOut:
    """Its status and its number of agreed sessions, and nothing else (R9, D-12)."""
    mentorship = db.get(Mentorship, mentorship_id)
    if mentorship is None:
        raise not_found("That mentorship")
    agreed = db.scalar(
        select(func.count())
        .select_from(MentoringSession)
        .where(MentoringSession.mentorship_id == mentorship.id, MentoringSession.confirmed_at.is_not(None))
    )
    return AdminMentorshipOut(mentorship_status=mentorship.status, agreed_session_count=agreed or 0)


# ---- Changing ----------------------------------------------------------------------------


def lock_own(db: Session, user: User, mentorship_id: int) -> Mentorship:
    """The user's own mentorship, locked until commit, with both participants' user rows held (common/locks.py)."""
    mentorship = own(db, user, mentorship_id)
    hold_rows(db, User, (mentorship.student_id, mentorship.mentor_id))
    locked = get_for_update(db, Mentorship, mentorship_id)
    assert locked is not None
    return locked


def touch(mentorship: Mentorship) -> None:
    """Records activity, which also lets the inactivity nudge be sent again later (R12)."""
    mentorship.last_activity_at = utcnow()
    mentorship.nudged_at = None


_DONE = {
    MentorshipStatus.PAUSED: "paused",
    MentorshipStatus.ACTIVE: "resumed",
    MentorshipStatus.COMPLETED: "completed",
    MentorshipStatus.ENDED: "ended",
}


def _move(
    db: Session,
    mentorship: Mentorship,
    actor_id: int | None,
    target: MentorshipStatus,
    action: MentorshipAuditAction,
    reason: str | None = None,
) -> None:
    """Changes a locked mentorship's status, with its audit row. The caller commits."""
    require_transition(
        PARTICIPANT_TRANSITIONS,
        mentorship.status,
        target,
        f"This mentorship is {mentorship.status.lower()}, so it can't be {_DONE[target]}.",
    )
    previous = mentorship.status
    mentorship.status = target
    if target in (MentorshipStatus.COMPLETED, MentorshipStatus.ENDED):
        mentorship.ended_at = utcnow()
        mentorship.end_reason = reason
    _audit(db, actor_id, mentorship, action, previous, reason)


def _change(
    db: Session,
    user: User,
    mentorship_id: int,
    target: MentorshipStatus,
    action: MentorshipAuditAction,
    news: str,
    reason: str | None = None,
) -> MentorshipOut:
    """A participant changes their mentorship's status, and the other participant is told."""
    mentorship = lock_own(db, user, mentorship_id)
    _move(db, mentorship, user.id, target, action, reason)
    if action == MentorshipAuditAction.RESUME:
        touch(mentorship)
    notifications.notify(
        db,
        mentorship.other_participant(user.id),
        NotificationType.MENTORSHIP_CHANGED,
        f"{user.name} {news}",
        link=mentorship_page(mentorship.id),
    )
    db.commit()
    return _views(db, [mentorship], user)[0]


def pause(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _change(db, user, mentorship_id, MentorshipStatus.PAUSED, MentorshipAuditAction.PAUSE, "paused your mentorship")


def resume(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    """PAUSED → ACTIVE. A paused mentorship already uses the mentor's place, so capacity isn't checked (R3)."""
    return _change(db, user, mentorship_id, MentorshipStatus.ACTIVE, MentorshipAuditAction.RESUME, "resumed your mentorship")


def complete(db: Session, user: User, mentorship_id: int) -> MentorshipOut:
    return _change(
        db, user, mentorship_id, MentorshipStatus.COMPLETED, MentorshipAuditAction.COMPLETE, "marked your mentorship complete"
    )


def end(db: Session, user: User, mentorship_id: int, reason: str) -> MentorshipOut:
    return _change(db, user, mentorship_id, MentorshipStatus.ENDED, MentorshipAuditAction.END, "ended your mentorship", reason)


def complete_one_off(db: Session, mentorship: Mentorship) -> None:
    """The system completes a locked one-off mentorship once its call is completed (PRODUCT.md §3). The caller commits.

    A SUSPENDED one stays suspended for the admin who is reviewing it.
    """
    if mentorship.mode == Mode.ONE_OFF and mentorship.status in OPEN_STATUSES:
        _move(db, mentorship, None, MentorshipStatus.COMPLETED, MentorshipAuditAction.COMPLETE, ONE_OFF_COMPLETED_REASON)


# ---- The message thread (US-06, R7) --------------------------------------------------------


def _message_view(message: Message) -> MessageOut:
    return MessageOut(
        id=message.id,
        mentorship_id=message.mentorship_id,
        sender=PersonSummary.model_validate(message.sender),
        body=message.body,
        created_at=message.created_at,
    )


def list_messages(db: Session, user: User, mentorship_id: int) -> list[MessageOut]:
    """The whole thread, oldest first. It stays readable after the mentorship closes."""
    mentorship = own(db, user, mentorship_id)
    query = (
        select(Message)
        .where(Message.mentorship_id == mentorship.id)
        .options(selectinload(Message.sender))
        .order_by(Message.created_at, Message.id)
    )
    return [_message_view(message) for message in db.scalars(query)]


def _preview(body: str) -> str:
    return body if len(body) <= MESSAGE_PREVIEW_CHARS else f"{body[: MESSAGE_PREVIEW_CHARS - 1].rstrip()}…"


def post_message(db: Session, user: User, mentorship_id: int, body: str) -> MessageOut:
    mentorship = lock_own(db, user, mentorship_id)
    if mentorship.status not in OPEN_STATUSES:
        suspended = mentorship.status == MentorshipStatus.SUSPENDED
        raise conflict(
            "THREAD_CLOSED",
            "This mentorship is suspended while an admin reviews it."
            if suspended
            else "This mentorship is closed. The thread is read-only.",
        )
    other_id = mentorship.other_participant(user.id)
    if links.is_blocked_pair(db, user.id, other_id):
        raise conflict("BLOCKED", "You can't message this person.")

    message = Message(mentorship_id=mentorship.id, sender=user, body=body, created_at=utcnow())
    db.add(message)
    touch(mentorship)
    notifications.notify(
        db,
        other_id,
        NotificationType.NEW_MESSAGE,
        f"New message from {user.name}",
        _preview(body),
        link=mentorship_page(mentorship.id),
    )
    db.commit()
    return _message_view(message)


# ---- Starting one, and when a participant leaves (R10) ---------------------------------------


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
    _audit(db, actor_id, mentorship, MentorshipAuditAction.CREATE)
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
        _audit(db, None, mentorship, MentorshipAuditAction.END, previous, DEACTIVATION_END_REASON)
        notifications.notify(
            db,
            mentorship.other_participant(user_id),
            NotificationType.MENTORSHIP_CHANGED,
            "A mentorship ended because the other participant left",
            link=mentorship_page(mentorship.id),
        )
