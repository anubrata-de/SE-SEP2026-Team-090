"""Builds the FastAPI app. Tests call create_app() with their own Settings."""

import asyncio
import signal
import threading
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager, suppress
from types import FrameType

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import sessionmaker
from starlette.middleware.sessions import SessionMiddleware

from app import jobs
from app.api.v1.router import api_router
from app.config import Settings, get_settings
from app.db import make_engine, mock_data
from app.db.registry import metadata
from app.errors import install_error_handlers
from app.modules.ai.client import build_ai_client
from app.modules.auth.google import build_google_verifier
from app.modules.notifications.live import LiveUpdates

API_PREFIX = "/api/v1"


def _when_told_to_stop(action: Callable[[], None]) -> None:
    """Runs `action` as soon as a stop signal arrives. The lifespan's own shutdown is too late for open
    streams: the server runs it only after every response has finished."""
    if threading.current_thread() is not threading.main_thread():  # Tests: only the main thread gets signals.
        return
    loop = asyncio.get_running_loop()
    for number in (signal.SIGINT, signal.SIGTERM):
        server_handler = signal.getsignal(number)
        if not callable(server_handler):
            continue

        def handle(
            received: int, frame: FrameType | None, then: Callable[[int, FrameType | None], object] = server_handler
        ) -> None:
            loop.call_soon_threadsafe(action)
            then(received, frame)

        signal.signal(number, handle)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    # USE_MOCK_DATA: a throwaway copy of the mock data instead of PostgreSQL (app/db/mock_data.py).
    engine = mock_data.make_mock_engine(settings) if settings.use_mock_data else make_engine(settings.database_url)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        # Creates missing tables (the DDL in app/db/schema.sql). Switch to Alembic migrations once the schema settles.
        metadata.create_all(engine)
        loop = None
        if settings.job_interval_seconds > 0:
            loop = asyncio.create_task(jobs.run_forever(app.state.session_factory, settings.job_interval_seconds))
        _when_told_to_stop(app.state.live.end_streams)
        yield
        if loop is not None:
            loop.cancel()
            with suppress(asyncio.CancelledError):
                await loop
        app.state.live.stop()
        engine.dispose()

    app = FastAPI(title="Mentor Connect API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    app.state.live = LiveUpdates(engine)
    app.state.google_verifier = build_google_verifier(settings)
    app.state.ai = build_ai_client(settings)

    # The middleware added last runs first. CORS goes outermost so error responses carry CORS headers too.
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.secret_key,
        session_cookie=settings.session_cookie_name,
        max_age=settings.session_max_age_seconds,
        same_site="lax",
        https_only=settings.session_https_only,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,  # The session cookie; the frontend sends credentials: 'include'.
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
        max_age=600,
    )

    install_error_handlers(app)
    app.include_router(api_router, prefix=API_PREFIX)
    return app
