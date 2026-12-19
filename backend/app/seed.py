"""Puts the demo people into the PostgreSQL database in DATABASE_URL. Local development only.

    (cd ../frontend && npm run export:mock-data)   # writes mock_data/ from the frontend's demo data
    python -m app.seed                             # adds the demo next to whatever is already there
    python -m app.seed --new-people                # adds demo people who aren't there yet, and changes nothing else
    python -m app.seed --reset                     # starts the demo again

Accounts made by signing in with Google for real are left alone, so you can use your own account with the demo
people. `--reset` empties the database first, but puts back those accounts with their profiles: the rest, such as
their requests and the audit log, is gone.

`--new-people` is for a database that already has the demo, when the demo has since gained people. It adds them with
what's theirs (their profiles, mentorships, sessions, messages...), and leaves every row already there as it is.
"""

import argparse
import re
import sys
from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy import Connection, func, select, text

from app.config import Settings, get_settings
from app.db import make_engine
from app.db.mock_data import Rows, insert_rows, mock_data_dir, read_mock_data, summary, unlisted_admins
from app.db.registry import metadata
from app.modules.audit.constants import AuditEntity

# How the dev sign-in identifies an account (app/modules/auth/google.py). Google's own ids are only digits.
DEV_SUB = "dev|"
PROFILE_TABLES = ("student_profiles", "mentor_profiles", "career_steps", "profile_tags")
# The table each audit entry's entity_id is an id in.
AUDITED_TABLES: Mapping[str, str] = {
    AuditEntity.USER: "users",
    AuditEntity.MENTORING_REQUEST: "mentoring_requests",
    AuditEntity.MENTORSHIP: "mentorships",
    AuditEntity.SESSION: "sessions",
    AuditEntity.REPORT: "reports",
}


def seed(settings: Settings, *, reset: bool = False, new_people: bool = False) -> Rows:
    """Adds the demo in one transaction and returns the rows added. Raises ValueError rather than add it twice.
    With `new_people`, adds only the demo people whose address isn't there yet, with what's theirs."""
    if settings.app_env == "production":
        raise ValueError("The demo data is for local development, not APP_ENV=production.")
    demo = read_mock_data(mock_data_dir(settings.mock_data_dir))
    engine = make_engine(settings.database_url)
    try:
        metadata.create_all(engine)
        with engine.begin() as connection:
            if reset:
                _empty_but_keep_google_accounts(connection)
            users = metadata.tables["users"]
            emails = [user["email"] for user in demo["users"]]
            taken = {
                email: user_id
                for user_id, email in connection.execute(
                    select(users.c.id, users.c.email).where(users.c.email.in_(emails)).order_by(users.c.id)
                )
            }
            already = {user["id"]: taken[user["email"]] for user in demo["users"] if user["email"] in taken}
            if taken and not new_people:
                raise ValueError(
                    f"{len(taken)} of the demo accounts are already there, such as {next(iter(taken))}. "
                    "Use --reset to start the demo again, or --new-people to add only the missing ones."
                )
            added = _renumbered(connection, _only_new(demo, already) if already else demo, already)
            insert_rows(connection, added)
        return added
    finally:
        engine.dispose()


def _empty_but_keep_google_accounts(connection: Connection) -> None:
    users, tags = metadata.tables["users"], metadata.tables["tags"]
    kept: Rows = {"users": _rows(connection, users.select().where(users.c.google_sub.not_like(f"{DEV_SUB}%")))}
    ids = {user["id"] for user in kept["users"]}
    for name in PROFILE_TABLES:
        table = metadata.tables[name]
        kept[name] = _rows(connection, table.select().where(table.c.user_id.in_(ids)))
    kept["tags"] = _rows(connection, tags.select().where(tags.c.id.in_({row["tag_id"] for row in kept["profile_tags"]})))
    for user in kept["users"]:
        if user["verified_by_id"] not in ids:
            user["verified_by_id"] = None  # A demo admin, who's about to go.
    kept["users"].sort(key=lambda user: user["verified_by_id"] is not None)  # Admins before the people they verified.

    tables = ", ".join(table.name for table in metadata.sorted_tables)
    connection.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    insert_rows(connection, kept)


def _rows(connection: Connection, query: Any) -> list[dict[str, Any]]:
    return [dict(row) for row in connection.execute(query).mappings()]


