from sqlalchemy import Engine, inspect

from app.db.registry import metadata
from app.db.schema import SCHEMA_FILE, render


def test_schema_sql_is_up_to_date() -> None:
    assert SCHEMA_FILE.read_text() == render(), "app/db/schema.sql is stale. Run: python -m app.db.schema"


def test_the_database_has_every_table_and_the_audit_trigger(database: Engine) -> None:
    inspector = inspect(database)
    assert set(inspector.get_table_names()) == set(metadata.tables)
    with database.connect() as connection:
        triggers = connection.exec_driver_sql(
            "SELECT tgname FROM pg_trigger WHERE tgrelid = 'audit_log'::regclass AND NOT tgisinternal"
        ).scalars()
        assert list(triggers) == ["audit_log_append_only"]
