"""Mentoring request rules (E4, R1 to R6, D-02, D-03).

Locks, so that two requests can't both pass a limit (REQUIREMENTS-ANALYSIS.md §2):
- sending locks the student's user row, so the pending limit (R1) and the pair checks (R2, D-03)
  see every earlier request by that student, and holds the mentor's, so they can't be suspended or
  deactivated halfway through (R5, R10);
- accepting locks the student's user row, then the mentor's profile, then the request, so the
  capacity (R3), ongoing-limit (R4) and existing-mentorship (R2) checks can't race;
- declining locks the student's user row, then the request, like sending (D-03);
- withdrawing holds the student's user row, then locks the request.
Locks are always taken student first, then mentor, then request.
"""

from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.common.clock import utcnow
from app.common.locks import get_for_update, hold_rows
from app.common.transitions import require_transition
from app.errors import ApiError, conflict, forbidden, not_found
from app.modules.accounts.constants import Role, VerificationStatus
from app.modules.accounts.models import User
from app.modules.accounts.schemas import PersonSummary
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.discovery import links
from app.modules.discovery import service as discovery
from app.modules.mentorships import service as mentorships
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.profiles import service as profiles
from app.modules.profiles.constants import MODES_OFFERED_LABEL, Mode, ModesOffered
from app.modules.profiles.models import MentorProfile
from app.modules.requests.constants import (
    CANCEL_REASON,
    COOLDOWN_STATUSES,
    MENTOR_REQUESTS_PAGE,
    PENDING_PAIR_INDEX,
    REQUEST_TRANSITIONS,
    STUDENT_REQUESTS_PAGE,
    RequestAuditAction,
    RequestStatus,
)
from app.modules.requests.models import MentoringRequest
from app.modules.requests.schemas import CreateRequestIn, DeclineRequestIn, MentoringRequestOut, StudentBrief
from app.modules.rules.service import Rules, get_rules
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag
from app.modules.tags.schemas import TagOut

# The HTTP status for each refusal check_eligibility can give; anything else is a 409 conflict.
_ELIGIBILITY_STATUS = {"NOT_VERIFIED": 403, "ACCOUNT_SUSPENDED": 403, "NOT_FOUND": 404}

_MODE_IN_A_PHRASE = {Mode.ONE_OFF: "One-off call", Mode.ONGOING: "Ongoing mentorship"}


def _invalid(field: str, message: str) -> ApiError:
    return ApiError(400, "VALIDATION", message, {field: message})


def _first_name(user: User) -> str:
    return user.name.split(" ")[0]


def _audit(db: Session, actor_id: int | None, request: MentoringRequest, action: RequestAuditAction, **change: object) -> None:
    audit.record(db, actor_id=actor_id, entity=AuditEntity.MENTORING_REQUEST, entity_id=request.id, action=action, **change)  # type: ignore[arg-type]


# ---- Views -------------------------------------------------------------------------------

_LOADED = (
    selectinload(MentoringRequest.student).selectinload(User.student_profile),
    selectinload(MentoringRequest.mentor),
    selectinload(MentoringRequest.referred_mentor),
    selectinload(MentoringRequest.decision),
    selectinload(MentoringRequest.mentorship),
)


def _view(request: MentoringRequest, rules: Rules) -> MentoringRequestOut:
    student, profile = request.student, request.student.student_profile
    cooldown_ends = (
        request.decided_at + timedelta(days=rules.rerequest_cooldown_days)
        if request.status in COOLDOWN_STATUSES and request.decided_at is not None
        else None
    )
    return MentoringRequestOut(
        id=request.id,
        student=StudentBrief(
            id=student.id,
            name=student.name,
            role=student.role,
            avatar_url=student.avatar_url,
            level=profile.level,
            expected_graduation=profile.expected_graduation,
        ),
        mentor=PersonSummary.model_validate(request.mentor),
        decision=TagOut.model_validate(request.decision),
        already_tried=request.already_tried,
        question=request.question,
        mode=request.mode,
        status=request.status,
        decline_reason=request.decline_reason,
        decline_note=request.decline_note,
        referred_mentor=PersonSummary.model_validate(request.referred_mentor) if request.referred_mentor else None,
        created_at=request.created_at,
        expires_at=request.expires_at,
        decided_at=request.decided_at,
        mentorship_id=request.mentorship.id if request.mentorship else None,
        can_request_again_at=cooldown_ends,
    )


