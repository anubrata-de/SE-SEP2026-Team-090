"""E5: the mentorship lifecycle (PRODUCT.md §3), the message thread, what an admin sees, and the inactivity nudge."""

from threading import Thread

import pytest
from fastapi.testclient import TestClient

from app.common.clock import clock
from app.modules.accounts import service as accounts_service
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.discovery import links
from app.modules.mentorships import service as mentorships_service
from app.modules.mentorships.constants import MentorshipStatus
from app.modules.mentorships.models import Mentorship
from tests.helpers import AVATAR, OTHER_STUDENT_EMAIL, expect_error
from tests.world import World

MENTORSHIPS = "/api/v1/mentorships"


def _notes(client: TestClient, kind: str) -> list[tuple]:
    return [(n["title"], n["body"], n["link"]) for n in client.get("/api/v1/me/notifications").json() if n["type"] == kind]


def _act(client: TestClient, mentorship_id: int, action: str):  # type: ignore[no-untyped-def]
    body = {"reason": "We covered everything."} if action == "end" else {}
    return client.post(f"{MENTORSHIPS}/{mentorship_id}/{action}", json=body)


def _say(client: TestClient, mentorship_id: int, body: str):  # type: ignore[no-untyped-def]
    return client.post(f"{MENTORSHIPS}/{mentorship_id}/messages", json={"body": body})


# ---- Reading -----------------------------------------------------------------------------


