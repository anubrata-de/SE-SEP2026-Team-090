"""Deleting old sign-ins (D-16): the activity chart needs only recent ones, so the rest aren't kept. Run by `app/jobs.py`."""

from datetime import timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.modules.accounts.constants import SIGN_IN_KEEP_DAYS
from app.modules.accounts.models import SignIn


def sweep(db: Session) -> int:
    """Deletes sign-ins older than SIGN_IN_KEEP_DAYS. Returns how many it deleted."""
    cutoff = utcnow() - timedelta(days=SIGN_IN_KEEP_DAYS)
    deleted = db.execute(delete(SignIn).where(SignIn.signed_in_at < cutoff)).rowcount
    db.commit()
    return deleted
