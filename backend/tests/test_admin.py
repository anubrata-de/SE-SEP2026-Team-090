from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.helpers import ADMIN_EMAIL, FakeGoogle, sign_in, sign_up_mentor, sign_up_student


def test_admin_sees_the_queue_and_verifies_a_student(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    sign_up_mentor(browser(), google)

    admin = browser()
    sign_in(admin, google, ADMIN_EMAIL)

    queue = admin.get("/api/v1/admin/verification-queue").json()
    assert [item["user"]["role"] for item in queue] == ["STUDENT", "MENTOR"]
    first = queue[0]
    assert first["user"] == {"id": me["id"], "name": "Asha Rao", "role": "STUDENT", "avatar_url": me["avatar_url"]}
    assert "email" not in first["user"]  # R7: contact details never leave the server.
    assert first["details"] == ["Diploma level", "Graduating 2027"]

    students_only = admin.get("/api/v1/admin/verification-queue", params={"role": "STUDENT"}).json()
    assert len(students_only) == 1

    assert admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
    assert student.get("/api/v1/me").json()["verification_status"] == "VERIFIED"

    again = admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={})
    assert again.status_code == 409
    assert again.json()["code"] == "INVALID_TRANSITION"


def test_admin_rejects_with_a_reason(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    admin = browser()
    sign_in(admin, google, ADMIN_EMAIL)

    too_short = admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "no"})
    assert too_short.status_code == 400

    response = admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "Name doesn't match records."})
    assert response.status_code == 204
    me_now = student.get("/api/v1/me").json()
    assert me_now["verification_status"] == "REJECTED"
    assert me_now["rejection_reason"] == "Name doesn't match records."
    assert me_now["can_resubmit"] is False

    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})
    assert student.get("/api/v1/me").json()["can_resubmit"] is True


def test_students_and_mentors_cannot_use_admin_routes(client: TestClient, google: FakeGoogle) -> None:
    me = sign_up_student(client, google)
    assert client.get("/api/v1/admin/verification-queue").status_code == 403
    response = client.post(f"/api/v1/admin/users/{me['id']}/verify", json={})
    assert response.status_code == 403
    assert response.json()["code"] == "FORBIDDEN"


def test_admin_routes_need_a_session(client: TestClient) -> None:
    response = client.get("/api/v1/admin/verification-queue")
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHENTICATED"


def test_unknown_user_is_not_found(client: TestClient, google: FakeGoogle) -> None:
    sign_in(client, google, ADMIN_EMAIL)
    response = client.post("/api/v1/admin/users/9999/verify", json={})
    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"
