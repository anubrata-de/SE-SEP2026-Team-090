"""E5: sessions need both participants to agree (D-13, R15). The lifecycle is PRODUCT.md §3 "Session"."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from threading import Thread

import pytest
from fastapi.testclient import TestClient

from app.common.clock import clock, utcnow
from app.errors import ApiError
from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.mentorships import service as mentorships_service
from app.modules.mentorships.constants import MentorshipStatus
from app.modules.mentorships.models import Mentorship
from app.modules.sessions import service as sessions_service
from app.modules.sessions.constants import SessionStatus
from app.modules.sessions.models import MentoringSession
from app.modules.sessions.schemas import ProposeSessionIn
from tests.helpers import AVATAR, OTHER_STUDENT_EMAIL, expect_error
from tests.world import World


@dataclass
class Pair:
    """Asha, mentored by Meera."""

    world: World
    student: TestClient
    student_id: int
    mentor: TestClient
    mentor_id: int
    id: int

    def view(self) -> dict:
        return self.student.get(f"/api/v1/mentorships/{self.id}").json()

    def sessions(self, client: TestClient | None = None) -> list[dict]:
        return (client or self.student).get(f"/api/v1/mentorships/{self.id}/sessions").json()


def _pair(world: World, mode: str) -> Pair:
    mentor, mentor_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")
    return Pair(world, student, student_id, mentor, mentor_id, world.mentorship(student, mentor, mentor_id, mode=mode))


@pytest.fixture
def ongoing(world: World) -> Pair:
    return _pair(world, "ONGOING")


@pytest.fixture
def one_off(world: World) -> Pair:
    return _pair(world, "ONE_OFF")


def _act(client: TestClient, session_id: int, action: str, missed_by: str = "STUDENT"):  # type: ignore[no-untyped-def]
    body = {"missed_by": missed_by} if action == "missed" else {}
    return client.post(f"/api/v1/sessions/{session_id}/{action}", json=body)


def _notes(client: TestClient, kind: str) -> list[tuple]:
    return [(n["title"], n["body"], n["link"]) for n in client.get("/api/v1/me/notifications").json() if n["type"] == kind]


# ---- Agreeing a time ---------------------------------------------------------------------------


def test_a_session_is_booked_once_the_other_participant_confirms(ongoing: Pair) -> None:
    world, link = ongoing.world, f"/mentorships/{ongoing.id}"
    response = world.propose(ongoing.student, ongoing.id, meet_link=" https://meet.google.com/abc ")
    assert response.status_code == 201, response.text
    proposed = response.json()
    assert (proposed["status"], proposed["confirmed_at"], proposed["completed_at"]) == ("PROPOSED", None, None)
    assert proposed["proposed_by"] == {"id": ongoing.student_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR}
    assert (proposed["duration_min"], proposed["agenda"], proposed["shared_notes"]) == (45, "Compare the two offers", "")
    assert proposed["meet_link"] == "https://meet.google.com/abc"
    assert proposed["feedback"] == {"open": False, "closes_at": None, "mine": None}
    assert _notes(ongoing.mentor, "SESSION_PROPOSED") == [("Asha Rao proposed a session", "Confirm it so it counts as booked.", link)]
    view = ongoing.view()
    assert (view["agreed_session_count"], view["pending_proposals"], view["next_session"]) == (0, 1, proposed)

    expect_error(_act(ongoing.student, proposed["id"], "confirm"), 403, "FORBIDDEN")  # R15: not by whoever proposed it.
    confirmed = _act(ongoing.mentor, proposed["id"], "confirm").json()
    assert confirmed["status"] == "SCHEDULED" and confirmed["confirmed_at"] is not None
    for client in (ongoing.student, ongoing.mentor):
        assert _notes(client, "SESSION_CONFIRMED") == [
            ("Session booked", "Both of you agreed a time. The meeting link is on the mentorship page.", link)
        ]
    view = ongoing.view()
    assert (view["agreed_session_count"], view["pending_proposals"], view["one_off_used"]) == (1, 0, False)
    assert world.audit("SESSION") == [
        (ongoing.student_id, proposed["id"], "PROPOSE", None, "PROPOSED", None),
        (ongoing.mentor_id, proposed["id"], "CONFIRM", "PROPOSED", "SCHEDULED", None),
    ]


def test_the_next_session_is_the_next_booked_one_or_else_the_earliest_proposal(ongoing: Pair) -> None:
    world = ongoing.world
    later, sooner, proposal = (world.proposed(ongoing.student, ongoing.id, hours=hours) for hours in (72, 48, 24))
    assert ongoing.view()["next_session"]["id"] == proposal
    _act(ongoing.mentor, later, "confirm")
    assert ongoing.view()["next_session"]["id"] == later  # A booked session comes before an earlier proposal.
    _act(ongoing.mentor, sooner, "confirm")
    assert ongoing.view()["next_session"]["id"] == sooner
    clock.advance(hours=49)
    assert ongoing.view()["next_session"]["id"] == later
    assert [s["id"] for s in ongoing.sessions()] == [later, sooner, proposal]  # Latest time first.


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"hours": -1}, "scheduled_at"),
        ({"scheduled_at": "soon"}, "scheduled_at"),
        ({"scheduled_at": "2099-01-01T19:00:00"}, "scheduled_at"),  # No offset: whose 7 PM?
        ({"scheduled_at": "9999-12-31T23:59:59-10:00"}, "scheduled_at"),
        ({"duration_min": 14}, "duration_min"),
        ({"duration_min": 181}, "duration_min"),
        ({"agenda": " ab "}, "agenda"),
        ({"agenda": "x" * 501}, "agenda"),
        ({"meet_link": "http://meet.google.com/abc"}, "meet_link"),
        ({"meet_link": "javascript:alert(1)"}, "meet_link"),
        ({"meet_link": "https://"}, "meet_link"),
        ({"meet_link": "https://[broken"}, "meet_link"),
        ({"meet_link": "https://meet.google.com/a b"}, "meet_link"),
        ({"meet_link": "https://meet.google.com/" + "x" * 500}, "meet_link"),
    ],
)
def test_proposals_are_checked(ongoing: Pair, changes: dict, field: str) -> None:
    expect_error(ongoing.world.propose(ongoing.student, ongoing.id, **changes), 400, "VALIDATION", field)
    assert ongoing.sessions() == []


def test_times_are_kept_in_utc_and_an_empty_link_is_no_link(ongoing: Pair) -> None:
    day = (utcnow() + timedelta(days=3)).date().isoformat()
    sent = ongoing.world.propose(ongoing.student, ongoing.id, scheduled_at=f"{day}T19:00:00+05:30", meet_link="").json()
    assert datetime.fromisoformat(sent["scheduled_at"]) == datetime.fromisoformat(f"{day}T13:30:00+00:00")
    assert sent["meet_link"] is None


# ---- The lifecycle (R13) --------------------------------------------------------------------------

# PRODUCT.md §3: who may change a session from each status. Everything else is refused.
ALLOWED = {
    ("PROPOSED", "confirm", "other"): "SCHEDULED",
    ("PROPOSED", "decline", "other"): "DECLINED",
    ("PROPOSED", "cancel", "proposer"): "CANCELLED",
    ("SCHEDULED", "cancel", "proposer"): "CANCELLED",
    ("SCHEDULED", "cancel", "other"): "CANCELLED",
    ("SCHEDULED", "complete", "other"): "COMPLETED",  # The other participant here is the mentor...
    ("SCHEDULED", "missed", "other"): "MISSED",
}
# The right status, but the other participant's decision to make.
NOT_YOURS = {("PROPOSED", "confirm", "proposer"), ("PROPOSED", "decline", "proposer"), ("PROPOSED", "cancel", "other")}
AUDIT_ACTION = {"confirm": "CONFIRM", "decline": "DECLINE", "cancel": "CANCEL", "complete": "COMPLETE", "missed": "MISSED"}


@pytest.mark.parametrize("action", ["confirm", "decline", "cancel", "complete", "missed"])
def test_every_status_allows_only_the_listed_changes(ongoing: Pair, action: str) -> None:
    world = ongoing.world
    session_id = world.proposed(ongoing.student, ongoing.id)
    people = {"proposer": (ongoing.student, ongoing.student_id), "other": (ongoing.mentor, ongoing.mentor_id)}
    # The time is right for each action, so only the status and the person can refuse it.
    when = utcnow() + timedelta(hours=-1 if action in ("complete", "missed") else 1)

    for status in SessionStatus:
        for who, (client, user_id) in people.items():
            world.set_row(MentoringSession, session_id, status=status, scheduled_at=when, confirmed_at=None, completed_at=None)
            rows = len(world.audit("SESSION"))
            response = _act(client, session_id, action)
            target = ALLOWED.get((status, action, who))
            if target is not None:
                assert response.status_code == 200, (status, who, response.text)
                assert response.json()["status"] == target
                assert world.audit("SESSION")[rows:] == [(user_id, session_id, AUDIT_ACTION[action], status, target, None)]
                continue
            # A final status is 409 for either person, except that your own proposal was never yours to answer, and
            # only the mentor says whether a session happened (the proposer here is the student).
            mine = who == "proposer" and action in ("confirm", "decline", "complete", "missed")
            if (status, action, who) in NOT_YOURS or mine:
                expect_error(response, 403, "FORBIDDEN")
            else:
                expect_error(response, 409, "INVALID_TRANSITION")
            assert ongoing.sessions()[0]["status"] == status
            assert len(world.audit("SESSION")) == rows


def test_declining_and_cancelling_tell_the_other_participant(ongoing: Pair) -> None:
    world, link = ongoing.world, f"/mentorships/{ongoing.id}"
    _act(ongoing.mentor, world.proposed(ongoing.student, ongoing.id), "decline")
    assert _notes(ongoing.student, "SESSION_DECLINED") == [("Meera Iyer declined your proposed session", "Propose a different time.", link)]

    _act(ongoing.student, world.proposed(ongoing.student, ongoing.id), "cancel")
    booked = world.proposed(ongoing.student, ongoing.id)
    _act(ongoing.mentor, booked, "confirm")
    _act(ongoing.student, booked, "cancel")
    assert _notes(ongoing.mentor, "SESSION_CANCELLED") == [
        ("Asha Rao cancelled a session", "The booked session is off.", link),
        ("Asha Rao cancelled a session", "The proposal was withdrawn.", link),
    ]


def test_what_can_happen_depends_on_whether_the_time_has_passed(ongoing: Pair) -> None:
    world = ongoing.world
    booked, unanswered = (world.proposed(ongoing.student, ongoing.id, hours=2) for _ in range(2))
    _act(ongoing.mentor, booked, "confirm")
    expect_error(_act(ongoing.mentor, booked, "complete"), 409, "TOO_EARLY")
    expect_error(_act(ongoing.mentor, booked, "missed"), 409, "TOO_EARLY")

    clock.advance(hours=3)
    expect_error(_act(ongoing.student, booked, "cancel"), 409, "TOO_LATE")
    expect_error(_act(ongoing.mentor, unanswered, "confirm"), 409, "TOO_LATE")
    assert _act(ongoing.mentor, unanswered, "decline").status_code == 200
    assert _act(ongoing.mentor, booked, "complete").json()["completed_at"] is not None


def test_only_the_mentor_says_whether_a_session_happened(ongoing: Pair) -> None:
    world = ongoing.world
    booked = world.proposed(ongoing.student, ongoing.id, hours=1)
    _act(ongoing.mentor, booked, "confirm")
    clock.advance(hours=2)
    for action in ("complete", "missed"):
        expect_error(_act(ongoing.student, booked, action), 403, "FORBIDDEN")
    # So the student can't rate it either until the mentor says it happened.
    expect_error(ongoing.student.post(f"/api/v1/sessions/{booked}/feedback", json={"rating": 5}), 409, "INVALID_TRANSITION")
    assert ongoing.sessions()[0]["status"] == "SCHEDULED"
    assert _act(ongoing.mentor, booked, "complete").status_code == 200
    assert ongoing.student.post(f"/api/v1/sessions/{booked}/feedback", json={"rating": 5}).status_code == 201


@pytest.mark.parametrize("missed_by", ["STUDENT", "MENTOR", "BOTH"])
def test_the_mentor_says_who_missed_a_session(ongoing: Pair, missed_by: str) -> None:
    world = ongoing.world
    booked = world.proposed(ongoing.student, ongoing.id, hours=1)
    _act(ongoing.mentor, booked, "confirm")
    clock.advance(hours=2)
    response = _act(ongoing.mentor, booked, "missed", missed_by)
    assert (response.json()["status"], response.json()["missed_by"]) == ("MISSED", missed_by)
    assert ongoing.sessions()[0]["missed_by"] == missed_by  # The student sees it too.


def test_marking_a_session_missed_needs_who_missed_it(ongoing: Pair) -> None:
    world = ongoing.world
    booked = world.proposed(ongoing.student, ongoing.id, hours=1)
    _act(ongoing.mentor, booked, "confirm")
    clock.advance(hours=2)
    path = f"/api/v1/sessions/{booked}/missed"
    expect_error(ongoing.mentor.post(path, json={}), 400, "VALIDATION", "missed_by")
    expect_error(ongoing.mentor.post(path, json={"missed_by": "NOBODY"}), 400, "VALIDATION", "missed_by")
    assert ongoing.sessions()[0]["status"] == "SCHEDULED"


def test_another_pair_cannot_tell_a_session_exists(ongoing: Pair) -> None:
    world = ongoing.world
    other_mentor, other_mentor_id = world.mentor("Vikram Rao")
    other_student, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    world.mentorship(other_student, other_mentor, other_mentor_id)
    session_id = world.proposed(ongoing.student, ongoing.id)

    for outsider in (other_mentor, other_student):
        expect_error(outsider.get(f"/api/v1/mentorships/{ongoing.id}/sessions"), 404, "NOT_FOUND")
        expect_error(world.propose(outsider, ongoing.id), 404, "NOT_FOUND")
        for action in ("confirm", "decline", "cancel", "complete", "missed"):
            refused = expect_error(_act(outsider, session_id, action), 404, "NOT_FOUND")
            assert refused == _act(outsider, 9999, action).json()  # The same as for one that doesn't exist.
        expect_error(outsider.patch(f"/api/v1/sessions/{session_id}", json={"shared_notes": "Hi"}), 404, "NOT_FOUND")
        expect_error(outsider.post(f"/api/v1/sessions/{session_id}/feedback", json={"rating": 1}), 404, "NOT_FOUND")
    expect_error(_act(world.admin, session_id, "confirm"), 403, "FORBIDDEN")
    assert ongoing.sessions()[0]["status"] == "PROPOSED"


# ---- Only while ACTIVE ---------------------------------------------------------------------------------


@pytest.mark.parametrize("status", [s for s in MentorshipStatus if s != MentorshipStatus.ACTIVE])
def test_sessions_are_booked_only_while_the_mentorship_is_active(ongoing: Pair, status: MentorshipStatus) -> None:
    world = ongoing.world
    waiting = world.proposed(ongoing.student, ongoing.id)
    world.set_row(Mentorship, ongoing.id, status=status)
    expect_error(world.propose(ongoing.student, ongoing.id), 409, "NOT_ACTIVE")
    expect_error(_act(ongoing.mentor, waiting, "confirm"), 409, "NOT_ACTIVE")
    assert ongoing.sessions()[0]["status"] == "PROPOSED"  # The proposal is kept...
    world.set_row(Mentorship, ongoing.id, status=MentorshipStatus.ACTIVE)
    assert _act(ongoing.mentor, waiting, "confirm").status_code == 200  # ...for when it's ACTIVE again.


def test_both_accounts_must_be_active(ongoing: Pair) -> None:
    world = ongoing.world
    waiting = world.proposed(ongoing.mentor, ongoing.id)
    world.set_user(ongoing.mentor_id, account_status=AccountStatus.SUSPENDED)
    expect_error(world.propose(ongoing.student, ongoing.id), 409, "NOT_ACTIVE")
    expect_error(_act(ongoing.student, waiting, "confirm"), 409, "NOT_ACTIVE")


def test_a_block_stops_proposing_and_confirming(ongoing: Pair) -> None:
    waiting = ongoing.world.proposed(ongoing.student, ongoing.id)
    ongoing.world.block(ongoing.mentor, ongoing.student_id)
    expect_error(ongoing.world.propose(ongoing.student, ongoing.id), 409, "BLOCKED")
    expect_error(ongoing.world.propose(ongoing.mentor, ongoing.id), 409, "BLOCKED")
    expect_error(_act(ongoing.mentor, waiting, "confirm"), 409, "BLOCKED")
    assert _act(ongoing.mentor, waiting, "decline").status_code == 200


# ---- One-off mentorships get one agreed session (D-13) -----------------------------------------------------


def test_declined_and_withdrawn_proposals_do_not_use_up_a_one_off(one_off: Pair) -> None:
    world = one_off.world
    first = world.proposed(one_off.student, one_off.id)
    for client in (one_off.student, one_off.mentor):
        expect_error(world.propose(client, one_off.id), 409, "PROPOSAL_PENDING")
    _act(one_off.mentor, first, "decline")
    second = world.proposed(one_off.mentor, one_off.id)
    _act(one_off.mentor, second, "cancel")
    assert one_off.view()["one_off_used"] is False

    third = world.proposed(one_off.student, one_off.id)
    _act(one_off.mentor, third, "confirm")
    assert one_off.view()["one_off_used"] is True
    expect_error(world.propose(one_off.student, one_off.id), 409, "ONE_OFF_USED")


@pytest.mark.parametrize("action", ["cancel", "missed"])
def test_a_one_off_stays_used_after_its_session_is_cancelled_or_missed(one_off: Pair, action: str) -> None:
    session_id = one_off.world.proposed(one_off.student, one_off.id)
    _act(one_off.mentor, session_id, "confirm")
    if action == "missed":
        clock.advance(hours=49)
    by = one_off.mentor if action == "missed" else one_off.student  # Either can cancel; only the mentor marks.
    assert _act(by, session_id, action).json()["confirmed_at"] is not None
    expect_error(one_off.world.propose(one_off.student, one_off.id), 409, "ONE_OFF_USED")
    view = one_off.view()
    assert (view["status"], view["agreed_session_count"], view["one_off_used"]) == ("ACTIVE", 1, True)


def test_confirming_checks_the_one_off_allowance_again(one_off: Pair) -> None:
    first = one_off.world.proposed(one_off.student, one_off.id)
    _act(one_off.mentor, first, "decline")
    second = one_off.world.proposed(one_off.student, one_off.id)
    one_off.world.set_row(MentoringSession, first, status=SessionStatus.SCHEDULED, confirmed_at=utcnow())
    expect_error(_act(one_off.mentor, second, "confirm"), 409, "ONE_OFF_USED")


@pytest.mark.parametrize("status", ["ACTIVE", "PAUSED", "SUSPENDED"])
def test_completing_the_call_completes_a_one_off_mentorship(one_off: Pair, status: str) -> None:
    world = one_off.world
    session_id = world.proposed(one_off.student, one_off.id)
    _act(one_off.mentor, session_id, "confirm")
    clock.advance(hours=49)
    world.set_row(Mentorship, one_off.id, status=MentorshipStatus(status))
    assert _act(one_off.mentor, session_id, "complete").status_code == 200

    view = one_off.view()
    if status == "SUSPENDED":  # An admin is reviewing it, and only they can move it on.
        assert view["status"] == "SUSPENDED"
        return
    assert (view["status"], view["end_reason"], view["ended_at"] is not None) == ("COMPLETED", "One-off call completed", True)
    assert world.audit("MENTORSHIP")[-1] == (None, one_off.id, "COMPLETE", status, "COMPLETED", "One-off call completed")


def test_completing_a_session_leaves_an_ongoing_mentorship_open(ongoing: Pair) -> None:
    session_id = ongoing.world.proposed(ongoing.student, ongoing.id)
    _act(ongoing.mentor, session_id, "confirm")
    clock.advance(hours=49)
    _act(ongoing.mentor, session_id, "complete")
    assert ongoing.view()["status"] == "ACTIVE"
    assert ongoing.world.propose(ongoing.student, ongoing.id).status_code == 201


def test_two_proposals_at_once_for_a_one_off_leave_one(one_off: Pair) -> None:
    body = ProposeSessionIn(scheduled_at=utcnow() + timedelta(days=2), duration_min=45, agenda="Compare offers")
    outcome: dict[str, str] = {}
    factory = one_off.world.app.state.session_factory
    with factory() as first, factory() as second:
        student = first.get(User, one_off.student_id)
        mentorships_service.lock_own(first, student, one_off.id)  # The student's proposal has started.

        def propose_second() -> None:
            try:
                sessions_service.propose(second, second.get(User, one_off.mentor_id), one_off.id, body)
                outcome["mentor"] = "proposed"
            except ApiError as exc:
                outcome["mentor"] = exc.code

        waiting = Thread(target=propose_second)
        waiting.start()
        waiting.join(timeout=0.5)
        assert waiting.is_alive(), "The second proposal should wait for the first."
        sessions_service.propose(first, student, one_off.id, body)
        waiting.join(timeout=10)

    assert outcome == {"mentor": "PROPOSAL_PENDING"}
    assert len(one_off.sessions()) == 1


def test_confirming_and_withdrawing_at_once_leaves_one_outcome(one_off: Pair) -> None:
    session_id = one_off.world.proposed(one_off.student, one_off.id)
    outcome: dict[str, str] = {}
    factory = one_off.world.app.state.session_factory
    with factory() as first, factory() as second:
        mentor = first.get(User, one_off.mentor_id)
        second.get(MentoringSession, session_id)  # The withdrawal starts from a copy that still says PROPOSED.
        mentorships_service.lock_own(first, mentor, one_off.id)

        def withdraw() -> None:
            outcome["student"] = sessions_service.cancel(second, second.get(User, one_off.student_id), session_id).status

        waiting = Thread(target=withdraw)
        waiting.start()
        waiting.join(timeout=0.5)
        assert waiting.is_alive()
        sessions_service.confirm(first, mentor, session_id)
        waiting.join(timeout=10)

    # The withdrawal saw the confirmation, so it cancelled a booked session rather than overwriting it.
    assert outcome == {"student": "CANCELLED"}
    assert [(row[2], row[3]) for row in one_off.world.audit("SESSION")][1:] == [("CONFIRM", "PROPOSED"), ("CANCEL", "SCHEDULED")]
    assert one_off.view()["one_off_used"] is True


# ---- Editing --------------------------------------------------------------------------------------------------


def test_either_participant_edits_the_agenda_link_and_notes(ongoing: Pair) -> None:
    session_id = ongoing.world.proposed(ongoing.student, ongoing.id, meet_link="https://meet.example/a")
    path = f"/api/v1/sessions/{session_id}"
    before = ongoing.view()["last_activity_at"]

    edited = ongoing.mentor.patch(path, json={"shared_notes": "Read chapter 2.\n" + "x" * 5000}).json()
    assert len(edited["shared_notes"]) == 4000
    assert (edited["agenda"], edited["meet_link"]) == ("Compare the two offers", "https://meet.example/a")  # Left out, so kept.
    assert ongoing.view()["last_activity_at"] > before

    edited = ongoing.student.patch(path, json={"agenda": "Negotiating pay", "meet_link": "https://meet.example/b"}).json()
    assert (edited["agenda"], edited["meet_link"], len(edited["shared_notes"])) == ("Negotiating pay", "https://meet.example/b", 4000)
    edited = ongoing.student.patch(path, json={"meet_link": "", "shared_notes": ""}).json()
    assert (edited["agenda"], edited["meet_link"], edited["shared_notes"]) == ("Negotiating pay", None, "")

    expect_error(ongoing.student.patch(path, json={"agenda": "x"}), 400, "VALIDATION", "agenda")
    expect_error(ongoing.student.patch(path, json={"meet_link": "http://a.example"}), 400, "VALIDATION", "meet_link")
    assert len(ongoing.world.audit("SESSION")) == 1  # Edits aren't status changes, so they aren't audited.


@pytest.mark.parametrize("status", list(MentorshipStatus))
def test_sessions_are_read_only_once_the_mentorship_closes(ongoing: Pair, status: MentorshipStatus) -> None:
    session_id = ongoing.world.proposed(ongoing.student, ongoing.id)
    ongoing.world.set_row(Mentorship, ongoing.id, status=status)
    response = ongoing.student.patch(f"/api/v1/sessions/{session_id}", json={"shared_notes": "Late thoughts"})
    if status in (MentorshipStatus.ACTIVE, MentorshipStatus.PAUSED):
        assert response.json()["shared_notes"] == "Late thoughts"
    else:
        expect_error(response, 409, "THREAD_CLOSED")
