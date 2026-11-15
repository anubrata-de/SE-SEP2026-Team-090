"""The engine and the per-request database session."""

from collections.abc import Iterator

from fastapi import Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session


def make_engine(url: str) -> Engine:
    # Connections run in UTC, so timestamps read back without a local offset.
    return create_engine(url, pool_pre_ping=True, connect_args={"options": "-c timezone=UTC"})


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as db:
        yield db