def _views(db: Session, requests: Sequence[MentoringRequest]) -> list[MentoringRequestOut]:
    rules = get_rules(db)
    return [_view(request, rules) for request in requests]


def _reload(db: Session, request_id: int) -> MentoringRequestOut:
    request = db.scalars(select(MentoringRequest).where(MentoringRequest.id == request_id).options(*_LOADED)).one()
    return _views(db, [request])[0]


# ---- Reading -----------------------------------------------------------------------------


def list_for(db: Session, user: User, status: RequestStatus | None = None) -> list[MentoringRequestOut]:
    """Requests a student sent, or a mentor received, newest first."""
    mine = MentoringRequest.student_id if user.role == Role.STUDENT else MentoringRequest.mentor_id
    query = select(MentoringRequest).where(mine == user.id).options(*_LOADED)
    if status is not None:
        query = query.where(MentoringRequest.status == status)
    query = query.order_by(MentoringRequest.created_at.desc(), MentoringRequest.id.desc())
    return _views(db, list(db.scalars(query)))


def read(db: Session, viewer: User, request_id: int) -> MentoringRequestOut:
    """Its student, its mentor or an admin. Anyone else gets 404, so the request's existence isn't revealed."""
    request = db.get(MentoringRequest, request_id)
    if request is None or (viewer.role != Role.ADMIN and viewer.id not in (request.student_id, request.mentor_id)):
        raise not_found("That request")
    return _reload(db, request.id)


# ---- Sending (R1, R2, R5, R6) -------------------------------------------------------------


def create(db: Session, student: User, body: CreateRequestIn) -> MentoringRequestOut:
    rules = get_rules(db)
    if student.verification_status != VerificationStatus.VERIFIED:
        raise ApiError(403, "NOT_VERIFIED", "Your account is waiting for admin verification.")

    decision = db.get(Tag, body.decision_tag_id)
    if decision is None or decision.type != TagType.PATHWAY or not decision.active:
        raise _invalid("decision_tag_id", "Choose the decision you are facing.")
    if len(body.question) < rules.question_min_chars:
        raise _invalid("question", f"Your question needs at least {rules.question_min_chars} characters.")
    if len(body.question) > rules.question_max_chars:
        raise _invalid("question", f"Your question can be at most {rules.question_max_chars} characters.")

    found = db.execute(
        select(User, MentorProfile).join(MentorProfile, MentorProfile.user_id == User.id).where(User.id == body.mentor_id)
    ).first()
    if found is None or not discovery.is_discoverable(*found):
        raise not_found("That mentor")
    mentor, profile = found
    if profile.modes_offered not in (ModesOffered.BOTH, ModesOffered(body.mode.value)):
        raise _invalid("mode", f"{_first_name(mentor)} only offers {MODES_OFFERED_LABEL[profile.modes_offered]}.")

    locked = get_for_update(db, User, student.id)  # R1: this student's requests go one at a time.
    assert locked is not None
    hold_rows(db, User, [mentor.id])  # R5: they may have been suspended since they were read above.
    db.refresh(mentor)
    student_links = links.student_links(db, locked.id)
    check = discovery.check_eligibility(locked, mentor, profile, profiles.places_used(db, mentor.id), student_links, rules)
    if not check.allowed:
        assert check.code is not None and check.message is not None
        raise ApiError(_ELIGIBILITY_STATUS.get(check.code, 409), check.code, check.message)
    if body.mode == Mode.ONGOING and student_links.ongoing_count >= rules.ongoing_mentorship_limit:
        raise conflict(
            "ONGOING_LIMIT",
            f"You already have {rules.ongoing_mentorship_limit} ongoing mentorships, the most allowed. "
            "Ask for a one-off call instead.",
        )

    now = utcnow()
    request = MentoringRequest(
        student_id=locked.id,
        mentor_id=mentor.id,
        decision_tag_id=decision.id,
        already_tried=body.already_tried,
        question=body.question,
        mode=body.mode,
        status=RequestStatus.PENDING,
        created_at=now,
        expires_at=now + timedelta(days=rules.request_expiry_days),
        reminders_sent=0,
    )
    db.add(request)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        if PENDING_PAIR_INDEX in str(exc.orig):
            raise conflict("DUPLICATE_PENDING", f"You already have a pending request with {_first_name(mentor)}.") from exc
        raise
    _audit(db, locked.id, request, RequestAuditAction.CREATE, to_status=request.status)
    notifications.notify(
        db,
        mentor.id,
        NotificationType.REQUEST_RECEIVED,
        f"New request from {locked.name}",
        f"{decision.name} · {_MODE_IN_A_PHRASE[body.mode]}",
        link=MENTOR_REQUESTS_PAGE,
    )
    db.commit()
    return _reload(db, request.id)


