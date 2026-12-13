"""Scheduled jobs (D-02, D-08, D-16).

Each job runs in two places:
- before the reads that depend on it (the `DueJobs` dependency), so nothing overdue is ever shown;
- every JOB_INTERVAL_SECONDS in the background, started by the app's lifespan, so notifications
  go out even when nobody is using the app.
"""

import asyncio
import logging

from sqlalchemy.orm import Session, sessionmaker

from app.modules.accounts import jobs as account_jobs
from app.modules.mentorships import jobs as mentorship_jobs
from app.modules.requests import jobs as request_jobs

logger = logging.getLogger(__name__)


def run_due(db: Session) -> None:
    request_jobs.sweep(db)
    mentorship_jobs.sweep(db)
    account_jobs.sweep(db)


def _run_once(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        run_due(db)


async def run_forever(session_factory: sessionmaker[Session], interval_seconds: float) -> None:
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await asyncio.to_thread(_run_once, session_factory)
        except Exception:  # Keep the loop alive; the next run tries again.
            logger.exception("Scheduled jobs failed")
