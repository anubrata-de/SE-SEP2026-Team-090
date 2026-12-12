"""A short-lived signed token that carries a checked Google identity to the sign-up form.

No user row exists until the form is submitted, so an abandoned sign-up leaves nothing behind.
"""

from dataclasses import dataclass

from itsdangerous import BadData, URLSafeTimedSerializer

from app.config import Settings
from app.errors import ApiError
from app.modules.accounts.constants import Role
from app.modules.auth.google import GoogleIdentity

_SALT = "google-signup"


@dataclass(frozen=True)
class SignupClaims:
    sub: str
    email: str
    name: str
    picture: str | None
    role: Role


def _serializer(settings: Settings) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.secret_key, salt=_SALT)


def make_signup_token(settings: Settings, identity: GoogleIdentity, role: Role) -> str:
    return _serializer(settings).dumps(
        {
            "sub": identity.sub,
            "email": identity.email,
            "name": identity.name,
            "picture": identity.picture,
            "role": role.value,
        }
    )


def read_signup_token(settings: Settings, token: str, role: Role) -> SignupClaims:
    """The identity in a sign-up token, which must have been issued for `role`."""
    try:
        data = _serializer(settings).loads(token, max_age=settings.signup_token_ttl_seconds)
    except BadData as exc:  # Expired, tampered with, or not a token at all.
        raise ApiError(400, "SIGNUP_EXPIRED", "Your Google sign-in has expired. Continue with Google again.") from exc
    if data.get("role") != role.value:
        raise ApiError(403, "EMAIL_NOT_ALLOWED", f"This Google account can't sign up as a {role.value.lower()}.")
    return SignupClaims(
        sub=data["sub"],
        email=data["email"],
        name=data["name"],
        picture=data.get("picture"),
        role=role,
    )
