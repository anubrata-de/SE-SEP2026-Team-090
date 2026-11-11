"""Admin verification of students and mentors (D-11)."""

from typing import Literal

from fastapi import APIRouter, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db import utcnow
from app.deps import AdminUser, DbDep
from app.errors import conflict, not_found
from app.models import ModesOffered, Role, User, VerificationStatus
from app.schemas import PersonSummary, RejectIn, VerificationQueueItem

router = APIRouter(prefix="/admin", tags=["admin"])

_MODE_LABEL = {
    ModesOffered.ONE_OFF: "one-off calls",
    ModesOffered.ONGOING: "ongoing mentoring",
    ModesOffered.BOTH: "one-off calls and ongoing mentoring",
}


def _details(user: User) -> list[str]:
    if user.student_profile is not None:
        student = user.student_profile
        return [f"{student.level.value.title()} level", f"Graduating {student.expected_graduation}"]
    if user.mentor_profile is not None:
        mentor = user.mentor_profile
        return [
            f"Says: BS graduate {mentor.graduation_year}",
            f"{mentor.current_role}, {mentor.organisation}",
            f"Offers {_MODE_LABEL[mentor.modes_offered]}",
        ]
    return []


@router.get("/verification-queue")
def verification_queue(
    _: AdminUser, db: DbDep, role: Literal["STUDENT", "MENTOR"] | None = None
) -> list[VerificationQueueItem]:
    query = (
        select(User)
        .where(User.verification_status == VerificationStatus.PENDING, User.role != Role.ADMIN)
        .options(selectinload(User.student_profile), selectinload(User.mentor_profile))
        .order_by(User.submitted_at)
    )
    if role is not None:
        query = query.where(User.role == role)
    return [
        VerificationQueueItem(
            user=PersonSummary.model_validate(user),
            submitted_at=user.submitted_at,
            resubmitted=user.resubmitted,
            details=_details(user),
        )
        for user in db.scalars(query)
    ]


def _pending_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None or user.role == Role.ADMIN:
        raise not_found("That user")
    if user.verification_status != VerificationStatus.PENDING:
        raise conflict("INVALID_TRANSITION", f"{user.name} is not waiting for verification.")
    return user


@router.post("/users/{user_id}/verify", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def verify_user(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    user = _pending_user(db, user_id)
    user.verification_status = VerificationStatus.VERIFIED
    user.verified_at = utcnow()
    user.verified_by_id = admin.id
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/users/{user_id}/reject", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def reject_user(user_id: int, body: RejectIn, _: AdminUser, db: DbDep) -> Response:
    user = _pending_user(db, user_id)
    user.verification_status = VerificationStatus.REJECTED
    user.rejection_reason = body.reason
    user.rejected_at = utcnow()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
