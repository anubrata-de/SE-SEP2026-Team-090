"""E6: blocking someone. Messages and sessions under a block are tested with mentorships and sessions."""

from app.modules.accounts.models import User
from app.modules.safety import service as safety_service
from app.modules.safety.models import Block
from tests.helpers import OTHER_STUDENT_EMAIL, Meanwhile, expect_error
from tests.world import World

BLOCKS = "/api/v1/blocks"


def _blocks(world: World) -> list[tuple[int, int]]:
    with world.app.state.session_factory() as db:
        return sorted((block.blocker_id, block.blocked_id) for block in db.query(Block))


def test_a_block_stops_requests_and_suggestions_whoever_made_it(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", tags=["Job"])
    ravi, ravi_id = world.mentor("Ravi Kumar", tags=["Job"])
    student, student_id = world.student(tags=["Job"])
    other, _ = world.student(tags=["Job"], email=OTHER_STUDENT_EMAIL, name="Nina Shah")
    world.block(student, meera_id)
    world.block(ravi, student_id)

    assert student.get("/api/v1/mentors/suggestions").json() == []
    for mentor_id in (meera_id, ravi_id):
        assert student.get(f"/api/v1/mentors/{mentor_id}").json()["request_eligibility"] == {
            "allowed": False,
            "code": "BLOCKED",
            "message": "You can't send a request to this mentor.",  # It doesn't say who blocked whom.
        }
        expect_error(world.request(student, mentor_id), 409, "BLOCKED")
    assert len(student.get("/api/v1/mentors").json()["items"]) == 2  # They still appear in search.

    assert len(other.get("/api/v1/mentors/suggestions").json()) == 2  # Nobody else is affected.
    assert world.request(other, meera_id).status_code == 201


def test_unblocking_lifts_only_your_own_block(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    thread = f"/api/v1/mentorships/{mentorship_id}/messages"
    world.block(student, meera_id)
    world.block(meera, student_id)

    assert student.delete(f"{BLOCKS}/{meera_id}").status_code == 204
    assert student.get(f"/api/v1/mentorships/{mentorship_id}").json()["blocked_by_me"] is False
    expect_error(student.post(thread, json={"body": "Hello?"}), 409, "BLOCKED")  # Meera's block is still on.
    assert meera.delete(f"{BLOCKS}/{student_id}").status_code == 204
    assert student.post(thread, json={"body": "Hello?"}).status_code == 201
    assert student.delete(f"{BLOCKS}/{meera_id}").status_code == 204  # Nothing to remove is fine.


def test_blocking_twice_changes_nothing_and_nobody_is_told(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    before = len(meera.get("/api/v1/me/notifications").json())
    world.block(student, meera_id)
    world.block(student, meera_id)
    assert _blocks(world) == [(student_id, meera_id)]
    assert len(meera.get("/api/v1/me/notifications").json()) == before


def test_only_another_student_or_mentor_can_be_blocked(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    admin_id = world.admin.get("/api/v1/me").json()["id"]
    for user_id in (student_id, admin_id):
        expect_error(student.post(f"{BLOCKS}/{user_id}", json={}), 400, "VALIDATION", "user_id")
    expect_error(student.post(f"{BLOCKS}/9999", json={}), 404, "NOT_FOUND")
    expect_error(world.admin.post(f"{BLOCKS}/{meera_id}", json={}), 403, "FORBIDDEN")
    expect_error(world.admin.delete(f"{BLOCKS}/{meera_id}"), 403, "FORBIDDEN")
    expect_error(world.browser().post(f"{BLOCKS}/{meera_id}", json={}), 401, "UNAUTHENTICATED")
    assert _blocks(world) == []


def test_the_same_block_sent_twice_at_once_is_saved_once(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    _, student_id = world.student()
    factory = world.app.state.session_factory
    with factory() as db:
        db.add(Block(blocker_id=student_id, blocked_id=meera_id))
        db.flush()  # The first one is saved but not yet committed.
        again = Meanwhile(factory, lambda other: safety_service.block(other, other.get(User, student_id), meera_id))
        assert again.is_waiting()
        db.commit()
        again.finish()
    assert again.error is None
    assert _blocks(world) == [(student_id, meera_id)]
