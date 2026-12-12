"""E6: an admin suspends, reinstates and ends mentorships (PRODUCT.md §3 "Mentorship"), seeing only counts (R9, D-12)."""

import pytest
from fastapi.testclient import TestClient

from app.common.clock import clock
from app.common.locks import get_for_update
from app.errors import ApiError
from app.modules.accounts.models import User
from app.modules.mentorships import service as mentorships_service
from app.modules.mentorships.constants import MentorshipStatus
from app.modules.mentorships.models import Mentorship
from app.modules.profiles.models import MentorProfile
from app.modules.requests import service as requests_service
from tests.helpers import OTHER_STUDENT_EMAIL, THIRD_STUDENT_EMAIL, Meanwhile, expect_error
from tests.world import World

ADMIN_MENTORSHIPS = "/api/v1/admin/mentorships"
MENTORSHIPS = "/api/v1/mentorships"
END_REASON = "Ended by an admin after a safety report"


def _act(client: TestClient, mentorship_id: int, action: str):  # type: ignore[no-untyped-def]
    return client.post(f"{ADMIN_MENTORSHIPS}/{mentorship_id}/{action}", json={"reason": END_REASON} if action == "end" else {})


def _news(client: TestClient) -> list[tuple]:
    notes = client.get("/api/v1/me/notifications").json()
    return [(n["title"], n["link"]) for n in notes if n["type"] == "MENTORSHIP_CHANGED"]


def _admin_id(world: World) -> int:
    return world.admin.get("/api/v1/me").json()["id"]


