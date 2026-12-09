"""E6: an admin hides a mentor from search and suggestions (R5). Who can be found is tested in tests/discovery."""

from app.common.clock import clock
from tests.helpers import expect_error
from tests.world import World

PROFILES = "/api/v1/admin/profiles"


def test_a_hidden_mentor_leaves_search_but_keeps_their_mentorships(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", tags=["Job"])
    student, _ = world.student(tags=["Job"])
    mentorship_id = world.mentorship(student, meera, meera_id)
    assert student.get("/api/v1/mentors").json()["total"] == 1

    clock.advance(minutes=1)
    assert world.admin.post(f"{PROFILES}/{meera_id}/hide", json={}).status_code == 204
    assert student.get("/api/v1/mentors").json()["total"] == 0
    assert student.post(f"/api/v1/mentorships/{mentorship_id}/messages", json={"body": "Hello"}).status_code == 201
    assert meera.get("/api/v1/me").json()["verification_status"] == "VERIFIED"

    assert world.admin.post(f"{PROFILES}/{meera_id}/unhide", json={}).status_code == 204
    assert student.get("/api/v1/mentors").json()["total"] == 1


def test_hiding_is_audited_once_per_change(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    admin_id = world.admin.get("/api/v1/me").json()["id"]
    before = len(world.audit("USER"))
    for action in ("unhide", "hide", "hide", "unhide"):
        assert world.admin.post(f"{PROFILES}/{meera_id}/{action}", json={}).status_code == 204
    assert world.audit("USER")[before:] == [
        (admin_id, meera_id, "HIDE", None, None, None),
        (admin_id, meera_id, "UNHIDE", None, None, None),
    ]


def test_only_mentors_can_be_hidden(world: World) -> None:
    _, student_id = world.student()
    for action in ("hide", "unhide"):
        expect_error(world.admin.post(f"{PROFILES}/{student_id}/{action}", json={}), 400, "VALIDATION", "user_id")
        expect_error(world.admin.post(f"{PROFILES}/9999/{action}", json={}), 404, "NOT_FOUND")
