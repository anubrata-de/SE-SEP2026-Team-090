"""Tells a user's open pages when they have something new, so the pages don't have to keep asking.

1. Saving a notification also sends a PostgreSQL NOTIFY with the user's id, in the same transaction. PostgreSQL
   delivers it only once the transaction commits, and to every server process.
2. One thread per process LISTENs and wakes that user's open streams (GET /me/notifications/stream).
3. The page then fetches its notifications as usual. A stream says only that something changed, never what.
"""

import asyncio
import logging
import threading
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager, suppress

import psycopg
from sqlalchemy import Connection, Engine, event, text

from app.modules.notifications.models import Notification

logger = logging.getLogger(__name__)

CHANNEL = "user_notifications"
HEARTBEAT_SECONDS = 25.0  # Keeps proxies from closing a quiet stream, and shows when the page has gone.
_STOP_CHECK_SECONDS = 0.5
_RETRY_SECONDS = 5.0
# USE_MOCK_DATA runs on SQLite, which has no NOTIFY: wake everyone this often instead.
_SQLITE_WAKE_SECONDS = 30.0

CHANGE = "event: change\ndata: {}\n\n"


def announce(connection: Connection, user_id: int) -> None:
    """Wakes the user's open pages once this transaction commits."""
    if connection.dialect.name == "postgresql":
        connection.execute(text("SELECT pg_notify(:channel, :user_id)"), {"channel": CHANNEL, "user_id": str(user_id)})


@event.listens_for(Notification, "after_insert")
def _announce_new(_mapper: object, connection: Connection, row: Notification) -> None:
    announce(connection, row.user_id)


_Waiter = tuple[asyncio.AbstractEventLoop, asyncio.Event]


class LiveUpdates:
    """The open streams of one server process. The listening thread starts with the first stream."""

    def __init__(self, engine: Engine) -> None:
        self._engine = engine
        self._lock = threading.Lock()
        self._waiters: dict[int, set[_Waiter]] = {}
        self._thread: threading.Thread | None = None
        self._stopping = threading.Event()

    async def stream(self, user_id: int) -> AsyncIterator[str]:
        """Server-sent events for one page: `change` on connecting, then whenever the user has something new."""
        with self._waiting(user_id) as changed:
            yield f"retry: {int(_RETRY_SECONDS * 1000)}\n\n"
            message = CHANGE  # Something may have been saved just before this page was counted as waiting.
            while not self._stopping.is_set():
                yield message
                try:
                    await asyncio.wait_for(changed.wait(), HEARTBEAT_SECONDS)
                    changed.clear()  # Several changes at once are one event.
                    message = CHANGE
                except TimeoutError:
                    message = ": still here\n\n"

    def end_streams(self) -> None:
        """Ends every open stream, so the server can stop without waiting for them. Pages reconnect by themselves."""
        self._stopping.set()
        self._wake()

    def stop(self) -> None:
        self.end_streams()
        if self._thread is not None:
            self._thread.join(timeout=_RETRY_SECONDS)

    @contextmanager
    def _waiting(self, user_id: int) -> Iterator[asyncio.Event]:
        waiter = (asyncio.get_running_loop(), asyncio.Event())
        with self._lock:
            self._waiters.setdefault(user_id, set()).add(waiter)
            if self._thread is None:
                self._thread = threading.Thread(target=self._run, name="live-notifications", daemon=True)
                self._thread.start()
        try:
            yield waiter[1]
        finally:
            with self._lock:
                self._waiters[user_id].discard(waiter)
                if not self._waiters[user_id]:
                    del self._waiters[user_id]

    def _wake(self, user_id: int | None = None) -> None:
        """One user's streams, or everyone's."""
        with self._lock:
            users = list(self._waiters) if user_id is None else [user_id]
            waiters = [waiter for user in users for waiter in self._waiters.get(user, ())]
        for loop, changed in waiters:
            with suppress(RuntimeError):  # The loop has closed: the server is stopping.
                loop.call_soon_threadsafe(changed.set)

    def _run(self) -> None:
        if self._engine.dialect.name != "postgresql":
            while not self._stopping.wait(_SQLITE_WAKE_SECONDS):
                self._wake()
            return
        while not self._stopping.is_set():
            try:
                self._listen()
            except psycopg.Error:
                logger.warning("Lost the live notifications connection; trying again", exc_info=True)
                self._stopping.wait(_RETRY_SECONDS)

    def _listen(self) -> None:
        # Its own connection, not one from the pool: it stays open as long as the server does.
        url = self._engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
        with psycopg.connect(url, autocommit=True) as connection:
            connection.execute(f"LISTEN {CHANNEL}")
            self._wake()  # Anything saved before we were listening.
            while not self._stopping.is_set():
                for notice in connection.notifies(timeout=_STOP_CHECK_SECONDS):
                    self._wake(int(notice.payload))
