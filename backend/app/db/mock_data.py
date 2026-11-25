"""USE_MOCK_DATA (development only): the API answers from the mock data instead of PostgreSQL.

MOCK_DATA_DIR (default backend/mock_data/, gitignored) holds one `<table>.json` per table: a list of
rows whose keys are that table's columns, with timestamps as ISO 8601 strings. `npm run
export:mock-data` in frontend/ writes it from the frontend's demo data, so the backend serves the
same people as the frontend's mock mode.

On startup the folder is loaded into a throwaway SQLite file, and the app runs on that instead of
PostgreSQL. Every endpoint and rule works as usual, writes included, but nothing reaches PostgreSQL
and every start begins again from the files. The file is deleted when the app stops.
"""

import json
import logging
import pathlib
import shutil
import tempfile
import weakref
from datetime import datetime
from typing import Any

from sqlalchemy import Engine, Table, create_engine, event, func, select, text
from sqlalchemy.types import DateTime

from app.config import Settings
from app.db.base import UTCDateTime
from app.db.registry import metadata

logger = logging.getLogger(__name__)

BACKEND_DIR = pathlib.Path(__file__).resolve().parents[2]


def mock_data_dir(setting: str) -> pathlib.Path:
    """MOCK_DATA_DIR, relative to backend/ unless it's absolute."""
    path = pathlib.Path(setting)
    return path if path.is_absolute() else BACKEND_DIR / path


def _row(table: Table, row: dict[str, Any]) -> dict[str, Any]:
    unknown = set(row) - set(table.c.keys())
    if unknown:
        raise ValueError(f"{table.name}.json: unknown columns {sorted(unknown)}")
    out = {}
    for key, value in row.items():
        if isinstance(value, str) and isinstance(table.c[key].type, UTCDateTime | DateTime):
            value = datetime.fromisoformat(value)
        out[key] = value
    return out


def load_mock_data(engine: Engine, directory: pathlib.Path) -> dict[str, int]:
    """Insert every `<table>.json` in `directory`, parents before children, in one transaction.

    Returns the rows loaded per table. Loads nothing, and returns {}, into a database that already has users.
    """
    if not directory.is_dir():
        raise FileNotFoundError(
            f"USE_MOCK_DATA is on, but {directory} doesn't exist. Create it with `npm run export:mock-data` in frontend/."
        )
    counts: dict[str, int] = {}
    with engine.begin() as connection:
        if connection.execute(select(func.count()).select_from(metadata.tables["users"])).scalar_one():
            return {}
        for table in metadata.sorted_tables:
            path = directory / f"{table.name}.json"
            if not path.is_file():
                continue
            rows = [_row(table, row) for row in json.loads(path.read_text())]
            if not rows:
                continue
            connection.execute(table.insert(), rows)
            counts[table.name] = len(rows)
            if connection.dialect.name == "postgresql" and "id" in table.c:
                # Explicit ids were inserted, so move the id sequence past them. SQLite does this itself.
                connection.execute(
                    text(f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), (SELECT MAX(id) FROM {table.name}))")
                )
    return counts


def make_mock_engine(settings: Settings) -> Engine:
    """A throwaway SQLite database loaded from MOCK_DATA_DIR, deleted when the engine goes away."""
    directory = mock_data_dir(settings.mock_data_dir)
    folder = pathlib.Path(tempfile.mkdtemp(prefix="mentor-connect-mock-"))
    engine = create_engine(
        f"sqlite+pysqlite:///{folder / 'mock.sqlite3'}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    @event.listens_for(engine, "connect")
    def _foreign_keys(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    weakref.finalize(engine, shutil.rmtree, folder, ignore_errors=True)
    metadata.create_all(engine)
    counts = load_mock_data(engine, directory)
    logger.warning(
        "USE_MOCK_DATA: serving the mock data in %s (%s). PostgreSQL isn't used; changes last until restart.",
        directory,
        ", ".join(f"{n} {t}" for t, n in counts.items()) or "no rows",
    )
    admins = [r for r in _rows(directory, "users") if r.get("role") == "ADMIN" and r["email"] not in settings.admin_emails]
    if admins:
        logger.warning("Add %s to ADMIN_EMAILS, or they can't use the admin pages.", ", ".join(r["email"] for r in admins))
    return engine


def _rows(directory: pathlib.Path, table: str) -> list[dict[str, Any]]:
    path = directory / f"{table}.json"
    return json.loads(path.read_text()) if path.is_file() else []
