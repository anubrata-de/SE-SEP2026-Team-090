"""Shared dependencies: settings, the database session, the Google verifier and the due-jobs sweep.

Who may call a route (the current user and role checks) lives in app/middlewares/auth.py.
"""

from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app import jobs
from app.config import Settings
from app.db import get_db
from app.modules.ai.client import AiClient
from app.modules.auth.google import GoogleVerifier


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_google_verifier(request: Request) -> GoogleVerifier:
    return request.app.state.google_verifier


def get_ai(request: Request) -> AiClient:
    return request.app.state.ai


SettingsDep = Annotated[Settings, Depends(get_settings)]
DbDep = Annotated[Session, Depends(get_db)]
GoogleVerifierDep = Annotated[GoogleVerifier, Depends(get_google_verifier)]
AiDep = Annotated[AiClient, Depends(get_ai)]


def run_due_jobs(db: DbDep) -> None:
    """Expire overdue requests and send due reminders and nudges before a read that depends on them (D-02, D-08)."""
    jobs.run_due(db)


DueJobs = Depends(run_due_jobs)
