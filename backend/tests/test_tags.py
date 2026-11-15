from collections.abc import Callable

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.audit.models import AuditLog
from tests.helpers import FakeGoogle, create_tag, expect_error, sign_in_admin, sign_up_student

TAGS = "/api/v1/tags"
ADMIN_TAGS = "/api/v1/admin/tags"


def _admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    admin = browser()
    sign_in_admin(admin, google)
    return admin


def _tag_audit(app: FastAPI) -> list[tuple]:
    with app.state.session_factory() as db:
        rows = db.scalars(select(AuditLog).where(AuditLog.entity_type == "TAG").order_by(AuditLog.id))
        return [(row.entity_id, row.action, row.from_status, row.to_status) for row in rows]


def test_admins_create_tags_and_signed_in_users_see_the_active_ones(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    admin = _admin(browser, google)
    job = create_tag(admin, "PATHWAY", "Job")
    research = create_tag(admin, "PATHWAY", "research")
    data = create_tag(admin, "DOMAIN", "Data science")
    assert job == {"id": job["id"], "type": "PATHWAY", "name": "Job", "active": True}

    student = browser()
    sign_up_student(student, google)  # Still PENDING: tags are needed to fill in a profile before verification.
    assert [t["name"] for t in student.get(TAGS).json()] == ["Data science", "Job", "research"]
    assert [t["id"] for t in student.get(TAGS, params={"type": "PATHWAY"}).json()] == [job["id"], research["id"]]

    assert _tag_audit(app) == [
        (job["id"], "CREATE", None, "ACTIVE"),
        (research["id"], "CREATE", None, "ACTIVE"),
        (data["id"], "CREATE", None, "ACTIVE"),
    ]


def test_names_are_unique_within_a_type_ignoring_case(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    admin = _admin(browser, google)
    create_tag(admin, "PATHWAY", "Job")
    expect_error(admin.post(ADMIN_TAGS, json={"type": "PATHWAY", "name": "  job "}), 409, "TAG_EXISTS")
    create_tag(admin, "SKILL", "Job")  # Another type may use the name.

    startup = create_tag(admin, "PATHWAY", "Startup")
    expect_error(admin.patch(f"{ADMIN_TAGS}/{startup['id']}", json={"name": "JOB"}), 409, "TAG_EXISTS")


def test_rename_and_switch_off_and_on(app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    admin = _admin(browser, google)
    tag = create_tag(admin, "PATHWAY", "Job")
    create_tag(admin, "DOMAIN", "Analytics")

    renamed = admin.patch(f"{ADMIN_TAGS}/{tag['id']}", json={"name": "Jobs"}).json()
    assert renamed["name"] == "Jobs"
    off = admin.patch(f"{ADMIN_TAGS}/{tag['id']}", json={"active": False}).json()
    assert off["active"] is False

    assert [t["name"] for t in admin.get(TAGS).json()] == ["Analytics"]
    every = admin.get(ADMIN_TAGS).json()  # By type, then name, inactive ones included.
    assert [(t["type"], t["name"], t["active"]) for t in every] == [("DOMAIN", "Analytics", True), ("PATHWAY", "Jobs", False)]

    admin.patch(f"{ADMIN_TAGS}/{tag['id']}", json={"active": True})
    admin.patch(f"{ADMIN_TAGS}/{tag['id']}", json={"name": "Jobs", "active": True})  # No change, so no audit row.
    assert [row[1:] for row in _tag_audit(app) if row[0] == tag["id"]] == [
        ("CREATE", None, "ACTIVE"),
        ("RENAME", "Job", "Jobs"),
        ("DEACTIVATE", "ACTIVE", "INACTIVE"),
        ("ACTIVATE", "INACTIVE", "ACTIVE"),
    ]


def test_tags_need_a_type_and_a_name_of_2_to_40_characters(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    admin = _admin(browser, google)
    expect_error(admin.post(ADMIN_TAGS, json={"type": "PATHWAY", "name": "J"}), 400, "VALIDATION", "name")
    expect_error(admin.post(ADMIN_TAGS, json={"type": "PATHWAY", "name": "x" * 41}), 400, "VALIDATION", "name")
    expect_error(admin.post(ADMIN_TAGS, json={"type": "TOPIC", "name": "Jobs"}), 400, "VALIDATION", "type")
    expect_error(admin.patch(f"{ADMIN_TAGS}/9999", json={"name": "Jobs"}), 404, "NOT_FOUND")


def test_only_admins_manage_tags_and_guests_see_none(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    tag = create_tag(_admin(browser, google), "PATHWAY", "Job")
    student = browser()
    sign_up_student(student, google)
    expect_error(student.get(ADMIN_TAGS), 403, "FORBIDDEN")
    expect_error(student.post(ADMIN_TAGS, json={"type": "PATHWAY", "name": "Startup"}), 403, "FORBIDDEN")
    expect_error(student.patch(f"{ADMIN_TAGS}/{tag['id']}", json={"active": False}), 403, "FORBIDDEN")
    expect_error(browser().get(TAGS), 401, "UNAUTHENTICATED")
