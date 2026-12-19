"""`python -m app.seed`: the demo people in PostgreSQL, next to real Google accounts."""

import json
import pathlib
from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.common.clock import utcnow
from app.config import Settings
from app.seed import seed
from tests.helpers import make_settings, sign_in
from tests.test_mock_data import MENTOR, STUDENT, _user, write_demo
from tests.world import World


@pytest.fixture
def settings(tmp_path: pathlib.Path) -> Settings:
    """The test database, and a demo of an admin, Meera, Aarav and his pending request to her."""
    write_demo(tmp_path)
    audit = {"id": 1, "actor_id": 3, "entity_type": "MENTORING_REQUEST", "entity_id": 1, "action": "CREATE", "to_status": "PENDING"}
    (tmp_path / "audit_log.json").write_text(json.dumps([{**audit, "created_at": "2026-09-01T09:00:00.000Z"}]))
    notice = {"id": 1, "user_id": 2, "type": "MENTORSHIP_CHANGED", "title": "News", "body": "", "link": "/mentorships/1"}
    (tmp_path / "notifications.json").write_text(json.dumps([{**notice, "created_at": "2026-09-01T09:00:00.000Z"}]))
    return make_settings(mock_data_dir=str(tmp_path))


@pytest.fixture
def started(browser: Callable[[], TestClient]) -> None:
    """The app has started, on an empty database."""
    browser()


def _make_room_for_the_demo_admin(world: World) -> None:
    """The world's admin has the same address as the demo's."""
    world.set_user(1, email="another.admin@study.iitm.ac.in")


def _as_demo(world: World, email: str) -> TestClient:
    """Signs in as the dev sign-in would."""
    client = world.browser()
    response = sign_in(client, world.google, email, sub=f"dev|{email}")
    assert response.json()["status"] == "LOGGED_IN", response.text
    return client


def test_the_demo_is_added_next_to_a_real_account(world: World, settings: Settings) -> None:
    renamed = world.admin.patch(f"/api/v1/admin/tags/{world.tags['Research']}", json={"name": "higher STUDIES"})
    assert renamed.status_code == 200
    mine, my_id = world.student(tags=["Job", "Data science"])
    before = mine.get("/api/v1/me").json()
    _make_room_for_the_demo_admin(world)

    added = seed(settings)
    assert {name: len(rows) for name, rows in added.items()} == {
        "tags": 0,  # "Higher studies" is already there, whatever its capitals.
        "users": 3,
        "audit_log": 1,
        "mentor_profiles": 1,
        "mentoring_requests": 1,
        "notifications": 1,
        "profile_tags": 2,
        "student_profiles": 1,
    }
    assert mine.get("/api/v1/me").json() == before  # Still signed in, and unchanged.

    # Everything in the demo still points at the right rows, under new ids.
    aarav, meera = _as_demo(world, STUDENT), _as_demo(world, MENTOR)
    [request] = aarav.get("/api/v1/requests").json()
    assert (request["mentor"]["name"], request["decision"]["id"]) == ("Meera Iyer", world.tags["Research"])
    assert request["id"] > my_id
    [news] = [n for n in meera.get("/api/v1/me/notifications").json() if n["type"] == "MENTORSHIP_CHANGED"]
    assert news["link"] == f"/mentorships/{request['id']}"  # Every id moved up by the same amount.
    assert [row["entity_id"] for row in added["audit_log"]] == [request["id"]]

    # New rows get free ids, and the real account can deal with the demo people.
    [meera_card] = mine.get("/api/v1/mentors", params={"q": "Meera"}).json()["items"]
    sent = world.sent(mine, meera_card["id"])
    assert meera.post(f"/api/v1/requests/{sent['id']}/accept", json={}).status_code == 200


def test_the_demo_is_never_added_twice(started: None, settings: Settings) -> None:
    seed(settings)
    with pytest.raises(ValueError, match="3 of the demo accounts are already there, such as mentoring.admin@"):
        seed(settings)


def _write(settings: Settings, **tables: list[dict]) -> None:
    """Adds rows to the demo's files."""
    for name, rows in tables.items():
        path = pathlib.Path(settings.mock_data_dir) / f"{name}.json"
        path.write_text(json.dumps((json.loads(path.read_text()) if path.is_file() else []) + rows))


