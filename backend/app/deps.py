"""Shared dependencies: settings, database session, the Google verifier, the current user and role checks."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app import jobs
from app.config import Settings
from app.db import get_db
from app.errors import ApiError, forbidden, unauthenticated
from app.modules.accounts.constants import AccountStatus, Role
from app.modules.accounts.models import User
from app.security.google import GoogleVerifier
from app.security.sessions import end_session, session_user_id


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_google_verifier(request: Request) -> GoogleVerifier:
    return request.app.state.google_verifier


SettingsDep = Annotated[Settings, Depends(get_settings)]
DbDep = Annotated[Session, Depends(get_db)]
GoogleVerifierDep = Annotated[GoogleVerifier, Depends(get_google_verifier)]


def require_active(user: User) -> None:
    if user.account_status == AccountStatus.SUSPENDED:
        raise ApiError(403, "ACCOUNT_SUSPENDED", "Your account is suspended.")
    if user.account_status == AccountStatus.DEACTIVATED:
        raise ApiError(403, "ACCOUNT_DEACTIVATED", "This account is deactivated.")


def get_current_user(request: Request, db: DbDep) -> User:
    user_id = session_user_id(request)
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        end_session(request)
        raise unauthenticated()
    try:
        require_active(user)
    except ApiError as exc:
        # 401 so the frontend treats it as logged out; signing in again explains why it's refused.
        end_session(request)
        raise ApiError(401, exc.code, exc.message) from exc
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_roles(*roles: Role) -> Callable[..., User]:
    def dependency(user: CurrentUser, settings: SettingsDep) -> User:
        if user.role not in roles:
            raise forbidden()
        if user.role == Role.ADMIN and user.email not in settings.admin_emails:
            raise forbidden("Your admin access has been removed.")
        return user

    return dependency


AdminUser = Annotated[User, Depends(require_roles(Role.ADMIN))]
StudentOrMentor = Annotated[User, Depends(require_roles(Role.STUDENT, Role.MENTOR))]
StudentUser = Annotated[User, Depends(require_roles(Role.STUDENT))]
MentorUser = Annotated[User, Depends(require_roles(Role.MENTOR))]
MentorOrAdmin = Annotated[User, Depends(require_roles(Role.MENTOR, Role.ADMIN))]
StudentOrAdmin = Annotated[User, Depends(require_roles(Role.STUDENT, Role.ADMIN))]
AnyRole = Annotated[User, Depends(require_roles(Role.STUDENT, Role.MENTOR, Role.ADMIN))]


def run_due_jobs(db: DbDep) -> None:
    """Expire overdue requests and send due reminders before a read that depends on them (D-02)."""
    jobs.run_due(db)


DueJobs = Depends(run_due_jobs)
