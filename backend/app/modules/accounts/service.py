"""Account rules: sign-up, verification (D-11), and suspension and deactivation (R10).

Each function commits its own transaction. A row lock it takes is held until the change, its
audit row (R11) and its notifications are saved together, or none of them are.
"""

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.common.clock import utcnow
from app.common.locks import get_for_update, hold_rows
from app.common.pagination import Page, paginate
from app.common.transitions import require_transition
from app.errors import conflict, forbidden, not_found
from app.modules.accounts.constants import (
    ACCOUNT_TRANSITIONS,
    ADMIN_ALLOWLIST_REASON,
    USERS_PAGE_SIZE,
    VERIFICATION_TRANSITIONS,
    AccountStatus,
    Role,
    UserAuditAction,
    VerificationStatus,
)
from app.modules.accounts.models import SignIn, User
from app.modules.accounts.schemas import (
    AdminUserRow,
    MentorApplicationIn,
    MeOut,
    PersonSummary,
    StudentSignupIn,
    VerificationQueueItem,
)
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.mentorships import service as mentorships
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType
from app.modules.profiles.constants import MODES_OFFERED_LABEL
from app.modules.profiles.models import MentorProfile, StudentProfile
from app.modules.profiles.service import filled_in, starting_career
from app.modules.requests import service as requests
from app.modules.rules.service import get_rules
from app.modules.safety.constants import ReportStatus
from app.modules.safety.models import Report
from app.modules.auth.google import GoogleIdentity
from app.modules.auth.signup_tokens import SignupClaims


def _audit_user(
    db: Session,
    actor_id: int | None,
    user: User,
    action: UserAuditAction,
    from_status: str | None = None,
    to_status: str | None = None,
    reason: str | None = None,
) -> None:
    audit.record(
        db,
        actor_id=actor_id,
        entity=AuditEntity.USER,
        entity_id=user.id,
        action=action,
        from_status=from_status,
        to_status=to_status,
        reason=reason,
    )


# ---- Sign-up and sign-in ---------------------------------------------------------------


def _note_sign_in(db: Session, user: User) -> None:
    """Saves the sign-in for the activity chart (D-16), at the user's last_login_at."""
    db.add(SignIn(user_id=user.id, signed_in_at=user.last_login_at))


def _save_new_account(db: Session, user: User, reason: str | None = None) -> User:
    """Inserts the account with its REGISTER audit row and its first sign-in, or 409 EMAIL_TAKEN if it already exists."""
    db.add(user)
    try:
        db.flush()  # Assigns the id the audit row needs. A second sign-up for the same Google account fails here.
    except IntegrityError as exc:
        db.rollback()
        raise conflict("EMAIL_TAKEN", "An account already exists for this Google account. Log in instead.") from exc
    _audit_user(db, user.id, user, UserAuditAction.REGISTER, to_status=user.verification_status, reason=reason)
    _note_sign_in(db, user)  # Signing up signs them in.
    db.commit()
    return user


def _new_user(claims: SignupClaims, name: str | None) -> User:
    return User(
        email=claims.email,
        google_sub=claims.sub,
        name=name or claims.name,
        avatar_url=claims.picture,
        role=claims.role,
        account_status=AccountStatus.ACTIVE,
        verification_status=VerificationStatus.PENDING,
        last_login_at=utcnow(),
    )


def register_student(db: Session, claims: SignupClaims, body: StudentSignupIn) -> User:
    """A new student, waiting for admin verification (D-11)."""
    user = _new_user(claims, body.name)
    user.student_profile = StudentProfile(level=body.level, expected_graduation=body.expected_graduation)
    return _save_new_account(db, user)


def register_mentor(db: Session, claims: SignupClaims, body: MentorApplicationIn) -> User:
    """A new mentor at the default capacity setting, waiting for admin verification (D-04, D-10, D-11).

    Their career path starts with one current step: their role and organisation, since they graduated.
    """
    user = _new_user(claims, body.name)
    user.mentor_profile = MentorProfile(
        graduation_year=body.graduation_year,
        current_role=body.current_role,
        organisation=body.organisation,
        experience=body.experience,
        modes_offered=body.modes_offered,
        capacity=get_rules(db).default_capacity,
        career_steps=starting_career(body.current_role, body.organisation, body.graduation_year),
    )
    return _save_new_account(db, user)


def create_admin(db: Session, identity: GoogleIdentity) -> User:
    """An allowlisted admin's first sign-in creates their account, already verified."""
    now = utcnow()
    user = User(
        email=identity.email,
        google_sub=identity.sub,
        name=identity.name,
        avatar_url=identity.picture,
        role=Role.ADMIN,
        account_status=AccountStatus.ACTIVE,
        verification_status=VerificationStatus.VERIFIED,
        verified_at=now,
        last_login_at=now,
    )
    return _save_new_account(db, user, reason=ADMIN_ALLOWLIST_REASON)


def record_sign_in(db: Session, user: User, identity: GoogleIdentity) -> None:
    user.avatar_url = identity.picture  # Refreshed on every sign-in, since Google profile photos change.
    user.last_login_at = utcnow()
    _note_sign_in(db, user)
    db.commit()


