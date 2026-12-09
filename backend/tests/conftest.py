from collections.abc import Callable, Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, make_url, text
from sqlalchemy.exc import OperationalError

from app.common.clock import clock
from app.db import make_engine
from app.db.registry import metadata
from app.factory import create_app
from tests.helpers import FakeGoogle, create_tag, make_settings, sign_in_admin
from tests.world import World


@pytest.fixture(scope="session")
def database() -> Iterator[Engine]:
    """The test database, rebuilt from the models once per run."""
    url = make_url(make_settings().database_url)
    if not (url.database or "").endswith("_test"):
        pytest.exit(f"Refusing to run: tests wipe the database, and {url.database!r} doesn't end in '_test'.", 2)
    engine = make_engine(url.render_as_string(hide_password=False))
    try:
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
            metadata.create_all(connection)
    except OperationalError as exc:
        pytest.exit(
            f"Can't reach the test database {url.render_as_string()}.\n"
            "Start Postgres and create it as in backend/README.md, or set TEST_DATABASE_URL.\n"
            f"{exc.orig}",
            2,
        )
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _fresh_database(database: Engine) -> Iterator[None]:
    """Every test starts with empty tables, ids from 1, and the clock at real time."""
    tables = ", ".join(table.name for table in metadata.sorted_tables)
    with database.begin() as connection:
        connection.execute(text("SET LOCAL lock_timeout = '10s'"))  # Fail, not hang, if an earlier test left a lock.
        connection.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    clock.reset()
    yield
    clock.reset()


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def app(google: FakeGoogle) -> Iterator[FastAPI]:
    app = create_app(make_settings())
    app.state.google_verifier = google
    yield app
    app.state.engine.dispose()


@pytest.fixture
def browser(app: FastAPI) -> Iterator[Callable[[], TestClient]]:
    """Opens another browser (its own cookie jar) on the same app and database."""
    opened: list[TestClient] = []

    def open_browser() -> TestClient:
        client = TestClient(app)
        client.__enter__()
        opened.append(client)
        return client

    yield open_browser
    for client in reversed(opened):
        client.__exit__(None, None, None)


@pytest.fixture
def client(browser: Callable[[], TestClient]) -> TestClient:
    return browser()


@pytest.fixture
def world(app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle) -> World:
    """An admin and a tag list: pathways Job and Research, domains Data science and Finance, skills Python and SQL."""
    admin = browser()
    sign_in_admin(admin, google)
    tags = {
        name: create_tag(admin, kind, name)["id"]
        for kind, name in [
            ("PATHWAY", "Job"),
            ("PATHWAY", "Research"),
            ("DOMAIN", "Data science"),
            ("DOMAIN", "Finance"),
            ("SKILL", "Python"),
            ("SKILL", "SQL"),
        ]
    }
    return World(app, browser, google, admin, tags)
