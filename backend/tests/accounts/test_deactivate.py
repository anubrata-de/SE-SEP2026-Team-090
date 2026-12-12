"""POST /me/deactivate: ACTIVE → DEACTIVATED by the user (PRODUCT.md §3, R10)."""

from collections.abc import Callable

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.audit.models import AuditLog
from tests.helpers import MENTOR_EMAIL, STUDENT_EMAIL, FakeGoogle, sign_in, sign_in_admin, sign_up_mentor, sign_up_student

DEACTIVATE = "/api/v1/me/deactivate"


def test_student_deactivates_is_logged_out_and_cannot_sign_in_again(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    client = browser()
    me = sign_up_student(client, google)

    assert client.post(DEACTIVATE, json={}).status_code == 204
    assert client.get("/api/v1/me").json()["code"] == "UNAUTHENTICATED"

    again = sign_in(browser(), google, STUDENT_EMAIL)
    assert again.status_code == 403
    assert again.json()["code"] == "ACCOUNT_DEACTIVATED"

    with app.state.session_factory() as db:
        row = db.scalars(select(AuditLog).where(AuditLog.action == "DEACTIVATE")).one()
    assert (row.actor_id, row.entity_id, row.from_status, row.to_status) == (me["id"], me["id"], "ACTIVE", "DEACTIVATED")


def test_mentor_can_deactivate(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    client = browser()
    sign_up_mentor(client, google)
    assert client.post(DEACTIVATE, json={}).status_code == 204
    assert sign_in(browser(), google, MENTOR_EMAIL).json()["code"] == "ACCOUNT_DEACTIVATED"


def test_admins_cannot_deactivate_themselves(client: TestClient, google: FakeGoogle) -> None:
    sign_in_admin(client, google)
    response = client.post(DEACTIVATE, json={})
    assert response.status_code == 403
    assert response.json()["code"] == "FORBIDDEN"
    assert client.get("/api/v1/me").status_code == 200


def test_deactivating_needs_a_session(client: TestClient) -> None:
    response = client.post(DEACTIVATE, json={})
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHENTICATED"