def _only_new(demo: Rows, already: Mapping[int, int]) -> Rows:
    """The demo people who aren't `already` there, and the rows that point at one of them or at a row of theirs:
    a new student's mentorship, and then its sessions. Of the tags, only the ones those rows use."""
    kept: dict[str, set[Any]] = {"users": {user["id"] for user in demo["users"]} - already.keys()}
    rows: Rows = {"users": [user for user in demo["users"] if user["id"] in kept["users"]]}
    used_tags: set[int] = set()
    # Parents before children, and the audit log after everything it can be about.
    for table in sorted(metadata.sorted_tables, key=lambda table: table.name == "audit_log"):
        if table.name in ("tags", "users") or table.name not in demo:
            continue
        points_at = {column.name: key.column.table.name for column in table.c for key in column.foreign_keys}
        theirs = [
            row
            for row in demo[table.name]
            if any(row.get(column) in kept.get(parent, ()) for column, parent in points_at.items())
            or (table.name == "audit_log" and row["entity_id"] in kept.get(AUDITED_TABLES.get(row["entity_type"], ""), ()))
        ]
        kept[table.name] = {row["id"] for row in theirs if "id" in row}
        used_tags |= {row[column] for column, parent in points_at.items() if parent == "tags" for row in theirs}
        if theirs:
            rows[table.name] = theirs
    return {"tags": [tag for tag in demo.get("tags", []) if tag["id"] in used_tags], **rows}


def _renumbered(connection: Connection, demo: Rows, already: Mapping[int, int]) -> Rows:
    """The demo's rows with ids that are free in this database. In an empty one, they stay as they are.

    Every id moves up by the same amount, so whatever points at a row still does. A tag that's already there, by type
    and name, is used instead of adding it again, and so is a person `already` there (demo id to id here).
    """
    start = _highest_id(connection)
    tags = metadata.tables["tags"]
    there = {(tag.type, tag.name.lower()): tag.id for tag in connection.execute(select(tags))}
    tag_ids = {tag["id"]: there.get((tag["type"], tag["name"].lower()), tag["id"] + start) for tag in demo.get("tags", [])}

    def moved(name: str, row: dict[str, Any]) -> dict[str, Any]:
        row = dict(row)
        for column in metadata.tables[name].c:
            if row.get(column.name) is None:
                continue
            points_at = {key.column.table.name for key in column.foreign_keys} or ({name} if column.name == "id" else set())
            if "tags" in points_at:
                row[column.name] = tag_ids[row[column.name]]
            elif "users" in points_at and row[column.name] in already:
                row[column.name] = already[row[column.name]]
            elif points_at:
                row[column.name] += start
        if name == "audit_log" and row["entity_type"] != AuditEntity.SETTING:
            is_tag = row["entity_type"] == AuditEntity.TAG
            row["entity_id"] = tag_ids[row["entity_id"]] if is_tag else row["entity_id"] + start
        if name == "notifications" and row.get("link"):
            row["link"] = re.sub(r"/(\d+)$", lambda found: f"/{int(found[1]) + start}", row["link"])
        return row

    rows = {name: [moved(name, row) for row in demo_rows] for name, demo_rows in demo.items()}
    rows["tags"] = [tag for tag in rows.get("tags", []) if tag["id"] not in there.values()]
    return rows


def _highest_id(connection: Connection) -> int:
    return max(connection.scalar(select(func.max(table.c.id))) or 0 for table in metadata.sorted_tables if "id" in table.c)


def main(arguments: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    how = parser.add_mutually_exclusive_group()
    how.add_argument("--reset", action="store_true", help="empty the database first, keeping real Google accounts")
    how.add_argument("--new-people", action="store_true", help="add only the demo people who aren't there yet")
    args = parser.parse_args(arguments)
    settings = get_settings()
    try:
        added = seed(settings, reset=args.reset, new_people=args.new_people)
    except (FileNotFoundError, ValueError) as exc:
        sys.exit(str(exc))
    print(f"Added {summary(added)}.")
    if admins := unlisted_admins(added, settings):
        print(f"Add {', '.join(admins)} to ADMIN_EMAILS in .env, or they can't use the admin pages.")


if __name__ == "__main__":
    main()
