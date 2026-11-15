from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.helpers import OTHER_STUDENT_EMAIL, FakeGoogle, sign_in_admin, sign_up_mentor, sign_up_student

NOTIFICATIONS = "/api/v1/me/notifications"


def _admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    admin = browser()
    sign_in_admin(admin, google)
    return admin


def _summary(client: TestClient) -> list[tuple]:
    return [(n["type"], n["title"], n["body"], n["link"]) for n in client.get(NOTIFICATIONS).json()]


def test_verified_users_are_told_what_they_can_do_now(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student, mentor = browser(), browser()
    student_id = sign_up_student(student, google)["id"]
    mentor_id = sign_up_mentor(mentor, google)["id"]
    admin = _admin(browser, google)
    admin.post(f"/api/v1/admin/users/{student_id}/verify", json={})
    admin.post(f"/api/v1/admin/users/{mentor_id}/verify", json={})

    assert _summary(student) == [
        ("ACCOUNT_VERIFIED", "Your account is verified", "You can now send mentoring requests.", "/mentors")
    ]
    assert _summary(mentor) == [
        ("ACCOUNT_VERIFIED", "Your account is verified", "Students can now find you and send requests.", "/mentor")
    ]
    item = student.get(NOTIFICATIONS).json()[0]
    assert set(item) == {"id", "type", "title", "body", "link", "created_at", "read_at"}
    assert item["read_at"] is None


def test_rejected_users_see_the_reason(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    _admin(browser, google).post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "Wrong level chosen."})
    assert _summary(student) == [
        (
            "ACCOUNT_REJECTED",
            "Your account wasn't verified",
            "Reason: Wrong level chosen. Edit your profile and resubmit.",
            "/pending",
        )
    ]


def test_newest_first_and_marking_read(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    admin = _admin(browser, google)
    admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "Wrong level chosen."})
    student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"})
    student.post("/api/v1/me/resubmit-verification", json={})
    admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={})

    newest, oldest = student.get(NOTIFICATIONS).json()
    assert (newest["type"], oldest["type"]) == ("ACCOUNT_VERIFIED", "ACCOUNT_REJECTED")

    assert student.post(f"{NOTIFICATIONS}/{oldest['id']}/read", json={}).status_code == 204
    read = {n["id"]: n["read_at"] for n in student.get(NOTIFICATIONS).json()}
    assert read[oldest["id"]] is not None
    assert read[newest["id"]] is None

    # Marking it again keeps the first read time.
    student.post(f"{NOTIFICATIONS}/{oldest['id']}/read", json={})
    assert {n["id"]: n["read_at"] for n in student.get(NOTIFICATIONS).json()}[oldest["id"]] == read[oldest["id"]]

    assert student.post(f"{NOTIFICATIONS}/read-all", json={}).status_code == 204
    assert all(n["read_at"] is not None for n in student.get(NOTIFICATIONS).json())


def test_users_only_see_and_mark_their_own(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    owner, other = browser(), browser()
    me = sign_up_student(owner, google)
    sign_up_student(other, google, OTHER_STUDENT_EMAIL)
    _admin(browser, google).post(f"/api/v1/admin/users/{me['id']}/verify", json={})
    notification_id = owner.get(NOTIFICATIONS).json()[0]["id"]

    assert other.get(NOTIFICATIONS).json() == []
    response = other.post(f"{NOTIFICATIONS}/{notification_id}/read", json={})
    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"
    other.post(f"{NOTIFICATIONS}/read-all", json={})
    assert owner.get(NOTIFICATIONS).json()[0]["read_at"] is None


def test_notifications_need_a_session(client: TestClient) -> None:
    for response in (
        client.get(NOTIFICATIONS),
        client.post(f"{NOTIFICATIONS}/1/read", json={}),
        client.post(f"{NOTIFICATIONS}/read-all", json={}),
    ):
        assert response.status_code == 401
        assert response.json()["code"] == "UNAUTHENTICATED"
