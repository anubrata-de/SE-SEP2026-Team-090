"""Marking an account verified: by an admin (D-11), or automatically for a new student (D-17).

Its own module, so profiles/service.py can verify a student without importing accounts/service.py,
which imports profiles.
"""

from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.modules.accounts.constants import Role, UserAuditAction, VerificationStatus
from app.modules.accounts.models import User
from app.modules.audit import service as audit
from app.modules.audit.constants import AuditEntity
from app.modules.notifications import service as notifications
from app.modules.notifications.constants import NotificationType


def mark_verified(db: Session, user: User, *, actor_id: int | None, reason: str | None = None) -> None:
    """PENDING → VERIFIED, audited and notified, in the caller's transaction. `actor_id` None is the
    system. The caller has locked the user and checked they're PENDING."""
    previous = user.verification_status
    user.verification_status = VerificationStatus.VERIFIED
    user.verified_at = utcnow()
    user.verified_by_id = actor_id
    audit.record(
        db,
        actor_id=actor_id,
        entity=AuditEntity.USER,
        entity_id=user.id,
        action=UserAuditAction.VERIFY,
        from_status=previous,
        to_status=user.verification_status,
        reason=reason,
    )

    is_student = user.role == Role.STUDENT
    notifications.notify(
        db,
        user.id,
        NotificationType.ACCOUNT_VERIFIED,
        "Your account is verified",
        "You can now send mentoring requests." if is_student else "Students can now find you and send requests.",
        link="/mentors" if is_student else "/mentor",
    )