def test_new_people_are_added_to_a_demo_thats_already_there(world: World, settings: Settings) -> None:
    """The demo gains Zoya, with a finished session with Meera. Nothing already there changes, Aarav's edits included."""
    _make_room_for_the_demo_admin(world)
    seed(settings)
    aarav, meera = _as_demo(world, STUDENT), _as_demo(world, MENTOR)
    assert aarav.patch("/api/v1/me", json={"name": "Aarav S"}).status_code == 200
    requests = aarav.get("/api/v1/requests").json()

    then, zoya = "2026-09-02T09:00:00.000Z", "24f2000950@ds.study.iitm.ac.in"
    audit = {"actor_id": 1, "to_status": "X", "created_at": then}
    _write(
        settings,
        users=[{**_user(4, zoya, "Zoya Rahman", "STUDENT")}],
        tags=[{"id": 2, "type": "SKILL", "name": "Carpentry", "active": True}, {"id": 3, "type": "SKILL", "name": "Unused", "active": True}],
        student_profiles=[{"user_id": 4, "level": "DEGREE", "expected_graduation": "2027", "summary": "", "is_hidden": False}],
        profile_tags=[{"user_id": 4, "tag_id": 1}, {"user_id": 4, "tag_id": 2}],
        mentoring_requests=[{
            "id": 2, "student_id": 4, "mentor_id": 2, "decision_tag_id": 1, "already_tried": "Talked to two seniors.",
            "question": "How should I plan the last two terms around applying abroad?", "mode": "ONGOING", "status": "ACCEPTED",
            "created_at": then, "expires_at": "2099-01-01T00:00:00.000Z", "decided_at": then, "reminders_sent": 0,
        }],
        mentorships=[{
            "id": 1, "request_id": 2, "student_id": 4, "mentor_id": 2, "mode": "ONGOING", "status": "ACTIVE", "started_at": then,
            "last_activity_at": then,
        }],
        sessions=[{
            "id": 1, "mentorship_id": 1, "scheduled_at": then, "duration_min": 45, "agenda": "Plan", "shared_notes": "", "status": "MISSED",
            "proposed_by_id": 2, "confirmed_at": then, "created_at": then,
        }],
        session_misses=[{"session_id": 1, "missed_by": "MENTOR"}],
        audit_log=[{**audit, "id": 2, "entity_type": "SESSION", "entity_id": 1, "action": "MISSED"},
                   {**audit, "id": 3, "entity_type": "MENTORING_REQUEST", "entity_id": 1, "action": "NOT HERS"}],
    )  # fmt: skip

    added = seed(settings, new_people=True)
    assert {name: len(rows) for name, rows in added.items()} == {
        "tags": 1,  # Not the one nobody new uses.
        "users": 1, "student_profiles": 1, "profile_tags": 2, "mentoring_requests": 1, "mentorships": 1, "sessions": 1,
        "session_misses": 1, "audit_log": 1,
    }  # fmt: skip

    # Her mentor is the Meera who was already there, and everything of hers has the new ids.
    [mentorship] = _as_demo(world, zoya).get("/api/v1/mentorships").json()
    assert mentorship["id"] in {m["id"] for m in meera.get("/api/v1/mentorships").json()}
    [session] = _as_demo(world, zoya).get(f"/api/v1/mentorships/{mentorship['id']}/sessions").json()
    assert (session["status"], session["missed_by"]) == ("MISSED", "MENTOR")
    assert [row["entity_id"] for row in added["audit_log"]] == [session["id"]]

    assert aarav.get("/api/v1/me").json()["name"] == "Aarav S"
    assert aarav.get("/api/v1/requests").json() == requests
    assert all(not rows for rows in seed(settings, new_people=True).values())  # Nobody's missing now.


def test_in_an_empty_database_the_ids_stay_the_same(started: None, settings: Settings) -> None:
    added = seed(settings)
    assert [user["id"] for user in added["users"]] == [1, 2, 3]
    assert added["notifications"][0]["link"] == "/mentorships/1"


def test_reset_starts_the_demo_again_and_keeps_real_accounts(world: World, settings: Settings) -> None:
    mine, my_id = world.student(tags=["Job", "Data science"])
    _make_room_for_the_demo_admin(world)
    seed(settings)
    aarav, meera = _as_demo(world, STUDENT), _as_demo(world, MENTOR)
    [request] = aarav.get("/api/v1/requests").json()
    assert meera.post(f"/api/v1/requests/{request['id']}/accept", json={}).status_code == 200
    [meera_card] = mine.get("/api/v1/mentors", params={"q": "Meera"}).json()["items"]
    world.sent(mine, meera_card["id"])
    profile = mine.get("/api/v1/me/student-profile").json()

    added = seed(settings, reset=True)
    me = mine.get("/api/v1/me").json()  # The same account, so the session still works.
    assert (me["id"], me["verification_status"]) == (my_id, "VERIFIED")
    assert mine.get("/api/v1/me/student-profile").json() == profile
    assert mine.get("/api/v1/requests").json() == []
    assert [r["status"] for r in _as_demo(world, STUDENT).get("/api/v1/requests").json()] == ["PENDING"]
    assert [tag["name"] for tag in added["tags"]] == ["Higher studies"]
    assert {tag["name"] for tag in mine.get("/api/v1/tags").json()} == {"Job", "Data science", "Higher studies"}


def test_a_failed_reset_changes_nothing(world: World, settings: Settings) -> None:
    """The real account has one of the demo addresses, so the demo can't be added."""
    mine, my_id = world.student()
    world.set_user(my_id, email=STUDENT)
    with pytest.raises(ValueError, match="already there"):
        seed(settings, reset=True)
    assert {tag["name"] for tag in mine.get("/api/v1/tags").json()} >= {"Research", "Finance"}


def test_the_dates_move_on_with_the_export(started: None, settings: Settings) -> None:
    exported = utcnow() - timedelta(days=30, hours=5)
    (pathlib.Path(settings.mock_data_dir) / "exported_at.json").write_text(json.dumps(exported.isoformat()))
    [request] = seed(settings)["mentoring_requests"]
    assert request["created_at"].isoformat() == "2026-10-01T09:00:00+00:00"  # 30 whole days, so the same time of day.


def test_refusals(settings: Settings, tmp_path: pathlib.Path) -> None:
    production = make_settings(
        app_env="production", secret_key="x" * 40, session_https_only=True, google_client_id="client", mock_data_dir=str(tmp_path)
    )
    with pytest.raises(ValueError, match="local development"):
        seed(production)
    with pytest.raises(FileNotFoundError, match="export:mock-data"):
        seed(make_settings(mock_data_dir=str(tmp_path / "missing")))
