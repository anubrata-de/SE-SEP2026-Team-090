"""The app's "now". Tests move it forward to make deadlines pass; the app itself always runs at real time."""

from datetime import UTC, datetime, timedelta


class Clock:
    def __init__(self) -> None:
        self._offset = timedelta(0)

    def now(self) -> datetime:
        return datetime.now(UTC) + self._offset

    def advance(self, *, days: float = 0, hours: float = 0, minutes: float = 0) -> None:
        self._offset += timedelta(days=days, hours=hours, minutes=minutes)

    def reset(self) -> None:
        self._offset = timedelta(0)


clock = Clock()


def utcnow() -> datetime:
    """Timezone-aware UTC now. Use this rather than datetime.now(), so tests can move time."""
    return clock.now()