def test_suspending_and_reinstating_for_a_report(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    page = f"{MENTORSHIPS}/{mentorship_id}"
    student.post(f"{page}/messages", json={"body": "A private message"})
    waiting = world.proposed(student, mentorship_id)
    world.reported(student, meera_id, mentorship_id=mentorship_id)

    suspended = _act(world.admin, mentorship_id, "suspend")
    assert suspended.status_code == 200
    assert suspended.json() == {"mentorship_status": "SUSPENDED", "agreed_session_count": 0}  # Nothing else (D-12).
    expect_error(student.post(f"{page}/messages", json={"body": "Hello?"}), 409, "THREAD_CLOSED")
    expect_error(meera.post(f"/api/v1/sessions/{waiting}/confirm", json={}), 409, "NOT_ACTIVE")
    assert meera.get("/api/v1/me/mentor-profile").json()["places_used"] == 0

    clock.advance(days=40)
    assert _act(world.admin, mentorship_id, "reinstate").json() == {"mentorship_status": "ACTIVE", "agreed_session_count": 0}
    assert student.post(f"{page}/messages", json={"body": "Hello?"}).status_code == 201
    assert student.get(page).json()["pending_proposals"] == 1  # Proposals are kept.
    assert meera.get("/api/v1/me/mentor-profile").json()["places_used"] == 1

    for client in (student, meera):
        assert _news(client) == [
            ("Your mentorship is active again", f"/mentorships/{mentorship_id}"),
            ("Your mentorship is suspended while an admin reviews a report", f"/mentorships/{mentorship_id}"),
        ]
    assert world.audit("MENTORSHIP")[-2:] == [
        (_admin_id(world), mentorship_id, "SUSPEND", "ACTIVE", "SUSPENDED", "Open safety report"),
        (_admin_id(world), mentorship_id, "REINSTATE", "SUSPENDED", "ACTIVE", None),
    ]


def test_reinstating_counts_as_activity(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    world.reported(student, meera_id)
    _act(world.admin, mentorship_id, "suspend")
    clock.advance(days=70)
    _act(world.admin, mentorship_id, "reinstate")
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["is_stale"] is False
    assert [n["type"] for n in student.get("/api/v1/me/notifications").json()].count("INACTIVITY_NUDGE") == 0


def test_ending_tells_both_participants_why(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    world.reported(meera, student.get("/api/v1/me").json()["id"])
    _act(world.admin, mentorship_id, "suspend")
    for reason in ("no", "x" * 301, None):
        response = world.admin.post(f"{ADMIN_MENTORSHIPS}/{mentorship_id}/end", json={"reason": reason} if reason else {})
        expect_error(response, 400, "VALIDATION", "reason")

    assert _act(world.admin, mentorship_id, "end").json()["mentorship_status"] == "ENDED"
    for client in (student, meera):
        view = client.get(f"{MENTORSHIPS}/{mentorship_id}").json()
        assert (view["status"], view["end_reason"]) == ("ENDED", END_REASON)
        assert view["ended_at"] is not None
        assert _news(client)[0] == ("An admin ended your mentorship", f"/mentorships/{mentorship_id}")
    assert world.audit("MENTORSHIP")[-1] == (_admin_id(world), mentorship_id, "END", "SUSPENDED", "ENDED", END_REASON)


@pytest.mark.parametrize(
    ("action", "allowed"),
    [("suspend", {"ACTIVE", "PAUSED"}), ("reinstate", {"SUSPENDED"}), ("end", {"SUSPENDED"})],
)
def test_every_status_allows_only_the_listed_changes(world: World, action: str, allowed: set[str]) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    world.reported(student, meera_id)
    for status in MentorshipStatus:
        world.set_row(Mentorship, mentorship_id, status=status)
        before = world.audit("MENTORSHIP")
        response = _act(world.admin, mentorship_id, action)
        if status in allowed:
            assert response.status_code == 200, (status, response.text)
        else:
            expect_error(response, 409, "INVALID_TRANSITION")
            assert world.audit("MENTORSHIP") == before


def test_suspending_needs_an_open_report_or_a_suspended_participant(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    _, ravi_id = world.mentor("Ravi Kumar")
    student, student_id = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Nina Shah")
    mentorship_id = world.mentorship(student, meera, meera_id)

    def refused() -> None:
        expect_error(_act(world.admin, mentorship_id, "suspend"), 409, "INVALID_TRANSITION")

    refused()
    world.reported(student, ravi_id)  # About someone else.
    world.reported(other, meera_id)  # From someone else.
    refused()
    report_id = world.reported(meera, student_id)  # Between the two, though it doesn't name the mentorship.
    world.admin.post(f"/api/v1/admin/reports/{report_id}/resolve", json={"action": "NONE"})
    refused()  # No longer open.

    world.suspend(student_id)
    _act(world.admin, mentorship_id, "reinstate")
    assert _act(world.admin, mentorship_id, "suspend").status_code == 200  # The student is still suspended.
    assert world.audit("MENTORSHIP")[-1][5] == "A participant was suspended"


def test_reinstating_needs_a_free_place(world: World) -> None:
    """R3: a suspended mentorship frees its place, so someone else may have taken it."""
    meera, meera_id = world.mentor("Meera Iyer", capacity=1)
    asha, _ = world.student()
    nina, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Nina Shah")
    first = world.mentorship(asha, meera, meera_id)
    world.reported(asha, meera_id)
    _act(world.admin, first, "suspend")
    second = world.mentorship(nina, meera, meera_id)

    error = expect_error(_act(world.admin, first, "reinstate"), 409, "MENTOR_FULL")
    assert error["message"].startswith("Meera Iyer is at capacity (1 of 1)")
    assert asha.get(f"{MENTORSHIPS}/{first}").json()["status"] == "SUSPENDED"
    assert world.audit("MENTORSHIP")[-1][1:3] == (second, "CREATE")  # The refusal wrote nothing.

    nina.post(f"{MENTORSHIPS}/{second}/complete", json={})
    assert _act(world.admin, first, "reinstate").status_code == 200


def test_reinstating_keeps_to_the_students_ongoing_limit(world: World) -> None:
    """R4: the same for the student's ongoing mentorships. A one-off call doesn't count."""
    student, _ = world.student()
    mentors = [world.mentor(name) for name in ("Meera Iyer", "Ravi Kumar", "Vikram Rao", "Sana Kapoor")]
    ongoing = world.mentorship(student, *mentors[0], mode="ONGOING")
    one_off = world.mentorship(student, *mentors[1])
    for (_, mentor_id), mentorship_id in zip(mentors, (ongoing, one_off), strict=False):
        world.reported(student, mentor_id)
        assert _act(world.admin, mentorship_id, "suspend").status_code == 200
    for mentor in mentors[2:]:
        world.mentorship(student, *mentor, mode="ONGOING")

    expect_error(_act(world.admin, ongoing, "reinstate"), 409, "ONGOING_LIMIT")
    assert student.get(f"{MENTORSHIPS}/{ongoing}").json()["status"] == "SUSPENDED"
    assert _act(world.admin, one_off, "reinstate").status_code == 200


def test_only_admins_and_only_real_mentorships(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    world.reported(student, meera_id)
    for action in ("suspend", "reinstate", "end"):
        for client in (student, meera):
            expect_error(_act(client, mentorship_id, action), 403, "FORBIDDEN")
        expect_error(_act(world.admin, 9999, action), 404, "NOT_FOUND")


def test_reinstating_and_accepting_at_once_never_go_over_capacity(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", capacity=1)
    asha, _ = world.student()
    nina, _ = world.student(email=THIRD_STUDENT_EMAIL, name="Nina Shah")
    suspended = world.mentorship(asha, meera, meera_id)
    world.reported(asha, meera_id)
    _act(world.admin, suspended, "suspend")
    request_id = world.sent(nina, meera_id)["id"]
    admin_id = _admin_id(world)

    factory = world.app.state.session_factory
    with factory() as db:
        get_for_update(db, MentorProfile, meera_id)  # The accept has started.
        reinstating = Meanwhile(
            factory, lambda other: mentorships_service.reinstate_as_admin(other, other.get(User, admin_id), suspended)
        )
        assert reinstating.is_waiting()
        requests_service.accept(db, db.get(User, meera_id), request_id)
        reinstating.finish()
    assert isinstance(reinstating.error, ApiError) and reinstating.error.code == "MENTOR_FULL"
    assert meera.get("/api/v1/me/mentor-profile").json()["places_used"] == 1
