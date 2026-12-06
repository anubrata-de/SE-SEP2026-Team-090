"""Admin verification of students and mentors (D-11)."""

from typing import Literal

from fastapi import APIRouter, Response, status

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.accounts import service as accounts
from app.modules.accounts.constants import Role
from app.modules.accounts.schemas import RejectIn, VerificationQueueItem

router = APIRouter()


@router.get("/verification-queue")
def verification_queue(
    _: AdminUser, db: DbDep, role: Literal["STUDENT", "MENTOR"] | None = None
) -> list[VerificationQueueItem]:
    """PENDING students and mentors, oldest first. An account joins once its profile has at least one
    pathway and one domain (`profile_complete` on /me)."""
    return accounts.verification_queue(db, Role(role) if role else None)


@router.post("/users/{user_id}/verify", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def verify_user(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    accounts.verify(db, admin, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/users/{user_id}/reject", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def reject_user(user_id: int, body: RejectIn, admin: AdminUser, db: DbDep) -> Response:
    accounts.reject(db, admin, user_id, body.reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