def rename(db: Session, user: User, name: str) -> User:
    # A profile edit never changes verification status; it only makes resubmitting possible (D-11).
    if name != user.name:
        user.name = name
        user.profile_edited_at = utcnow()
        db.commit()
    return user


# ---- Verification (D-11) -------------------------------------------------------------------


def _details(user: User) -> list[str]:
    if user.student_profile is not None:
        student = user.student_profile
        return [f"{student.level.value.title()} level", f"Graduating {student.expected_graduation}"]
    if user.mentor_profile is not None:
        mentor = user.mentor_profile
        return [
            f"Says: BS graduate {mentor.graduation_year}",
            f"{mentor.current_role}, {mentor.organisation}",
            f"Offers {MODES_OFFERED_LABEL[mentor.modes_offered]}",
        ]
    return []


def me_out(db: Session, user: User) -> MeOut:
    """The logged-in user, with whether their profile is filled in enough for the verification queue."""
    complete = user.role == Role.ADMIN or user.id in filled_in(db, [user.id])
    return MeOut.model_validate(user).model_copy(update={"profile_complete": complete})


def verification_queue(db: Session, role: Role | None = None) -> list[VerificationQueueItem]:
    """PENDING students and mentors whose profile is filled in, oldest first.

    A new account waits outside the queue until its profile has a pathway and a domain, so admins
    never review an empty profile.
    """
    query = (
        select(User)
        .where(User.verification_status == VerificationStatus.PENDING, User.role != Role.ADMIN)
        .options(selectinload(User.student_profile), selectinload(User.mentor_profile))
        .order_by(User.submitted_at, User.id)
    )
    if role is not None:
        query = query.where(User.role == role)
    pending = list(db.scalars(query))
    ready = filled_in(db, (user.id for user in pending))
    return [
        VerificationQueueItem(
            user=PersonSummary.model_validate(user),
            submitted_at=user.submitted_at,
            resubmitted=user.resubmitted,
            details=_details(user),
        )
        for user in pending
        if user.id in ready
    ]


def _lock_for_review(db: Session, user_id: int, target: VerificationStatus) -> User:
    user = get_for_update(db, User, user_id)
    if user is None or user.role == Role.ADMIN:
        raise not_found("That user")
    message = f"{user.name} is not waiting for verification."
    require_transition(VERIFICATION_TRANSITIONS, user.verification_status, target, message)
    return user


def verify(db: Session, admin: User, user_id: int) -> None:
    """PENDING → VERIFIED. Notifies the user."""
    user = _lock_for_review(db, user_id, VerificationStatus.VERIFIED)
    previous = user.verification_status
    user.verification_status = VerificationStatus.VERIFIED
    user.verified_at = utcnow()
    user.verified_by_id = admin.id
    _audit_user(db, admin.id, user, UserAuditAction.VERIFY, previous, user.verification_status)

    is_student = user.role == Role.STUDENT
    notifications.notify(
        db,
        user.id,
        NotificationType.ACCOUNT_VERIFIED,
        "Your account is verified",
        "You can now send mentoring requests." if is_student else "Students can now find you and send requests.",
        link="/mentors" if is_student else "/mentor",
    )
    db.commit()


def reject(db: Session, admin: User, user_id: int, reason: str) -> None:
    """PENDING → REJECTED, with a reason the user sees. Notifies the user."""
    user = _lock_for_review(db, user_id, VerificationStatus.REJECTED)
    previous = user.verification_status
    user.verification_status = VerificationStatus.REJECTED
    user.rejection_reason = reason
    user.rejected_at = utcnow()
    _audit_user(db, admin.id, user, UserAuditAction.REJECT, previous, user.verification_status, reason)

    notifications.notify(
        db,
        user.id,
        NotificationType.ACCOUNT_REJECTED,
        "Your account wasn't verified",
        f"Reason: {reason.rstrip('.')}. Edit your profile and resubmit.",
        link="/pending",
    )
    db.commit()


def resubmit(db: Session, user: User) -> User:
    """REJECTED → PENDING after a profile edit saved since the rejection (D-11, PRODUCT.md §3).

    Clears the reason and returns the account to the admin queue. The row lock makes the check
    and the change one step, so a double submit or an admin acting at the same moment can't slip
    between them.
    """
    locked = get_for_update(db, User, user.id)  # Decide from the stored state, not this request's copy.
    if locked is None:
        raise not_found("That user")
    require_transition(
        VERIFICATION_TRANSITIONS,
        locked.verification_status,
        VerificationStatus.PENDING,
        "Only a rejected account can be resubmitted for verification.",
    )
    if not locked.can_resubmit:
        raise conflict("NO_EDIT_SINCE_REJECTION", "Edit and save your profile to fix the reason given, then resubmit.")

    previous = locked.verification_status
    locked.verification_status = VerificationStatus.PENDING
    locked.rejection_reason = None
    locked.submitted_at = utcnow()
    locked.resubmitted = True
    _audit_user(db, locked.id, locked, UserAuditAction.RESUBMIT, previous, locked.verification_status)
    db.commit()
    return locked