# ---- The mentor's answer ------------------------------------------------------------------


def _request_for(db: Session, user: User, request_id: int, owner: str) -> MentoringRequest:
    request = db.get(MentoringRequest, request_id)
    if request is None:
        raise not_found("That request")
    if getattr(request, owner) != user.id:
        raise forbidden("This request was sent to another mentor." if owner == "mentor_id" else "This isn't your request.")
    return request


def pending_for(db: Session, mentor: User, request_id: int) -> MentoringRequest:
    """A request this mentor can still answer, to read only."""
    request = _request_for(db, mentor, request_id, "mentor_id")
    if request.status != RequestStatus.PENDING:
        raise conflict("INVALID_TRANSITION", f"This request is already {request.status.lower()}.")
    return request


def _lock_pending(db: Session, request_id: int, target: RequestStatus) -> MentoringRequest:
    request = get_for_update(db, MentoringRequest, request_id)
    assert request is not None
    require_transition(REQUEST_TRANSITIONS, request.status, target, f"This request is already {request.status.lower()}.")
    if request.expires_at <= utcnow():  # Past its expiry; the sweep will mark it EXPIRED.
        raise conflict("INVALID_TRANSITION", "This request has expired.")
    return request


def accept(db: Session, mentor: User, request_id: int) -> MentoringRequestOut:
    """PENDING → ACCEPTED, which starts an ACTIVE mentorship of the request's mode."""
    request = _request_for(db, mentor, request_id, "mentor_id")
    get_for_update(db, User, request.student_id)
    profile = get_for_update(db, MentorProfile, mentor.id)
    request = _lock_pending(db, request_id, RequestStatus.ACCEPTED)
    assert profile is not None
    if mentor.verification_status != VerificationStatus.VERIFIED:
        raise ApiError(403, "NOT_VERIFIED", "Your account is waiting for admin verification.")

    rules = get_rules(db)
    if profiles.places_used(db, mentor.id) >= profile.capacity:
        raise conflict(
            "MENTOR_FULL",
            f"You're at capacity ({profile.capacity} of {profile.capacity}). "
            "Raise your capacity or finish a mentorship first.",
        )
    student_links = links.student_links(db, request.student_id)
    student_name = _first_name(request.student)
    if mentor.id in student_links.mentorships:
        raise conflict("ALREADY_MENTORED", f"You already have a mentorship with {student_name}.")
    if request.mode == Mode.ONGOING and student_links.ongoing_count >= rules.ongoing_mentorship_limit:
        raise conflict("ONGOING_LIMIT", f"{student_name} already has the most ongoing mentorships allowed.")

    now = utcnow()
    request.status = RequestStatus.ACCEPTED
    request.decided_at = now
    _audit(db, mentor.id, request, RequestAuditAction.ACCEPT, from_status=RequestStatus.PENDING, to_status=request.status)
    mentorship = mentorships.start(db, request, mentor.id, now)
    notifications.notify(
        db,
        request.student_id,
        NotificationType.REQUEST_ACCEPTED,
        f"{mentor.name} accepted your request",
        "Your mentorship has started. Say hello in the thread.",
        link=mentorships.mentorship_page(mentorship.id),
    )
    db.commit()
    return _reload(db, request.id)


