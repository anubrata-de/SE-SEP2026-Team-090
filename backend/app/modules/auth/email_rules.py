"""Which IITM Google accounts may sign in, and the role each email structure maps to."""

import re

from app.config import Settings
from app.errors import ApiError
from app.modules.accounts.constants import Role
from app.modules.auth.google import GoogleIdentity


def _not_allowed(message: str) -> ApiError:
    return ApiError(403, "EMAIL_NOT_ALLOWED", message)


def role_for_identity(identity: GoogleIdentity, settings: Settings) -> Role:
    """The role this Google account signs in as, or EMAIL_NOT_ALLOWED.

    Google must have verified the address, and the account must belong to an IITM
    Google Workspace domain (the `hd` claim). An address that merely ends in an IITM
    domain isn't proof of ownership (PRODUCT.md §1).
    """
    if not identity.email_verified:
        raise _not_allowed("Google hasn't verified this account's email address.")
    if identity.hosted_domain not in settings.allowed_google_domains:
        raise _not_allowed("Sign in with your IITM Google account.")

    email = identity.email
    if email in settings.admin_emails:
        return Role.ADMIN
    if re.fullmatch(settings.student_email_pattern, email, re.IGNORECASE):
        return Role.STUDENT
    if re.fullmatch(settings.mentor_email_pattern, email, re.IGNORECASE):
        return Role.MENTOR
    raise _not_allowed("This IITM email address can't be used for a student or mentor account.")
