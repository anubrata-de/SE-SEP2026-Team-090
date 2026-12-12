"""USE_MOCK_DATA (development only): the API answers from the mock data instead of PostgreSQL.

MOCK_DATA_DIR (default backend/mock_data/, gitignored) holds one `<table>.json` per table: a list of
rows whose keys are that table's columns, with timestamps as ISO 8601 strings. `npm run
export:mock-data` in frontend/ writes it from the frontend's demo data, so the backend serves the
same people as the frontend's mock mode.

On startup the folder is loaded into a throwaway SQLite file, and the app runs on that instead of
PostgreSQL. Every endpoint and rule works as usual, writes included, but nothing reaches PostgreSQL
and every start begins again from the files. The file is deleted when the app stops.

`python -m app.seed` puts the same rows into PostgreSQL instead, to keep.
"""

import json
import logging
import pathlib
import shutil
import tempfile
import weakref
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import Connection, Engine, Table, create_engine, event, func, select, text
from sqlalchemy.types import DateTime

from app.common.clock import utcnow
from app.config import Settings
from app.db.base import UTCDateTime
from app.db.registry import metadata

logger = logging.getLogger(__name__)

BACKEND_DIR = pathlib.Path(__file__).resolve().parents[2]
EXPORTED_AT = "exported_at.json"

Rows = dict[str, list[dict[str, Any]]]  # By table name


def mock_data_dir(setting: str) -> pathlib.Path:
    """MOCK_DATA_DIR, relative to backend/ unless it's absolute."""
    path = pathlib.Path(setting)
    return path if path.is_absolute() else BACKEND_DIR / path


def _row(table: Table, row: dict[str, Any], age: timedelta) -> dict[str, Any]:
    unknown = set(row) - set(table.c.keys())
    if unknown:
        raise ValueError(f"{table.name}.json: unknown columns {sorted(unknown)}")
    out = {}
    for key, value in row.items():
        if isinstance(value, str) and isinstance(table.c[key].type, UTCDateTime | DateTime):
            value = datetime.fromisoformat(value) + age
        out[key] = value
    return out


def read_mock_data(directory: pathlib.Path) -> Rows:
    """Every `<table>.json` in `directory`, as rows ready to insert.

    The demo's dates are relative to when it was exported, so they move on by the whole days since then. A request
    sent yesterday in the demo is still one sent yesterday when the files are a month old.
    """
    if not directory.is_dir():
        raise FileNotFoundError(f"{directory} doesn't exist. Create it with `npm run export:mock-data` in frontend/.")
    exported = directory / EXPORTED_AT
    age = timedelta()
    if exported.is_file():
        age = timedelta(days=max(0, (utcnow() - datetime.fromisoformat(json.loads(exported.read_text()))).days))
    tables: Rows = {}
    for table in metadata.sorted_tables:
        path = directory / f"{table.name}.json"
        rows = [_row(table, row, age) for row in json.loads(path.read_text())] if path.is_file() else []
        if rows:
            tables[table.name] = rows
    return tables


def insert_rows(connection: Connection, tables: Rows) -> None:
    """Parents before children."""
    for table in metadata.sorted_tables:
        rows = tables.get(table.name)
        if not rows:
            continue
        connection.execute(table.insert(), rows)
        if connection.dialect.name == "postgresql" and "id" in table.c:
            # Explicit ids were inserted, so move the id sequence past them. SQLite does this itself.
            connection.execute(
                text(f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), (SELECT MAX(id) FROM {table.name}))")
            )


def load_mock_data(engine: Engine, directory: pathlib.Path) -> Rows:
    """Insert the mock data in one transaction, and return it. Inserts nothing into a database that already has users."""
    tables = read_mock_data(directory)
    with engine.begin() as connection:
        if connection.execute(select(func.count()).select_from(metadata.tables["users"])).scalar_one():
            return {}
        insert_rows(connection, tables)
    return tables


def summary(tables: Rows) -> str:
    return ", ".join(f"{len(rows)} {table}" for table, rows in tables.items()) or "no rows"


def unlisted_admins(tables: Rows, settings: Settings) -> list[str]:
    """The demo's admins who can't use the admin pages, because they aren't in ADMIN_EMAILS."""
    emails = [user["email"] for user in tables.get("users", []) if user["role"] == "ADMIN"]
    return [email for email in emails if email not in settings.admin_emails]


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
    tables = load_mock_data(engine, directory)
    logger.warning(
        "USE_MOCK_DATA: serving the mock data in %s (%s). PostgreSQL isn't used; changes last until restart.",
        directory,
        summary(tables),
    )
    if admins := unlisted_admins(tables, settings):
        logger.warning("Add %s to ADMIN_EMAILS, or they can't use the admin pages.", ", ".join(admins))
    return engine
