"""GET and PUT /admin/settings: the rule values (R14, D-09)."""

from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.audit.models import AuditLog
from app.modules.profiles.models import MentorProfile
from app.modules.rules.constants import DEFAULT_RULES
from app.modules.rules.models import RuleSetting
from tests.helpers import FakeGoogle, expect_error, sign_in_admin, sign_up_mentor, sign_up_student

SETTINGS = "/api/v1/admin/settings"


@pytest.fixture
def admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    client = browser()
    sign_in_admin(client, google)
    return client


def _setting_audit(app: FastAPI) -> list[tuple]:
    with app.state.session_factory() as db:
        rows = db.scalars(select(AuditLog).where(AuditLog.entity_type == "SETTING").order_by(AuditLog.id))
        return [(row.entity_id, row.action, row.from_status, row.to_status) for row in rows]


def test_admins_read_the_defaults(admin: TestClient) -> None:
    assert admin.get(SETTINGS).json() == dict(DEFAULT_RULES)


def test_admins_change_some_rules_and_each_change_is_audited(app: FastAPI, admin: TestClient) -> None:
    saved = admin.put(SETTINGS, json={"pending_request_limit": 4, "max_capacity": 5, "stale_flag_days": 90})
    assert saved.status_code == 200, saved.text
    assert saved.json() == {**DEFAULT_RULES, "pending_request_limit": 4, "stale_flag_days": 90}
    assert admin.get(SETTINGS).json() == saved.json()

    admin.put(SETTINGS, json={"pending_request_limit": 2})
    assert _setting_audit(app) == [  # max_capacity didn't change, so it has no row.
        (0, "SET pending_request_limit", "3", "4"),
        (0, "SET stale_flag_days", "60", "90"),
        (0, "SET pending_request_limit", "4", "2"),
    ]


def test_new_values_apply_from_the_next_request(
    app: FastAPI, admin: TestClient, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    admin.put(SETTINGS, json={"default_capacity": 3})
    me = sign_up_mentor(browser(), google)
    with app.state.session_factory() as db:
        assert db.get(MentorProfile, me["id"]).capacity == 3


def test_admins_switch_student_auto_verify_on_and_off(app: FastAPI, admin: TestClient) -> None:
    assert admin.get(SETTINGS).json()["auto_verify_students"] is False

    on = admin.put(SETTINGS, json={"auto_verify_students": True})
    assert on.status_code == 200, on.text
    assert on.json() == {**DEFAULT_RULES, "auto_verify_students": True}
    assert admin.get(SETTINGS).json()["auto_verify_students"] is True

    admin.put(SETTINGS, json={"auto_verify_students": True})  # No change, so no audit row.
    assert admin.put(SETTINGS, json={"auto_verify_students": False}).json() == dict(DEFAULT_RULES)
    assert _setting_audit(app) == [
        (0, "SET auto_verify_students", "off", "on"),
        (0, "SET auto_verify_students", "on", "off"),
    ]
    with app.state.session_factory() as db:  # Off is the default, kept as no row.
        assert db.get(RuleSetting, "auto_verify_students") is None


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"max_capacity": 0}, "max_capacity"),
        ({"max_capacity": 1001}, "max_capacity"),
        ({"max_capacity": 2.5}, "max_capacity"),
        ({"max_capacity": "3"}, "max_capacity"),
        ({"question_min_chars": 600}, "question_min_chars"),
        ({"default_capacity": 6}, "default_capacity"),
        ({"reminder_first_day": 6}, "reminder_first_day"),
        ({"reminder_second_day": 7}, "reminder_first_day"),
        ({"inactivity_nudge_days": 60}, "inactivity_nudge_days"),
        ({"no_such_rule": 3}, "no_such_rule"),
        ({"auto_verify_students": 1}, "auto_verify_students"),
        ({"auto_verify_students": "true"}, "auto_verify_students"),
        ({"max_capacity": True}, "max_capacity"),
    ],
    ids=[
        "below-1",
        "above-1000",
        "fraction",
        "text",
        "min-question-not-below-max",
        "default-above-max-capacity",
        "reminders-out-of-order",
        "second-reminder-at-expiry",
        "nudge-not-before-stale",
        "unknown-rule",
        "switch-as-a-number",
        "switch-as-text",
        "number-as-a-switch",
    ],
)
def test_bad_values_are_refused_and_nothing_changes(app: FastAPI, admin: TestClient, body: dict, field: str) -> None:
    expect_error(admin.put(SETTINGS, json=body), 400, "VALIDATION", field)
    assert admin.get(SETTINGS).json() == dict(DEFAULT_RULES)
    assert _setting_audit(app) == []


def test_only_admins_see_or_change_the_rules(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    sign_up_student(student, google)
    expect_error(student.get(SETTINGS), 403, "FORBIDDEN")
    expect_error(student.put(SETTINGS, json={"max_capacity": 3}), 403, "FORBIDDEN")
    expect_error(browser().get(SETTINGS), 401, "UNAUTHENTICATED")
