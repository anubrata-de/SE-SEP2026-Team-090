"""R11: every status change writes one audit row, and nobody can change or delete one."""

from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.exc import DBAPIError

from app.modules.audit.models import AuditLog
from tests.helpers import FakeGoogle, sign_in_admin, sign_up_mentor, sign_up_student

REASON = "The roll number doesn't match an enrolled student."


def _audit(app: FastAPI) -> list[tuple]:
    with app.state.session_factory() as db:
        rows = db.scalars(select(AuditLog).order_by(AuditLog.id))
        return [
            (row.actor_id, row.entity_type, row.entity_id, row.action, row.from_status, row.to_status, row.reason)
            for row in rows
        ]


def test_sign_up_rejection_resubmission_and_verification_are_audited(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    admin = browser()
    admin_id = sign_in_admin(admin, google)["id"]

    admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": REASON})
    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})  # A profile edit isn't a status change.
    student.post("/api/v1/me/resubmit-verification", json={})
    admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={})

    assert _audit(app) == [
        (me["id"], "USER", me["id"], "REGISTER", None, "PENDING", None),
        (admin_id, "USER", admin_id, "REGISTER", None, "VERIFIED", "On the admin allowlist"),
        (admin_id, "USER", me["id"], "REJECT", "PENDING", "REJECTED", REASON),
        (me["id"], "USER", me["id"], "RESUBMIT", "REJECTED", "PENDING", None),
        (admin_id, "USER", me["id"], "VERIFY", "PENDING", "VERIFIED", None),
    ]


def test_mentor_applications_are_audited(app: FastAPI, client: TestClient, google: FakeGoogle) -> None:
    me = sign_up_mentor(client, google)
    assert _audit(app) == [(me["id"], "USER", me["id"], "REGISTER", None, "PENDING", None)]


def test_a_refused_change_writes_nothing(app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    me = sign_up_student(browser(), google)
    admin = browser()
    sign_in_admin(admin, google)
    assert admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
    assert admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 409
    assert admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": REASON}).status_code == 409

    actions = [row[3] for row in _audit(app) if row[2] == me["id"]]
    assert actions == ["REGISTER", "VERIFY"]


@pytest.mark.parametrize(
    "change",
    [update(AuditLog).values(action="EDITED"), delete(AuditLog)],
    ids=["update", "delete"],
)
def test_audit_rows_cannot_be_changed_or_deleted(
    app: FastAPI, client: TestClient, google: FakeGoogle, change: object
) -> None:
    sign_up_student(client, google)
    with app.state.session_factory() as db, pytest.raises(DBAPIError, match="append-only"):
        db.execute(change)  # type: ignore[call-overload]
    assert [row[3] for row in _audit(app)] == ["REGISTER"]
