"""Checking the ID token that the "Sign in with Google" button gives the frontend."""

import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from google.auth import exceptions as google_exceptions
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from app.config import Settings
from app.errors import ApiError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    email_verified: bool
    hosted_domain: str | None  # The `hd` claim: set only for Google Workspace accounts.
    name: str
    picture: str | None


# Takes the credential string from the frontend; returns the checked identity or raises ApiError.
GoogleVerifier = Callable[[str], GoogleIdentity]

_FAILED = "Google sign-in failed. Please try again."


def identity_from_claims(claims: Mapping[str, Any]) -> GoogleIdentity:
    email = str(claims.get("email") or "").strip().lower()
    hosted_domain = claims.get("hd")
    return GoogleIdentity(
        sub=str(claims["sub"]),
        email=email,
        email_verified=claims.get("email_verified") in (True, "true"),
        hosted_domain=str(hosted_domain).lower() if hosted_domain else None,
        name=str(claims.get("name") or email.partition("@")[0])[:80],
        picture=claims.get("picture") or None,
    )


def google_token_verifier(client_id: str) -> GoogleVerifier:
    transport = google_requests.Request()

    def verify(credential: str) -> GoogleIdentity:
        try:
            # Checks Google's signature, expiry, issuer, and that the token was issued to our client ID.
            claims = id_token.verify_oauth2_token(credential, transport, client_id, clock_skew_in_seconds=10)
        except google_exceptions.TransportError as exc:
            logger.warning("Couldn't fetch Google's signing keys: %s", exc)
            raise ApiError(503, "GOOGLE_UNAVAILABLE", "Couldn't reach Google. Please try again.") from exc
        except (ValueError, google_exceptions.GoogleAuthError) as exc:
            raise ApiError(401, "GOOGLE_AUTH_FAILED", _FAILED) from exc
        if not claims.get("sub"):
            raise ApiError(401, "GOOGLE_AUTH_FAILED", _FAILED)
        return identity_from_claims(claims)

    return verify


DEV_PREFIX = "dev:"


def dev_fake_verifier(credential: str) -> GoogleIdentity:
    """Local development only: "dev:<email>" or "dev:<email>:<name>" is a verified Google account.

    The email rules still apply, so only IITM-shaped addresses get in.
    """
    if not credential.startswith(DEV_PREFIX):
        raise ApiError(401, "GOOGLE_AUTH_FAILED", "Dev sign-in expects 'dev:<email>' or 'dev:<email>:<name>'.")
    email, _, name = credential.removeprefix(DEV_PREFIX).partition(":")
    return identity_from_claims(
        {
            "sub": f"dev|{email.strip().lower()}",
            "email": email,
            "email_verified": True,
            "hd": email.strip().partition("@")[2] or None,
            "name": name.strip() or None,
        }
    )


def dev_or_google_verifier(google: GoogleVerifier) -> GoogleVerifier:
    """Local development with both: "dev:..." takes the dev sign-in, and anything else goes to Google.

    Lets one person sign in with their real IITM account while made-up accounts play the other roles.
    The two never meet: a dev account's sub is "dev|<email>", which no Google token carries.
    """

    def verify(credential: str) -> GoogleIdentity:
        if credential.startswith(DEV_PREFIX):
            return dev_fake_verifier(credential)
        return google(credential)

    return verify


def build_google_verifier(settings: Settings) -> GoogleVerifier:
    if not settings.dev_fake_google:
        return google_token_verifier(settings.google_client_id)
    if not settings.google_client_id:
        logger.warning("DEV_FAKE_GOOGLE is on: 'dev:<email>' signs in without Google. Local development only.")
        return dev_fake_verifier
    logger.warning(
        "DEV_FAKE_GOOGLE is on alongside Google sign-in: 'dev:<email>' signs in without Google, "
        "and Google's ID tokens still work. Local development only."
    )
    return dev_or_google_verifier(google_token_verifier(settings.google_client_id))
