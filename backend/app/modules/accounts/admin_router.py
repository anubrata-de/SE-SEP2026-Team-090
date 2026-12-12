"""Admin verification of students and mentors (D-11), the user list, and suspending accounts (R10)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response, status

from app.common.pagination import MAX_PAGE_SIZE, Page
from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.accounts import service as accounts
from app.modules.accounts.constants import USER_SEARCH_MAX, USERS_PAGE_SIZE, AccountStatus, Role
from app.modules.accounts.schemas import AdminUserRow, RejectIn, VerificationQueueItem

router = APIRouter()


@router.get("/verification-queue")
def verification_queue(
    _: AdminUser, db: DbDep, role: Literal["STUDENT", "MENTOR"] | None = None
) -> list[VerificationQueueItem]:
    """PENDING students and mentors, oldest first. An account joins once its profile has at least one
    pathway and one domain (`profile_complete` on /me)."""
    return accounts.verification_queue(db, Role(role) if role else None)


@router.get("/users")
def list_users(
    _: AdminUser,
    db: DbDep,
    q: Annotated[str | None, Query(max_length=USER_SEARCH_MAX, description="Part of a name")] = None,
    role: Role | None = None,
    account_status: AccountStatus | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = USERS_PAGE_SIZE,
) -> Page[AdminUserRow]:
    """Every account, by name, with its statuses, whether its profile is hidden, and how many open reports are
    about it. No email addresses (R7)."""
    return accounts.list_users(db, q.strip() if q else None, role, account_status, page, page_size)


@router.post("/users/{user_id}/verify", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def verify_user(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    accounts.verify(db, admin, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/users/{user_id}/reject", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def reject_user(user_id: int, body: RejectIn, admin: AdminUser, db: DbDep) -> Response:
    accounts.reject(db, admin, user_id, body.reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/users/{user_id}/suspend", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def suspend_user(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    """ACTIVE → SUSPENDED, for students and mentors. They're logged out and can't sign in. Cancels their pending
    requests, sent and received, and suspends their ACTIVE and PAUSED mentorships (R10)."""
    accounts.suspend(db, admin, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/users/{user_id}/reinstate", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def reinstate_user(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    """SUSPENDED → ACTIVE. Their mentorships stay suspended until an admin reinstates each one."""
    accounts.reinstate(db, admin, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
