from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.factory import create_app
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.auth import google as google_module
from tests.helpers import (
    ADMIN_EMAIL,
    AVATAR,
    MENTOR_EMAIL,
    MENTOR_FORM,
    STUDENT_EMAIL,
    STUDENT_FORM,
    FakeGoogle,
    make_settings,
    sign_in,
    sign_up_mentor,
    sign_up_student,
)


def test_student_signs_up_with_google_and_waits_for_verification(client: TestClient, google: FakeGoogle) -> None:
    started = sign_in(client, google, STUDENT_EMAIL, name="Asha Rao")
    assert started.status_code == 200
    body = started.json()
    assert body["status"] == "SIGNUP_REQUIRED"
    assert body["role"] == "STUDENT"
    assert body["email"] == STUDENT_EMAIL
    assert body["name"] == "Asha Rao"
    assert body["avatar_url"] == AVATAR
    # No account exists until the form is submitted.
    assert client.get("/api/v1/me").status_code == 401

    created = client.post(
        "/api/v1/auth/register",
        json={"google_signup_token": body["signup_token"], **STUDENT_FORM},
    )
    assert created.status_code == 201
    me = created.json()
    assert me["role"] == "STUDENT"
    assert me["verification_status"] == "PENDING"
    assert me["account_status"] == "ACTIVE"
    assert me["name"] == "Asha Rao"
    assert me["avatar_url"] == AVATAR
    assert me["created_at"].endswith("Z")

    assert client.get("/api/v1/me").json() == me