def test_both_participants_see_a_new_mentorship(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")

    view = student.get(f"{MENTORSHIPS}/{mentorship_id}").json()
    assert view["student"] == {"id": student_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR}
    assert view["mentor"] == {"id": meera_id, "name": "Meera Iyer", "role": "MENTOR", "avatar_url": AVATAR}
    assert (view["mode"], view["status"], view["decision"]["name"]) == ("ONGOING", "ACTIVE", "Job")
    assert (view["ended_at"], view["end_reason"], view["next_session"]) == (None, None, None)
    assert (view["agreed_session_count"], view["pending_proposals"]) == (0, 0)
    assert (view["one_off_used"], view["blocked_by_me"], view["is_stale"]) == (False, False, False)
    assert meera.get(f"{MENTORSHIPS}/{mentorship_id}").json() == view
    assert student.get(MENTORSHIPS).json() == [view] == meera.get(MENTORSHIPS).json()


def test_the_list_puts_open_mentorships_first_then_latest_activity(world: World) -> None:
    student, _ = world.student()
    ids = {}
    # Newest activity last, so only the status order can put the older ones first.
    for status in ("ACTIVE", "PAUSED", "SUSPENDED", "COMPLETED", "ENDED"):
        for name in ("Old", "New"):
            mentor, mentor_id = world.mentor(f"{status.title()} {name}")
            ids[status, name] = world.mentorship(student, mentor, mentor_id)
            world.set_row(Mentorship, ids[status, name], status=MentorshipStatus(status))
            clock.advance(minutes=1)

    in_order = [(status, name) for status in ("ACTIVE", "PAUSED", "SUSPENDED", "COMPLETED", "ENDED") for name in ("New", "Old")]
    assert [m["id"] for m in student.get(MENTORSHIPS).json()] == [ids[key] for key in in_order]
    paused = student.get(MENTORSHIPS, params={"status": "PAUSED"}).json()
    assert [m["id"] for m in paused] == [ids["PAUSED", "New"], ids["PAUSED", "Old"]]
    expect_error(student.get(MENTORSHIPS, params={"status": "LOST"}), 400, "VALIDATION", "status")


def test_nobody_else_can_tell_a_mentorship_exists(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    other_mentor, _ = world.mentor("Vikram Rao")
    student, _ = world.student()
    other_student, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    mentorship_id = world.mentorship(student, meera, meera_id)
    path = f"{MENTORSHIPS}/{mentorship_id}"

    for outsider in (other_mentor, other_student):
        expect_error(outsider.get(path), 404, "NOT_FOUND")
        expect_error(outsider.get(f"{path}/messages"), 404, "NOT_FOUND")
        expect_error(_say(outsider, mentorship_id, "Hello"), 404, "NOT_FOUND")
        for action in ("pause", "resume", "complete", "end"):
            expect_error(_act(outsider, mentorship_id, action), 404, "NOT_FOUND")
        assert outsider.get(MENTORSHIPS).json() == []
        # The same answer as for a mentorship that doesn't exist.
        assert outsider.get(path).json() == outsider.get(f"{MENTORSHIPS}/9999").json()
    expect_error(world.browser().get(path), 401, "UNAUTHENTICATED")
    assert student.get(path).json()["status"] == "ACTIVE"


def test_an_admin_sees_only_the_status_and_the_agreed_session_count(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    _say(student, mentorship_id, "A private worry about my grades")
    agreed = world.proposed(student, mentorship_id, agenda="A private agenda", meet_link="https://meet.example/private")
    assert meera.post(f"/api/v1/sessions/{agreed}/confirm", json={}).status_code == 200
    world.proposed(student, mentorship_id)  # Not agreed, so not counted (R15).

    path = f"{MENTORSHIPS}/{mentorship_id}"
    assert world.admin.get(path).json() == {"mentorship_status": "ACTIVE", "agreed_session_count": 1}  # R9, D-12
    expect_error(world.admin.get(f"{MENTORSHIPS}/9999"), 404, "NOT_FOUND")
    expect_error(world.admin.get(MENTORSHIPS), 403, "FORBIDDEN")
    expect_error(world.admin.get(f"{path}/messages"), 403, "FORBIDDEN")
    expect_error(world.admin.get(f"{path}/sessions"), 403, "FORBIDDEN")
    expect_error(_say(world.admin, mentorship_id, "Hello"), 403, "FORBIDDEN")
    expect_error(_act(world.admin, mentorship_id, "pause"), 403, "FORBIDDEN")


def test_no_response_carries_an_email(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    _say(meera, mentorship_id, "Welcome")
    world.proposed(meera, mentorship_id)
    for path in (MENTORSHIPS, f"{MENTORSHIPS}/{mentorship_id}", f"{MENTORSHIPS}/{mentorship_id}/messages", f"{MENTORSHIPS}/{mentorship_id}/sessions"):
        for client in (student, meera):
            assert "@" not in client.get(path).text  # R7


# ---- The lifecycle (R13) -------------------------------------------------------------------

# PRODUCT.md §3: what a participant may do from each status. Everything else is refused.
ALLOWED = {
    ("ACTIVE", "pause"): "PAUSED",
    ("PAUSED", "resume"): "ACTIVE",
    ("ACTIVE", "complete"): "COMPLETED",
    ("PAUSED", "complete"): "COMPLETED",
    ("ACTIVE", "end"): "ENDED",
    ("PAUSED", "end"): "ENDED",
}
NEWS = {
    "pause": "paused your mentorship",
    "resume": "resumed your mentorship",
    "complete": "marked your mentorship complete",
    "end": "ended your mentorship",
}


@pytest.mark.parametrize("action", ["pause", "resume", "complete", "end"])
def test_every_status_allows_only_the_listed_changes(world: World, action: str) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")
    mentorship_id = world.mentorship(student, meera, meera_id)
    actors = [(student, student_id, "Asha Rao", meera), (meera, meera_id, "Meera Iyer", student)]

    for status in MentorshipStatus:
        for actor, actor_id, name, other in actors:  # Either participant may do it.
            world.set_row(Mentorship, mentorship_id, status=status, ended_at=None, end_reason=None)
            rows, told = len(world.audit("MENTORSHIP")), len(_notes(other, "MENTORSHIP_CHANGED"))
            response = _act(actor, mentorship_id, action)
            target = ALLOWED.get((status, action))
            if target is None:
                expect_error(response, 409, "INVALID_TRANSITION")
                assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["status"] == status
                assert len(world.audit("MENTORSHIP")) == rows
                assert len(_notes(other, "MENTORSHIP_CHANGED")) == told
                continue
            assert response.status_code == 200, response.text
            view = response.json()
            reason = "We covered everything." if action == "end" else None
            assert (view["status"], view["end_reason"]) == (target, reason)
            assert (view["ended_at"] is not None) == (target in ("COMPLETED", "ENDED"))
            assert world.audit("MENTORSHIP")[rows:] == [(actor_id, mentorship_id, action.upper(), status, target, reason)]
            assert _notes(other, "MENTORSHIP_CHANGED")[0] == (f"{name} {NEWS[action]}", "", f"/mentorships/{mentorship_id}")


@pytest.mark.parametrize("reason", [None, "", "  no  ", "x" * 301])
def test_ending_needs_a_reason(world: World, reason: str | None) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    body = {} if reason is None else {"reason": reason}
    expect_error(student.post(f"{MENTORSHIPS}/{mentorship_id}/end", json=body), 400, "VALIDATION", "reason")
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["status"] == "ACTIVE"


def test_a_paused_mentorship_keeps_its_place_and_a_finished_one_frees_it(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", capacity=1)
    student, _ = world.student()
    waiting, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    mentorship_id = world.mentorship(student, meera, meera_id)

    _act(student, mentorship_id, "pause")
    assert meera.get("/api/v1/me/mentor-profile").json()["places_used"] == 1  # R3
    expect_error(world.request(waiting, meera_id), 409, "MENTOR_FULL")
    _act(student, mentorship_id, "complete")
    assert meera.get("/api/v1/me/mentor-profile").json()["places_used"] == 0
    assert world.request(waiting, meera_id).status_code == 201
    assert world.request(student, meera_id).status_code == 201  # To start again, the student sends a new request.


# ---- Messages (US-06) -----------------------------------------------------------------------


def test_participants_talk_in_a_thread(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")
    mentorship_id = world.mentorship(student, meera, meera_id)
    started = student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["last_activity_at"]

    first = _say(student, mentorship_id, "  Hello, and thank you!  ")
    assert first.status_code == 201, first.text
    assert first.json()["body"] == "Hello, and thank you!"
    assert first.json()["sender"] == {"id": student_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR}
    long = "A long answer. " * 20
    second = _say(meera, mentorship_id, long)

    thread = student.get(f"{MENTORSHIPS}/{mentorship_id}/messages").json()
    assert thread == [first.json(), second.json()] == meera.get(f"{MENTORSHIPS}/{mentorship_id}/messages").json()
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["last_activity_at"] > started  # R12

    link = f"/mentorships/{mentorship_id}"
    assert _notes(meera, "NEW_MESSAGE") == [("New message from Asha Rao", "Hello, and thank you!", link)]
    [(title, preview, _)] = _notes(student, "NEW_MESSAGE")
    assert title == "New message from Meera Iyer"
    assert len(preview) <= 80 and preview.endswith("…") and long.startswith(preview[:-1])


@pytest.mark.parametrize("body", ["", "   ", "x" * 2001])
def test_a_message_needs_1_to_2000_characters(world: World, body: str) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    expect_error(_say(student, mentorship_id, body), 400, "VALIDATION", "body")
    assert _say(student, mentorship_id, "x" * 2000).status_code == 201


def test_the_thread_closes_with_the_mentorship_but_stays_readable(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    _say(student, mentorship_id, "Hello")

    for status, open_ in [("PAUSED", True), ("SUSPENDED", False), ("COMPLETED", False), ("ENDED", False)]:
        world.set_row(Mentorship, mentorship_id, status=MentorshipStatus(status))
        response = _say(meera, mentorship_id, f"While {status}")
        if open_:
            assert response.status_code == 201
        else:
            expect_error(response, 409, "THREAD_CLOSED")
        assert [m["body"] for m in student.get(f"{MENTORSHIPS}/{mentorship_id}/messages").json()] == ["Hello", "While PAUSED"]


def test_a_block_stops_messages_both_ways(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    """Blocks arrive in phase 5. Until then this stands in for the table."""
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    blocks = {student_id: frozenset({meera_id})}
    monkeypatch.setattr(links, "blocked_by", lambda db, user_id: blocks.get(user_id, frozenset()))

    expect_error(_say(student, mentorship_id, "Hello"), 409, "BLOCKED")
    expect_error(_say(meera, mentorship_id, "Hello"), 409, "BLOCKED")
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["blocked_by_me"] is True
    assert meera.get(f"{MENTORSHIPS}/{mentorship_id}").json()["blocked_by_me"] is False  # Only the blocker is told.


# ---- Quiet mentorships (R12, D-08) ------------------------------------------------------------


def test_a_quiet_mentorship_nudges_both_once_and_is_never_ended(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    nudge = ("Your mentorship has been quiet for a while", "Send a message or propose a session to keep it going.", f"/mentorships/{mentorship_id}")

    clock.advance(days=29, hours=23)
    assert _notes(student, "INACTIVITY_NUDGE") == []
    clock.advance(hours=2)
    for client in (student, meera, student):  # Reading again doesn't send it again.
        assert _notes(client, "INACTIVITY_NUDGE") == [nudge]

    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["is_stale"] is False
    clock.advance(days=30)
    view = student.get(f"{MENTORSHIPS}/{mentorship_id}").json()
    assert (view["is_stale"], view["status"]) == (True, "ACTIVE")

    _say(student, mentorship_id, "Sorry, exams!")  # Activity clears the flag and re-arms the nudge.
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["is_stale"] is False
    clock.advance(days=31)
    assert len(_notes(meera, "INACTIVITY_NUDGE")) == 2


def test_only_open_mentorships_are_nudged_after_the_current_setting(world: World) -> None:
    student, _ = world.student()
    links_ = {}
    for status in MentorshipStatus:
        mentor, mentor_id = world.mentor(f"Mentor {status.title()}")
        links_[status] = world.mentorship(student, mentor, mentor_id)
        world.set_row(Mentorship, links_[status], status=status)
    assert world.admin.put("/api/v1/admin/settings", json={"inactivity_nudge_days": 10}).status_code == 200
    clock.advance(days=11)
    nudged = {link for _, _, link in _notes(student, "INACTIVITY_NUDGE")}
    assert nudged == {f"/mentorships/{links_[status]}" for status in (MentorshipStatus.ACTIVE, MentorshipStatus.PAUSED)}


# ---- At the same moment -----------------------------------------------------------------------


def test_a_message_and_the_other_person_leaving_do_not_deadlock(world: World) -> None:
    """Deactivating locks the user, then their mentorships. Posting must not lock them in the other order."""
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    failures: list[Exception] = []

    factory = world.app.state.session_factory
    with factory() as first, factory() as second:
        sender = first.get(User, student_id)
        mentorships_service.lock_own(first, sender, mentorship_id)  # The message has started.

        def leave() -> None:
            try:
                accounts_service.deactivate(second, second.get(User, meera_id))
            except Exception as exc:
                failures.append(exc)

        leaving = Thread(target=leave)
        leaving.start()
        leaving.join(timeout=0.5)
        assert leaving.is_alive(), "Deactivating should wait for the message."
        mentorships_service.post_message(first, sender, mentorship_id, "Are you there?")
        leaving.join(timeout=10)
        assert not leaving.is_alive()

    assert failures == []
    assert [m["body"] for m in student.get(f"{MENTORSHIPS}/{mentorship_id}/messages").json()] == ["Are you there?"]
    assert student.get(f"{MENTORSHIPS}/{mentorship_id}").json()["status"] == "ENDED"
    with factory() as db:
        assert db.get(User, meera_id).account_status == AccountStatus.DEACTIVATED
