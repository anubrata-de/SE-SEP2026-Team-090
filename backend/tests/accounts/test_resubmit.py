from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.accounts.router import resubmit_verification
from app.errors import ApiError
from app.modules.accounts.constants import VerificationStatus
from app.modules.accounts.models import User
from tests.helpers import (
    ADMIN_EMAIL,
    STUDENT_EMAIL,
    STUDENT_FORM,
    FakeGoogle,
    create_tag,
    sign_in,
    sign_up_mentor,
    sign_up_student,
)

RESUBMIT = "/api/v1/me/resubmit-verification"
REASON = "The roll number and level don't match an enrolled student."


def _admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    admin = browser()
    assert sign_in(admin, google, ADMIN_EMAIL).status_code == 200
    return admin


def _reject(admin: TestClient, user_id: int) -> None:
    assert admin.post(f"/api/v1/admin/users/{user_id}/reject", json={"reason": REASON}).status_code == 204


def _fill_in(student: TestClient, admin: TestClient) -> None:
    """A pathway and a domain, which put the student in the verification queue."""
    tag_ids = [create_tag(admin, "PATHWAY", "Job")["id"], create_tag(admin, "DOMAIN", "Data science")["id"]]
    form = {**STUDENT_FORM, "summary": "", "tag_ids": tag_ids}
    assert student.put("/api/v1/me/student-profile", json=form).status_code == 200


def _expect_conflict(client: TestClient, code: str) -> None:
    response = client.post(RESUBMIT, json={})
    assert response.status_code == 409, response.text
    assert response.json()["code"] == code


def test_rejected_student_resubmits_after_a_saved_profile_edit(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    admin = _admin(browser, google)
    _fill_in(student, admin)
    _reject(admin, me["id"])

    edited = student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"}).json()
    # The edit alone doesn't change the status; it only makes resubmitting possible.
    assert edited["verification_status"] == "REJECTED"
    assert edited["can_resubmit"] is True

    response = student.post(RESUBMIT, json={})
    assert response.status_code == 200
    body = response.json()
    assert body["verification_status"] == "PENDING"
    assert body["rejection_reason"] is None
    assert body["can_resubmit"] is False
    assert student.get("/api/v1/me").json() == body

    queue = admin.get("/api/v1/admin/verification-queue").json()
    item = next(item for item in queue if item["user"]["id"] == me["id"])
    assert item["resubmitted"] is True
    assert item["user"]["name"] == "Asha Rao Kumar"
    assert admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204


def test_rejected_mentor_can_resubmit(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    mentor = browser()
    me = sign_up_mentor(mentor, google)
    _reject(_admin(browser, google), me["id"])
    mentor.patch("/api/v1/me", json={"name": "Jane Doe"})
    assert mentor.post(RESUBMIT, json={}).json()["verification_status"] == "PENDING"


def test_resubmitting_without_an_edit_is_refused(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    _reject(_admin(browser, google), me["id"])

    _expect_conflict(student, "NO_EDIT_SINCE_REJECTION")
    # Saving the same name isn't an edit either.
    student.patch("/api/v1/me", json={"name": me["name"]})
    _expect_conflict(student, "NO_EDIT_SINCE_REJECTION")

    unchanged = student.get("/api/v1/me").json()
    assert unchanged["verification_status"] == "REJECTED"
    assert unchanged["rejection_reason"] == REASON


def test_an_edit_saved_before_the_rejection_does_not_count(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})
    _reject(_admin(browser, google), me["id"])
    _expect_conflict(student, "NO_EDIT_SINCE_REJECTION")


def test_pending_and_verified_accounts_cannot_resubmit(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    _expect_conflict(student, "INVALID_TRANSITION")  # PENDING

    _admin(browser, google).post(f"/api/v1/admin/users/{me['id']}/verify", json={})
    _expect_conflict(student, "INVALID_TRANSITION")  # VERIFIED


def test_resubmitting_twice_is_refused(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    _reject(_admin(browser, google), me["id"])
    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})
    assert student.post(RESUBMIT, json={}).status_code == 200
    _expect_conflict(student, "INVALID_TRANSITION")


def test_admins_and_guests_cannot_resubmit(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    admin = _admin(browser, google)
    response = admin.post(RESUBMIT, json={})
    assert response.status_code == 403
    assert response.json()["code"] == "FORBIDDEN"

    guest = browser().post(RESUBMIT, json={})
    assert guest.status_code == 401
    assert guest.json()["code"] == "UNAUTHENTICATED"


def test_the_transition_is_decided_by_the_stored_state(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    """An admin verifying the account after this request loaded it must win: no stale REJECTED → PENDING."""
    student = browser()
    me = sign_up_student(student, google)
    _reject(_admin(browser, google), me["id"])
    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})

    with app.state.session_factory() as request_db, app.state.session_factory() as admin_db:
        stale = request_db.scalar(select(User).where(User.email == STUDENT_EMAIL))
        assert stale.verification_status == VerificationStatus.REJECTED

        admin_db.get(User, me["id"]).verification_status = VerificationStatus.VERIFIED
        admin_db.commit()

        with pytest.raises(ApiError) as caught:
            resubmit_verification(user=stale, db=request_db)
        assert caught.value.code == "INVALID_TRANSITION"

    assert student.get("/api/v1/me").json()["verification_status"] == "VERIFIED"
