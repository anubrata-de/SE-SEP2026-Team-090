"""Row locks for checks that must not race (REQUIREMENTS-ANALYSIS.md §2, integrity constraints).

`SELECT ... FOR UPDATE` holds the row until the transaction commits or rolls back. A second
request making the same check waits for the first, then sees its result, so two requests
can't both pass a status check or a limit.

Lock order, to avoid deadlocks: user rows (a student's before a mentor's), then the mentor's profile, then
the request, mentorship or report, then the session.
"""

from collections.abc import Iterable
from typing import Any, TypeVar

from sqlalchemy import func, select
from sqlalchemy.orm import Session

T = TypeVar("T")


def get_for_update(db: Session, model: type[T], ident: object) -> T | None:
    """The row, locked until commit, with this session's copy refreshed from the database."""
    return db.get(model, ident, with_for_update=True, populate_existing=True)


def hold_rows(db: Session, model: Any, idents: Iterable[int]) -> None:
    """Keeps anyone from taking get_for_update on these rows until commit, without blocking others who only hold them.

    Writing a row that points at a user (a notification, a message) makes PostgreSQL take this same lock on the
    user. Taking it first, before locking a mentorship, keeps to the lock order above; otherwise that write could
    deadlock with the user deactivating, which locks the user and then their mentorships.
    """
    query = select(model.id).where(model.id.in_(sorted(idents))).order_by(model.id)
    db.execute(query.with_for_update(read=True, key_share=True)).all()


def hold_free_rows(db: Session, model: Any, idents: Iterable[int]) -> set[int]:
    """hold_rows for a scheduled job: passes over rows someone else has locked instead of waiting. Returns the ids held."""
    query = select(model.id).where(model.id.in_(sorted(idents))).order_by(model.id)
    return set(db.scalars(query.with_for_update(read=True, key_share=True, skip_locked=True)))


def advisory_lock(db: Session, key: int) -> None:
    """A lock on a number rather than a row, held until commit, for changes with no single row to lock."""
    if db.get_bind().dialect.name != "postgresql":
        return  # SQLite (USE_MOCK_DATA) already runs one write at a time.
    db.execute(select(func.pg_advisory_xact_lock(key)))
