"""GET /me/notifications/stream, on a real server: the test client can't read a response that never ends."""

import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.modules.notifications import live
from tests.helpers import FRONTEND, OTHER_STUDENT_EMAIL, expect_error
from tests.world import World

STREAM = "/api/v1/me/notifications/stream"
LISTENING = 2  # Changes the server's first stream reports: one on connecting, one once PostgreSQL is listening.


@pytest.fixture
def server(app: FastAPI) -> Iterator[str]:
    config = uvicorn.Config(app, host="127.0.0.1", port=0, log_level="critical", timeout_graceful_shutdown=1)
    running = uvicorn.Server(config)
    thread = threading.Thread(target=running.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not running.started:
        assert time.monotonic() < deadline, "the server didn't start"
        time.sleep(0.02)
    yield f"http://127.0.0.1:{running.servers[0].sockets[0].getsockname()[1]}"
    running.should_exit = True
    thread.join(timeout=10)
    assert not thread.is_alive()  # An open stream doesn't keep the server from stopping.


class Page:
    """An open page: counts the changes its stream reports."""

    def __init__(self, lines: Iterator[str]) -> None:
        self.changes = 0
        self._lines = lines
        self._thread = threading.Thread(target=self._read, daemon=True)
        self._thread.start()

    def _read(self) -> None:
        try:
            for line in self._lines:
                self.changes += line == "event: change"
        except httpx.HTTPError:
            pass  # Closed by the test or the server.

    def wait_for(self, changes: int) -> None:
        deadline = time.monotonic() + 5
        while self.changes < changes:
            assert time.monotonic() < deadline, f"{self.changes} changes, expected {changes}"
            time.sleep(0.02)

    def wait_for_end(self) -> None:
        self._thread.join(timeout=5)
        assert not self._thread.is_alive()


@contextmanager
def _open(server: str, client: TestClient) -> Iterator[Page]:
    cookies = {"mc_session": client.cookies["mc_session"]}
    with httpx.stream("GET", server + STREAM, cookies=cookies, headers={"Origin": FRONTEND}, timeout=10) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["access-control-allow-origin"] == FRONTEND
        yield Page(response.iter_lines())


def test_only_the_person_notified_hears_about_it(world: World, server: str) -> None:
    mentor, mentor_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Rao")
    with _open(server, mentor) as page:
        page.wait_for(LISTENING)
        with _open(server, other) as bystander:
            bystander.wait_for(1)
            world.sent(student, mentor_id)
            page.wait_for(LISTENING + 1)
            time.sleep(0.2)
            assert bystander.changes == 1


def test_a_suspended_users_page_is_told_to_ask_again(world: World, server: str) -> None:
    student, student_id = world.student()
    with _open(server, student) as page:
        page.wait_for(LISTENING)
        world.suspend(student_id)
        page.wait_for(LISTENING + 1)
    expect_error(student.get("/api/v1/me/notifications"), 401, "ACCOUNT_SUSPENDED")


def test_open_streams_hold_no_pooled_connection(world: World, server: str, app: FastAPI) -> None:
    student, _ = world.student()
    with _open(server, student) as page:
        page.wait_for(1)
        assert app.state.engine.pool.checkedout() == 0


def test_a_quiet_stream_sends_a_heartbeat_and_is_forgotten_once_closed(
    world: World, server: str, app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live, "HEARTBEAT_SECONDS", 0.05)
    student, _ = world.student()
    cookies = {"mc_session": student.cookies["mc_session"]}
    with httpx.stream("GET", server + STREAM, cookies=cookies, timeout=10) as response:
        assert next(line for line in response.iter_lines() if line.startswith(":")) == ": still here"
    deadline = time.monotonic() + 5
    while app.state.live._waiters:
        assert time.monotonic() < deadline
        time.sleep(0.02)


def test_streams_end_when_the_server_is_told_to_stop(world: World, server: str, app: FastAPI) -> None:
    student, _ = world.student()
    with _open(server, student) as page:
        page.wait_for(LISTENING)
        app.state.live.end_streams()
        page.wait_for_end()


def test_signed_out_visitors_get_no_stream(browser: Callable[[], TestClient]) -> None:
    expect_error(browser().get(STREAM), 401, "UNAUTHENTICATED")
