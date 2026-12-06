from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.helpers import ADMIN_EMAIL, STUDENT_FORM, FakeGoogle, sign_in, sign_up_mentor, sign_up_student
from tests.world import World

QUEUE = "/api/v1/admin/verification-queue"


def _queued(admin: TestClient) -> list[int]:
    return [item["user"]["id"] for item in admin.get(QUEUE).json()]


def _save_tags(student: TestClient, world: World, *tags: str) -> dict:
    form = {**STUDENT_FORM, "summary": "", "tag_ids": [world.tags[tag] for tag in tags]}
    response = student.put("/api/v1/me/student-profile", json=form)
    assert response.status_code == 200, response.text
    return student.get("/api/v1/me").json()


def test_admin_sees_the_queue_and_verifies_a_student(world: World) -> None:
    student, student_id = world.student(tags=["Job", "Data science"], verify=False)
    me = student.get("/api/v1/me").json()
    assert me["id"] == student_id
    world.mentor("Jane Doe", tags=["Research", "Finance"], verify=False)
    admin = world.admin

    queue = admin.get(QUEUE).json()
    assert [item["user"]["role"] for item in queue] == ["STUDENT", "MENTOR"]
    first = queue[0]
    assert first["user"] == {"id": me["id"], "name": "Asha Rao", "role": "STUDENT", "avatar_url": me["avatar_url"]}
    assert "email" not in first["user"]  # R7: contact details never leave the server.
    assert first["details"] == ["Diploma level", "Graduating 2027"]

    students_only = admin.get(QUEUE, params={"role": "STUDENT"}).json()
    assert len(students_only) == 1

    assert admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
    assert student.get("/api/v1/me").json()["verification_status"] == "VERIFIED"

    again = admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={})
    assert again.status_code == 409
    assert again.json()["code"] == "INVALID_TRANSITION"


def test_a_new_account_waits_outside_the_queue_until_its_profile_is_filled_in(world: World) -> None:
    student, student_id = world.student(verify=False)
    me = student.get("/api/v1/me").json()
    assert me["verification_status"] == "PENDING"
    assert me["profile_complete"] is False
    assert _queued(world.admin) == []

    # Matching runs on a pathway and a domain, so one without the other isn't enough.
    assert _save_tags(student, world, "Job", "Python")["profile_complete"] is False
    assert _save_tags(student, world, "Data science", "Python")["profile_complete"] is False
    assert _queued(world.admin) == []

    assert _save_tags(student, world, "Job", "Data science")["profile_complete"] is True
    assert _queued(world.admin) == [student_id]

    # Taking the tags off again takes the account back out of the queue.
    assert _save_tags(student, world)["profile_complete"] is False
    assert _queued(world.admin) == []


def test_mentors_wait_for_a_filled_in_profile_too(world: World) -> None:
    waiting, _ = world.mentor("Jane Doe", verify=False)
    assert waiting.get("/api/v1/me").json()["profile_complete"] is False
    ready, ready_id = world.mentor("Ravi Kumar", tags=["Job", "Finance"], verify=False)
    assert ready.get("/api/v1/me").json()["profile_complete"] is True
    assert _queued(world.admin) == [ready_id]


def test_sign_up_answers_with_an_unfilled_profile(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    assert sign_up_student(browser(), google)["profile_complete"] is False
    assert sign_up_mentor(browser(), google)["profile_complete"] is False
    assert sign_in(browser(), google, ADMIN_EMAIL).json()["user"]["profile_complete"] is True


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