def decline(db: Session, mentor: User, request_id: int, body: DeclineRequestIn) -> MentoringRequestOut:
    """PENDING → DECLINED, with a reason, an optional note and an optional referral (US-05). Starts the cooldown (D-03)."""
    request = _request_for(db, mentor, request_id, "mentor_id")
    referred: User | None = None
    if body.referred_mentor_id is not None:
        found = db.execute(
            select(User, MentorProfile)
            .join(MentorProfile, MentorProfile.user_id == User.id)
            .where(User.id == body.referred_mentor_id)
        ).first()
        if found is None or found[0].id == mentor.id or not discovery.is_discoverable(*found):
            raise _invalid("referred_mentor_id", "Pick another verified mentor to suggest.")
        referred = found[0]

    get_for_update(db, User, request.student_id)
    request = _lock_pending(db, request_id, RequestStatus.DECLINED)
    request.status = RequestStatus.DECLINED
    request.decided_at = utcnow()
    request.decline_reason = body.reason
    request.decline_note = body.note
    request.referred_mentor_id = referred.id if referred else None
    _audit(
        db,
        mentor.id,
        request,
        RequestAuditAction.DECLINE,
        from_status=RequestStatus.PENDING,
        to_status=request.status,
        reason=body.reason,
    )
    suggestion = f" {_first_name(mentor)} suggested {referred.name}." if referred else ""
    notifications.notify(
        db,
        request.student_id,
        NotificationType.REQUEST_DECLINED,
        f"{mentor.name} declined your request",
        f"See the reason in My requests.{suggestion}",
        link=STUDENT_REQUESTS_PAGE,
    )
    db.commit()
    return _reload(db, request.id)


def withdraw(db: Session, student: User, request_id: int) -> MentoringRequestOut:
    """PENDING → WITHDRAWN, by the student. No cooldown."""
    _request_for(db, student, request_id, "student_id")
    hold_rows(db, User, [student.id])
    request = _lock_pending(db, request_id, RequestStatus.WITHDRAWN)
    request.status = RequestStatus.WITHDRAWN
    request.decided_at = utcnow()
    _audit(db, student.id, request, RequestAuditAction.WITHDRAW, from_status=RequestStatus.PENDING, to_status=request.status)
    db.commit()
    return _reload(db, request.id)


# ---- When a participant leaves (R10) ------------------------------------------------------


def waiting_students(db: Session, mentor_id: int) -> set[int]:
    """The students with a PENDING request to this mentor."""
    query = select(MentoringRequest.student_id).where(
        MentoringRequest.mentor_id == mentor_id, MentoringRequest.status == RequestStatus.PENDING
    )
    return set(db.scalars(query))


def cancel_pending_of(db: Session, user_id: int) -> None:
    """Cancels every PENDING request the user sent or received. The caller commits.

    When the mentor is the one leaving, the student is told; the request's mentor needn't be.
    """
    now = utcnow()
    query = (
        select(MentoringRequest)
        .where(
            MentoringRequest.status == RequestStatus.PENDING,
            or_(MentoringRequest.student_id == user_id, MentoringRequest.mentor_id == user_id),
        )
        .order_by(MentoringRequest.id)
        .with_for_update()
    )
    for request in db.scalars(query):
        request.status = RequestStatus.CANCELLED
        request.decided_at = now
        _audit(
            db,
            None,
            request,
            RequestAuditAction.CANCEL,
            from_status=RequestStatus.PENDING,
            to_status=request.status,
            reason=CANCEL_REASON,
        )
        if request.mentor_id == user_id:
            notifications.notify(
                db,
                request.student_id,
                NotificationType.REQUEST_DECLINED,
                "A request was cancelled",
                "The mentor's account is no longer active.",
                link=STUDENT_REQUESTS_PAGE,
            )
