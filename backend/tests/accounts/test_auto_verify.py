"""D-17: while the switch is on, a new student is verified once their profile is filled in.

Students already in the queue, students an admin rejected, and every mentor still wait for an admin.
"""

from fastapi.testclient import TestClient

from app.modules.accounts.constants import AUTO_VERIFY_REASON
from tests.helpers import OTHER_STUDENT_EMAIL, STUDENT_FORM
from tests.world import World

SETTINGS = "/api/v1/admin/settings"
QUEUE = "/api/v1/admin/verification-queue"


def _switch(world: World, on: bool) -> None:
    response = world.admin.put(SETTINGS, json={"auto_verify_students": on})
    assert response.status_code == 200, response.text


def _queued(world: World) -> list[int]:
    return [item["user"]["id"] for item in world.admin.get(QUEUE).json()]


def _save_tags(student: TestClient, world: World, *tags: str, summary: str = "") -> str:
    """Saves the profile with these tags and answers the account's verification status."""
    form = {**STUDENT_FORM, "summary": summary, "tag_ids": [world.tags[tag] for tag in tags]}
    response = student.put("/api/v1/me/student-profile", json=form)
    assert response.status_code == 200, response.text
    return student.get("/api/v1/me").json()["verification_status"]


def _verifications(world: World) -> list[tuple]:
    return [row for row in world.audit("USER") if row[2] == "VERIFY"]


def test_a_new_student_is_verified_once_their_profile_is_filled_in(world: World) -> None:
    _switch(world, True)
    student, student_id = world.student(verify=False)

    assert _save_tags(student, world, "Job", "Python") == "PENDING"  # A pathway alone isn't filled in.
    assert _save_tags(student, world, "Job", "Data science") == "VERIFIED"
    assert _queued(world) == []
    assert _verifications(world) == [(None, student_id, "VERIFY", "PENDING", "VERIFIED", AUTO_VERIFY_REASON)]

    notes = student.get("/api/v1/me/notifications").json()
    assert [(n["type"], n["title"], n["link"]) for n in notes] == [
        ("ACCOUNT_VERIFIED", "Your account is verified", "/mentors")
    ]


def test_students_wait_for_an_admin_while_the_switch_is_off(world: World) -> None:
    student, student_id = world.student(verify=False)
    assert _save_tags(student, world, "Job", "Data science") == "PENDING"
    assert _queued(world) == [student_id]
    assert _verifications(world) == []


def test_students_already_in_the_queue_keep_waiting_when_the_switch_goes_on(world: World) -> None:
    waiting, waiting_id = world.student(tags=["Job", "Data science"], verify=False)
    _switch(world, True)

    assert _save_tags(waiting, world, "Job", "Data science", summary="Still deciding.") == "PENDING"
    newcomer, newcomer_id = world.student(verify=False, email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    assert _save_tags(newcomer, world, "Research", "Finance") == "VERIFIED"

    assert _queued(world) == [waiting_id]
    assert [row[1] for row in _verifications(world)] == [newcomer_id]


def test_a_rejected_student_who_resubmits_waits_for_an_admin(world: World) -> None:
    student, student_id = world.student(tags=["Job", "Data science"], verify=False)
    rejected = world.admin.post(f"/api/v1/admin/users/{student_id}/reject", json={"reason": "Roll number mismatch."})
    assert rejected.status_code == 204
    _switch(world, True)

    assert student.patch("/api/v1/me", json={"name": "Asha Rao Kumar"}).status_code == 200
    assert student.post("/api/v1/me/resubmit-verification", json={}).status_code == 200
    # Emptied and filled in again: a first fill-in for a new student, but this one was rejected.
    assert _save_tags(student, world) == "PENDING"
    assert _save_tags(student, world, "Job", "Data science") == "PENDING"

    assert _queued(world) == [student_id]
    assert _verifications(world) == []


def test_mentors_always_wait_for_an_admin(world: World) -> None:
    _switch(world, True)
    mentor, mentor_id = world.mentor("Jane Doe", tags=["Job", "Finance"], verify=False)
    assert mentor.get("/api/v1/me").json()["verification_status"] == "PENDING"
    assert _queued(world) == [mentor_id]
    assert _verifications(world) == []
