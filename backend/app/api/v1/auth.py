"""Sign-in and sign-up. Every account uses an IITM Google account; there are no passwords."""

from fastapi import APIRouter, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import utcnow
from app.deps import DbDep, GoogleVerifierDep, SettingsDep, require_active
from app.errors import ApiError, conflict
from app.models import MentorProfile, Role, StudentProfile, User, VerificationStatus
from app.schemas import (
    GoogleSignInIn,
    LoggedIn,
    MeOut,
    MentorApplicationIn,
    SignupRequired,
    StudentSignupIn,
)
from app.security.email_rules import role_for_identity
from app.security.sessions import end_session, start_session
from app.security.signup_tokens import SignupClaims, make_signup_token, read_signup_token

router = APIRouter(prefix="/auth", tags=["auth"])


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:  # Two sign-ups for the same Google account at once.
        db.rollback()
        raise conflict("EMAIL_TAKEN", "An account already exists for this Google account. Log in instead.") from exc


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
        user = User(
            email=identity.email,
            google_sub=identity.sub,
            name=identity.name,
            role=Role.ADMIN,
            verification_status=VerificationStatus.VERIFIED,
            verified_at=utcnow(),
        )
        db.add(user)
    else:
        if user.role != role:
            raise ApiError(403, "EMAIL_NOT_ALLOWED", f"This account can no longer sign in as a {user.role.value.lower()}.")
        require_active(user)

    user.avatar_url = identity.picture  # Refreshed on every sign-in, since Google profile photos change.
    user.last_login_at = utcnow()
    _commit(db)
    start_session(request, user)
    return LoggedIn(user=MeOut.model_validate(user))


def _new_user(claims: SignupClaims, name: str | None) -> User:
    return User(
        email=claims.email,
        google_sub=claims.sub,
        name=name or claims.name,
        avatar_url=claims.picture,
        role=claims.role,
        last_login_at=utcnow(),
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_student(body: StudentSignupIn, request: Request, db: DbDep, settings: SettingsDep) -> MeOut:
    """Finish a student sign-up started with Google. The account waits for admin verification (D-11)."""
    claims = read_signup_token(settings, body.google_signup_token, Role.STUDENT)
    user = _new_user(claims, body.name)
    user.student_profile = StudentProfile(level=body.level, expected_graduation=body.expected_graduation)
    db.add(user)
    _commit(db)
    start_session(request, user)
    return MeOut.model_validate(user)


@router.post("/mentor-applications", status_code=status.HTTP_201_CREATED)
def apply_as_mentor(body: MentorApplicationIn, request: Request, db: DbDep, settings: SettingsDep) -> MeOut:
    """Finish a mentor application started with Google. The account waits for admin verification (D-10, D-11)."""
    claims = read_signup_token(settings, body.google_signup_token, Role.MENTOR)
    user = _new_user(claims, body.name)
    user.mentor_profile = MentorProfile(
        graduation_year=body.graduation_year,
        current_role=body.current_role,
        organisation=body.organisation,
        experience=body.experience,
        modes_offered=body.modes_offered,
        capacity=settings.default_mentor_capacity,
    )
    db.add(user)
    _commit(db)
    start_session(request, user)
    return MeOut.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def log_out(request: Request) -> Response:
    end_session(request)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
