"""Row locks for checks that must not race (REQUIREMENTS-ANALYSIS.md §2, integrity constraints).

`SELECT ... FOR UPDATE` holds the row until the transaction commits or rolls back. A second
request making the same check waits for the first, then sees its result, so two requests
can't both pass a status check or a limit.

Lock order, to avoid deadlocks: a student's user row before a mentor's.
"""

from typing import TypeVar

from sqlalchemy.orm import Session

T = TypeVar("T")


def get_for_update(db: Session, model: type[T], ident: object) -> T | None:
    """The row, locked until commit, with this session's copy refreshed from the database."""
    return db.get(model, ident, with_for_update=True, populate_existing=True)
