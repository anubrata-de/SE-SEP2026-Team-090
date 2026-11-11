from collections.abc import Callable, Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.factory import create_app
from tests.helpers import FakeGoogle, make_settings


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def app(google: FakeGoogle) -> FastAPI:
    app = create_app(make_settings())
    app.state.google_verifier = google
    return app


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