# ---- Suspension and deactivation (R10) --------------------------------------------------------


def lock_leaving(db: Session, user_id: int) -> User:
    """The user, locked until commit, before suspending or deactivating them.

    Their requests and mentorships change too, and the other people are told, which holds those people's rows.
    Students are locked before mentors (common/locks.py), so a mentor's students are held first.
    """
    user = db.get(User, user_id)
    if user is None:
        raise not_found("That user")
    if user.role == Role.MENTOR:
        hold_rows(db, User, requests.waiting_students(db, user.id) | mentorships.linked_students(db, user.id))
    locked = get_for_update(db, User, user_id)
    assert locked is not None
    return locked


def suspend_locked(db: Session, admin: User, user: User) -> None:
    """ACTIVE → SUSPENDED for a user from `lock_leaving`. They're logged out at once. The caller commits.

    R10: their pending requests, sent and received, are cancelled, and their ACTIVE and PAUSED mentorships are
    suspended. The other people involved are told.
    """
    previous = user.account_status
    require_transition(ACCOUNT_TRANSITIONS, previous, AccountStatus.SUSPENDED, f"{user.name} is {previous.lower()}.")
    user.account_status = AccountStatus.SUSPENDED
    _audit_user(db, admin.id, user, UserAuditAction.SUSPEND, previous, user.account_status)
    requests.cancel_pending_of(db, user.id)
    mentorships.suspend_all_for(db, admin.id, user.id)


def suspend(db: Session, admin: User, user_id: int) -> None:
    user = lock_leaving(db, user_id)
    if user.role == Role.ADMIN:
        raise forbidden("Admins can't be suspended here.")
    suspend_locked(db, admin, user)
    db.commit()


def reinstate(db: Session, admin: User, user_id: int) -> None:
    """SUSPENDED → ACTIVE. Their mentorships stay suspended until an admin reinstates each one."""
    user = get_for_update(db, User, user_id)
    if user is None:
        raise not_found("That user")
    previous = user.account_status
    require_transition(ACCOUNT_TRANSITIONS, previous, AccountStatus.ACTIVE, f"{user.name} isn't suspended.")
    user.account_status = AccountStatus.ACTIVE
    _audit_user(db, admin.id, user, UserAuditAction.REINSTATE, previous, user.account_status)
    db.commit()


def deactivate(db: Session, user: User) -> None:
    """ACTIVE → DEACTIVATED, by the user. They can't sign in again.

    R10: their pending requests, sent and received, are cancelled, and their ACTIVE, PAUSED and
    SUSPENDED mentorships end. The other people involved are told.
    """
    locked = lock_leaving(db, user.id)
    require_transition(
        ACCOUNT_TRANSITIONS,
        locked.account_status,
        AccountStatus.DEACTIVATED,
        "Only an active account can be deactivated.",
    )
    previous = locked.account_status
    locked.account_status = AccountStatus.DEACTIVATED
    _audit_user(db, locked.id, locked, UserAuditAction.DEACTIVATE, previous, locked.account_status)
    requests.cancel_pending_of(db, locked.id)
    mentorships.end_all_for(db, locked.id)
    db.commit()


# ---- The admin's user list ------------------------------------------------------------------


def list_users(
    db: Session,
    q: str | None = None,
    role: Role | None = None,
    account_status: AccountStatus | None = None,
    page: int = 1,
    page_size: int = USERS_PAGE_SIZE,
) -> Page[AdminUserRow]:
    """Every account, admins included, by name. `q` is part of a name, in any case."""
    query = select(User.id, User.name)
    if q:
        query = query.where(User.name.icontains(q, autoescape=True))
    if role is not None:
        query = query.where(User.role == role)
    if account_status is not None:
        query = query.where(User.account_status == account_status)
    by_name = sorted(db.execute(query), key=lambda row: (row.name.lower(), row.id))
    found = paginate([row.id for row in by_name], page, page_size)

    people = select(User).where(User.id.in_(found.items))
    people = people.options(selectinload(User.student_profile), selectinload(User.mentor_profile))
    users = {user.id: user for user in db.scalars(people)}
    open_reports = {
        user_id: count
        for user_id, count in db.execute(
            select(Report.reported_user_id, func.count())
            .where(Report.reported_user_id.in_(found.items), Report.status == ReportStatus.OPEN)
            .group_by(Report.reported_user_id)
        )
    }
    rows = [_admin_row(users[user_id], open_reports.get(user_id, 0)) for user_id in found.items]
    return Page[AdminUserRow](items=rows, total=found.total, page=found.page, page_size=found.page_size)


def _admin_row(user: User, open_reports: int) -> AdminUserRow:
    profile = user.mentor_profile or user.student_profile
    return AdminUserRow(
        id=user.id,
        name=user.name,
        role=user.role,
        account_status=user.account_status,
        verification_status=user.verification_status,
        hidden=profile is not None and profile.is_hidden,
        created_at=user.created_at,
        open_reports=open_reports,
    )
