"""Sign-in and sign-up. Every account uses an IITM Google account; there are no passwords."""

from fastapi import APIRouter, Request, Response, status
from sqlalchemy import select

from app.deps import DbDep, GoogleVerifierDep, SettingsDep
from app.middlewares.auth import require_active
from app.errors import ApiError, conflict
from app.modules.accounts import service as accounts
from app.modules.accounts.constants import Role
from app.modules.accounts.models import User
from app.modules.accounts.schemas import (
    GoogleSignInIn,
    LoggedIn,
    MeOut,
    MentorApplicationIn,
    SignupRequired,
    StudentSignupIn,
)
from app.modules.auth.email_rules import role_for_identity
from app.modules.auth.sessions import end_session, start_session
from app.modules.auth.signup_tokens import make_signup_token, read_signup_token

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/google")
def sign_in_with_google(
    body: GoogleSignInIn,
    request: Request,
    db: DbDep,
    settings: SettingsDep,
    verify: GoogleVerifierDep,
) -> LoggedIn | SignupRequired:
    """Check the ID token from the "Sign in with Google" button.

    Logs in an existing account, or creates an allowlisted admin on first sign-in.
    Anyone else gets a short-lived sign-up token for /auth/register (students) or
    /auth/mentor-applications (mentors), depending on their email structure.
    """
    identity = verify(body.credential)
    role = role_for_identity(identity, settings)
    user = db.scalar(select(User).where(User.google_sub == identity.sub))

    if user is None:
        if db.scalar(select(User.id).where(User.email == identity.email)) is not None:
            raise conflict("EMAIL_TAKEN", "This email is linked to a different Google account. Ask an admin for help.")
        if role != Role.ADMIN:
            return SignupRequired(
                signup_token=make_signup_token(settings, identity, role),
                role=role,
                email=identity.email,
                name=identity.name,
                avatar_url=identity.picture,
            )
        user = accounts.create_admin(db, identity)
    else:
        if user.role != role:
            raise ApiError(403, "EMAIL_NOT_ALLOWED", f"This account can no longer sign in as a {user.role.value.lower()}.")
        require_active(user)
        accounts.record_sign_in(db, user, identity)

    start_session(request, user)
    return LoggedIn(user=MeOut.model_validate(user))


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_student(body: StudentSignupIn, request: Request, db: DbDep, settings: SettingsDep) -> MeOut:
    """Finish a student sign-up started with Google. The account waits for admin verification (D-11)."""
    claims = read_signup_token(settings, body.google_signup_token, Role.STUDENT)
    user = accounts.register_student(db, claims, body)
    start_session(request, user)
    return MeOut.model_validate(user)


@router.post("/mentor-applications", status_code=status.HTTP_201_CREATED)
def apply_as_mentor(body: MentorApplicationIn, request: Request, db: DbDep, settings: SettingsDep) -> MeOut:
    """Finish a mentor application started with Google. The account waits for admin verification (D-10, D-11)."""
    claims = read_signup_token(settings, body.google_signup_token, Role.MENTOR)
    user = accounts.register_mentor(db, claims, body)
    start_session(request, user)
    return MeOut.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def log_out(request: Request) -> Response:
    end_session(request)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