def test_logout_ends_the_session(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    assert client.post("/api/v1/auth/logout", json={}).status_code == 204
    assert client.get("/api/v1/me").status_code == 401


def test_returning_user_logs_in_and_gets_their_new_google_photo(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    me = sign_up_student(browser(), google)

    later = browser()
    response = sign_in(later, google, STUDENT_EMAIL, picture="https://lh3.googleusercontent.com/a/photo-2")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "LOGGED_IN"
    assert body["user"]["id"] == me["id"]
    assert body["user"]["avatar_url"] == "https://lh3.googleusercontent.com/a/photo-2"
    assert later.get("/api/v1/me").json()["id"] == me["id"]


def test_student_can_choose_the_display_name(client: TestClient, google: FakeGoogle) -> None:
    token = sign_in(client, google, STUDENT_EMAIL).json()["signup_token"]
    response = client.post(
        "/api/v1/auth/register",
        json={"google_signup_token": token, "name": "  Asha R.  ", **STUDENT_FORM},
    )
    assert response.json()["name"] == "Asha R."


def test_mentor_signs_up_with_a_name_based_iitm_email(client: TestClient, google: FakeGoogle) -> None:
    started = sign_in(client, google, MENTOR_EMAIL).json()
    assert started["role"] == "MENTOR"
    me = sign_up_mentor(client, google)
    assert me["role"] == "MENTOR"
    assert me["verification_status"] == "PENDING"


def test_mentor_must_confirm_they_graduated(client: TestClient, google: FakeGoogle) -> None:
    token = sign_in(client, google, MENTOR_EMAIL).json()["signup_token"]
    response = client.post(
        "/api/v1/auth/mentor-applications",
        json={"google_signup_token": token, **MENTOR_FORM, "confirms_graduate": False},
    )
    assert response.status_code == 400
    body = response.json()
    assert body["code"] == "VALIDATION"
    assert body["fields"]["confirms_graduate"] == "Only IITM BS graduates can mentor (D-10)."


def test_signup_token_only_works_for_its_role(client: TestClient, google: FakeGoogle) -> None:
    student_token = sign_in(client, google, STUDENT_EMAIL).json()["signup_token"]
    response = client.post(
        "/api/v1/auth/mentor-applications",
        json={"google_signup_token": student_token, **MENTOR_FORM},
    )
    assert response.status_code == 403
    assert response.json()["code"] == "EMAIL_NOT_ALLOWED"


def test_tampered_signup_token_is_refused(client: TestClient, google: FakeGoogle) -> None:
    token = sign_in(client, google, STUDENT_EMAIL).json()["signup_token"]
    response = client.post(
        "/api/v1/auth/register",
        json={"google_signup_token": token[:-2] + "xx", **STUDENT_FORM},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "SIGNUP_EXPIRED"


def test_expired_signup_token_is_refused(google: FakeGoogle) -> None:
    app = create_app(make_settings(signup_token_ttl_seconds=-1))
    app.state.google_verifier = google
    with TestClient(app) as client:
        token = sign_in(client, google, STUDENT_EMAIL).json()["signup_token"]
        response = client.post("/api/v1/auth/register", json={"google_signup_token": token, **STUDENT_FORM})
    assert response.status_code == 400
    assert response.json()["code"] == "SIGNUP_EXPIRED"


def test_signing_up_twice_is_refused(client: TestClient, google: FakeGoogle) -> None:
    token = sign_in(client, google, STUDENT_EMAIL).json()["signup_token"]
    form = {"google_signup_token": token, **STUDENT_FORM}
    assert client.post("/api/v1/auth/register", json=form).status_code == 201
    again = client.post("/api/v1/auth/register", json=form)
    assert again.status_code == 409
    assert again.json()["code"] == "EMAIL_TAKEN"


def test_personal_google_accounts_are_refused(client: TestClient, google: FakeGoogle) -> None:
    response = sign_in(client, google, "asha.rao@gmail.com", hd=None)
    assert response.status_code == 403
    assert response.json()["code"] == "EMAIL_NOT_ALLOWED"


def test_an_iitm_address_without_the_iitm_workspace_claim_is_refused(client: TestClient, google: FakeGoogle) -> None:
    # A consumer Google account created with an IITM address has no `hd` claim, so it isn't proof of ownership.
    response = sign_in(client, google, STUDENT_EMAIL, hd=None)
    assert response.status_code == 403
    assert response.json()["code"] == "EMAIL_NOT_ALLOWED"


def test_unverified_google_email_is_refused(client: TestClient, google: FakeGoogle) -> None:
    response = sign_in(client, google, STUDENT_EMAIL, verified=False)
    assert response.status_code == 403
    assert response.json()["code"] == "EMAIL_NOT_ALLOWED"


def test_invalid_google_credential_is_refused(client: TestClient) -> None:
    response = client.post("/api/v1/auth/google", json={"credential": "not-a-real-token"})
    assert response.status_code == 401
    assert response.json()["code"] == "GOOGLE_AUTH_FAILED"


def test_same_email_on_a_different_google_account_is_refused(
    browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    sign_up_student(browser(), google)
    response = sign_in(browser(), google, STUDENT_EMAIL, sub="a-different-google-account")
    assert response.status_code == 409
    assert response.json()["code"] == "EMAIL_TAKEN"


def test_suspended_user_cannot_sign_in_and_is_logged_out(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    client = browser()
    sign_up_student(client, google)
    with app.state.session_factory() as db:
        db.scalar(select(User).where(User.email == STUDENT_EMAIL)).account_status = AccountStatus.SUSPENDED
        db.commit()

    me = client.get("/api/v1/me")
    assert me.status_code == 401
    assert me.json()["code"] == "ACCOUNT_SUSPENDED"

    response = sign_in(browser(), google, STUDENT_EMAIL)
    assert response.status_code == 403
    assert response.json()["code"] == "ACCOUNT_SUSPENDED"


def test_listed_admin_is_created_and_verified_on_first_sign_in(client: TestClient, google: FakeGoogle) -> None:
    response = sign_in(client, google, ADMIN_EMAIL)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "LOGGED_IN"
    assert body["user"]["role"] == "ADMIN"
    assert body["user"]["verification_status"] == "VERIFIED"


def test_admin_removed_from_the_list_cannot_sign_in(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    admin = browser()
    sign_in(admin, google, ADMIN_EMAIL)
    app.state.settings.admin_emails = []

    assert admin.get("/api/v1/admin/verification-queue").status_code == 403
    response = sign_in(browser(), google, ADMIN_EMAIL)
    assert response.status_code == 403
    assert response.json()["code"] == "EMAIL_NOT_ALLOWED"


def test_update_my_name(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    response = client.patch("/api/v1/me", json={"name": "Asha Rao K"})
    assert response.status_code == 200
    assert response.json()["name"] == "Asha Rao K"

    too_short = client.patch("/api/v1/me", json={"name": "A"})
    assert too_short.status_code == 400
    assert too_short.json()["code"] == "VALIDATION"
    assert "name" in too_short.json()["fields"]


def test_dev_fake_google_signs_in_without_google(google: FakeGoogle) -> None:
    app = create_app(make_settings(google_client_id="", dev_fake_google=True))
    with TestClient(app) as client:
        response = client.post("/api/v1/auth/google", json={"credential": f"dev:{STUDENT_EMAIL}:Asha Rao"})
        assert response.status_code == 200
        assert response.json()["role"] == "STUDENT"
        assert response.json()["name"] == "Asha Rao"

        refused = client.post("/api/v1/auth/google", json={"credential": "dev:asha@gmail.com"})
        assert refused.status_code == 403


def test_dev_sign_in_and_real_google_together(monkeypatch: pytest.MonkeyPatch) -> None:
    """With DEV_FAKE_GOOGLE and a client ID, "dev:" skips Google and every other credential goes to Google."""
    sent_to_google: list[str] = []

    def google_checks(credential: str, _transport: object, audience: str, **_: object) -> dict[str, object]:
        sent_to_google.append(credential)
        if credential != "real-id-token" or audience != "client":
            raise ValueError("Wrong number of segments in token")
        return {"sub": "google-123", "email": STUDENT_EMAIL, "email_verified": True, "hd": "ds.study.iitm.ac.in", "name": "Asha Rao"}

    monkeypatch.setattr(google_module.id_token, "verify_oauth2_token", google_checks)
    app = create_app(make_settings(google_client_id="client", dev_fake_google=True))
    with TestClient(app) as client:
        made_up = client.post("/api/v1/auth/google", json={"credential": f"dev:{MENTOR_EMAIL}:Ravi Kumar"})
        assert made_up.status_code == 200
        assert made_up.json()["role"] == "MENTOR"
        assert sent_to_google == []

        real = client.post("/api/v1/auth/google", json={"credential": "real-id-token"})
        assert real.status_code == 200
        assert real.json()["role"] == "STUDENT"
        assert real.json()["email"] == STUDENT_EMAIL

        forged = client.post("/api/v1/auth/google", json={"credential": "not-a-token"})
        assert forged.status_code == 401
        assert forged.json()["message"] == "Google sign-in failed. Please try again."
        assert sent_to_google == ["real-id-token", "not-a-token"]


def test_dev_sign_in_cannot_take_over_an_account_made_with_google(monkeypatch: pytest.MonkeyPatch) -> None:
    def google_checks(credential: str, _transport: object, _audience: str, **_: object) -> dict[str, object]:
        return {"sub": "google-123", "email": STUDENT_EMAIL, "email_verified": True, "hd": "ds.study.iitm.ac.in"}

    monkeypatch.setattr(google_module.id_token, "verify_oauth2_token", google_checks)
    app = create_app(make_settings(google_client_id="client", dev_fake_google=True))
    with TestClient(app) as client:
        started = client.post("/api/v1/auth/google", json={"credential": "real-id-token"})
        registered = client.post("/api/v1/auth/register", json={"google_signup_token": started.json()["signup_token"], **STUDENT_FORM})
        assert registered.status_code == 201
        client.post("/api/v1/auth/logout")

        impostor = client.post("/api/v1/auth/google", json={"credential": f"dev:{STUDENT_EMAIL}"})
        assert impostor.status_code == 409
        assert impostor.json()["code"] == "EMAIL_TAKEN"
