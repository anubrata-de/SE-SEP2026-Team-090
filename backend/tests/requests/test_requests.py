"""E4: mentoring requests, their limits (R1 to R6), expiry and reminders (D-02), and the cooldown (D-03)."""

import time
from collections.abc import Callable
from datetime import datetime, timedelta
from threading import Thread

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.common.clock import clock
from app.common.locks import get_for_update
from app.errors import ApiError
from app.factory import create_app
from app.modules.accounts.models import User
from app.modules.audit.models import AuditLog
from app.modules.mentorships.models import Mentorship
from app.modules.requests import service as requests_service
from app.modules.requests.models import MentoringRequest
from app.modules.requests.schemas import CreateRequestIn
from tests.helpers import AVATAR, OTHER_STUDENT_EMAIL, THIRD_STUDENT_EMAIL, expect_error, make_settings
from tests.world import QUESTION, World

REQUESTS = "/api/v1/requests"
NOTIFICATIONS = "/api/v1/me/notifications"


def _when(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _audit(world: World, entity: str) -> list[tuple]:
    with world.app.state.session_factory() as db:
        rows = db.scalars(select(AuditLog).where(AuditLog.entity_type == entity).order_by(AuditLog.id))
        return [(row.actor_id, row.entity_id, row.action, row.from_status, row.to_status, row.reason) for row in rows]


def _notes(client: TestClient, kind: str | None = None) -> list[tuple]:
    items = client.get(NOTIFICATIONS).json()
    return [(n["type"], n["title"], n["body"], n["link"]) for n in items if kind is None or n["type"] == kind]


def _answer(client: TestClient, request_id: int, action: str, **body: object):  # type: ignore[no-untyped-def]
    return client.post(f"{REQUESTS}/{request_id}/{action}", json=body)


# ---- Sending -----------------------------------------------------------------------------


def test_a_verified_student_sends_a_request_and_the_mentor_hears_about_it(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")

    sent = world.sent(student, meera)
    assert sent["status"] == "PENDING"
    assert sent["student"] == {
        "id": student_id,
        "name": "Asha Rao",
        "role": "STUDENT",
        "avatar_url": AVATAR,
        "level": "DIPLOMA",
        "expected_graduation": "2027",
    }
    assert sent["mentor"] == {"id": meera, "name": "Meera Iyer", "role": "MENTOR", "avatar_url": AVATAR}
    assert (sent["decision"]["name"], sent["mode"], sent["question"]) == ("Job", "ONE_OFF", QUESTION)
    assert (sent["decided_at"], sent["mentorship_id"], sent["can_request_again_at"], sent["referred_mentor"]) == (None,) * 4
    assert _when(sent["expires_at"]) - _when(sent["created_at"]) == timedelta(days=7)  # D-02

    assert [r["id"] for r in meera_client.get(REQUESTS).json()] == [sent["id"]]
    assert student.get(f"{REQUESTS}/{sent['id']}").json() == sent
    assert _notes(meera_client, "REQUEST_RECEIVED") == [("REQUEST_RECEIVED", "New request from Asha Rao", "Job · One-off call", "/mentor/requests")]
    assert _audit(world, "MENTORING_REQUEST") == [(student_id, sent["id"], "CREATE", None, "PENDING", None)]

    page = student.get(f"/api/v1/mentors/{meera}").json()
    assert page["relationship"] == {"kind": "PENDING_REQUEST", "request_id": sent["id"]}
    assert page["request_eligibility"]["code"] == "DUPLICATE_PENDING"
    expect_error(world.request(student, meera), 409, "DUPLICATE_PENDING")  # R2


@pytest.mark.parametrize(
    ("changes", "status", "code", "field"),
    [
        (lambda w, m: {"decision_tag_id": w.tags["Data science"]}, 400, "VALIDATION", "decision_tag_id"),  # Not a pathway.
        (lambda w, m: {"already_tried": "Nothing."}, 400, "VALIDATION", "already_tried"),
        (lambda w, m: {"question": "x" * 49}, 400, "VALIDATION", "question"),  # D-06
        (lambda w, m: {"question": "x" * 601}, 400, "VALIDATION", "question"),
        (lambda w, m: {"mode": "ONGOING"}, 400, "VALIDATION", "mode"),  # Vikram offers one-off calls only.
        (lambda w, m: {"mode": "SOMETIMES"}, 400, "VALIDATION", "mode"),
        (lambda w, m: {"mentor_id": 9999}, 404, "NOT_FOUND", None),
    ],
    ids=["decision-not-a-pathway", "already-tried-too-short", "question-49", "question-601", "mode-not-offered", "unknown-mode", "unknown-mentor"],
)
def test_request_input_is_checked(
    world: World, changes: Callable[[World, int], dict], status: int, code: str, field: str | None
) -> None:
    _, vikram = world.mentor("Vikram Rao", modes_offered="ONE_OFF")
    student, _ = world.student()
    expect_error(world.request(student, vikram, **changes(world, vikram)), status, code, field)
    assert student.get(REQUESTS).json() == []


def test_the_question_length_and_decision_follow_the_current_rules_and_tags(world: World) -> None:
    _, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    world.admin.put("/api/v1/admin/settings", json={"question_min_chars": 20})
    world.admin.patch(f"/api/v1/admin/tags/{world.tags['Research']}", json={"active": False})

    expect_error(world.request(student, meera, decision_tag_id=world.tags["Research"]), 400, "VALIDATION", "decision_tag_id")
    assert world.request(student, meera, question="Which skills matter most?").status_code == 201


def test_only_verified_students_can_ask_discoverable_mentors(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    _, pending_mentor = world.mentor("Kabir Shah", verify=False)
    _, hidden = world.mentor("Bhavna Desai")
    world.hide(hidden)
    pending_student, _ = world.student(verify=False)
    student, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")

    expect_error(world.request(pending_student, meera), 403, "NOT_VERIFIED")
    expect_error(world.request(meera_client, meera), 403, "FORBIDDEN")
    expect_error(world.request(world.admin, meera), 403, "FORBIDDEN")
    expect_error(world.request(student, pending_mentor), 404, "NOT_FOUND")
    expect_error(world.request(student, hidden), 404, "NOT_FOUND")


def test_a_student_has_at_most_three_pending_requests(world: World) -> None:
    mentors = [world.mentor(name)[1] for name in ("Aarav Mehta", "Meera Iyer", "Ravi Kumar", "Vikram Rao")]
    student, _ = world.student()
    first, *_ = [world.sent(student, mentor) for mentor in mentors[:3]]

    refused = expect_error(world.request(student, mentors[3]), 409, "PENDING_LIMIT")  # R1
    assert "3 pending requests" in refused["message"]
    student.post(f"{REQUESTS}/{first['id']}/withdraw", json={})
    assert world.request(student, mentors[3]).status_code == 201


def test_two_requests_at_once_cannot_pass_the_pending_limit(world: World) -> None:
    mentors = [world.mentor(name)[1] for name in ("Aarav Mehta", "Meera Iyer", "Ravi Kumar", "Vikram Rao")]
    student, student_id = world.student()
    for mentor in mentors[:2]:
        world.sent(student, mentor)

    def body(mentor_id: int) -> CreateRequestIn:
        return CreateRequestIn(
            mentor_id=mentor_id, decision_tag_id=world.tags["Job"], already_tried="Read the guides.", question=QUESTION, mode="ONE_OFF"
        )

    outcome: dict[str, str] = {}
    factory = world.app.state.session_factory
    with factory() as first, factory() as second:
        holder = get_for_update(first, User, student_id)  # The first request holds the student's lock.

        def send_second() -> None:
            try:
                requests_service.create(second, second.get(User, student_id), body(mentors[3]))
                outcome["second"] = "sent"
            except ApiError as exc:
                outcome["second"] = exc.code

        waiting = Thread(target=send_second)
        waiting.start()
        waiting.join(timeout=0.5)
        assert waiting.is_alive(), "The second request should wait for the student's lock."
        requests_service.create(first, holder, body(mentors[2]))  # The third pending request; commits.
        waiting.join(timeout=10)

    assert outcome == {"second": "PENDING_LIMIT"}
    assert len(student.get(REQUESTS, params={"status": "PENDING"}).json()) == 3


# ---- Accepting -----------------------------------------------------------------------------


def test_accepting_starts_a_mentorship(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    vikram_client, _ = world.mentor("Vikram Rao")
    student, student_id = world.student()
    sent = world.sent(student, meera)

    accepted = _answer(meera_client, sent["id"], "accept").json()
    mentorship_id = accepted["mentorship_id"]
    assert (accepted["status"], accepted["decided_at"] is not None, mentorship_id is not None) == ("ACCEPTED", True, True)
    assert _notes(student, "REQUEST_ACCEPTED") == [
        ("REQUEST_ACCEPTED", "Meera Iyer accepted your request", "Your mentorship has started. Say hello in the thread.", f"/mentorships/{mentorship_id}")
    ]
    assert _audit(world, "MENTORSHIP") == [(meera, mentorship_id, "CREATE", None, "ACTIVE", None)]
    assert _audit(world, "MENTORING_REQUEST")[-1] == (meera, sent["id"], "ACCEPT", "PENDING", "ACCEPTED", None)

    assert meera_client.get("/api/v1/me/mentor-profile").json()["places_used"] == 1
    card = student.get("/api/v1/mentors").json()["items"]
    meera_card = next(c for c in card if c["id"] == meera)
    assert (meera_card["places_used"], meera_card["relationship"]) == (1, {"kind": "MENTORSHIP", "mentorship_id": mentorship_id})
    expect_error(world.request(student, meera), 409, "ALREADY_MENTORED")  # R2

    # A mentor sees the students linked to them, and no others.
    assert meera_client.get(f"/api/v1/students/{student_id}").status_code == 200
    expect_error(vikram_client.get(f"/api/v1/students/{student_id}"), 403, "FORBIDDEN")


def test_accepting_respects_capacity(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")  # Capacity 2 (D-04).
    sent = []
    for email, name in [("23f1000123@ds.study.iitm.ac.in", "Asha Rao"), (OTHER_STUDENT_EMAIL, "Ravi Kumar"), (THIRD_STUDENT_EMAIL, "Diya Reddy")]:
        student, _ = world.student(email=email, name=name)
        sent.append(world.sent(student, meera))

    for request in sent[:2]:
        assert _answer(meera_client, request["id"], "accept").status_code == 200
    expect_error(_answer(meera_client, sent[2]["id"], "accept"), 409, "MENTOR_FULL")  # R3

    refused = expect_error(meera_client.patch("/api/v1/me/mentor-profile/availability", json={"capacity": 1}), 400, "VALIDATION", "capacity")
    assert refused["message"] == "You have 2 mentorships in progress, so your capacity can't go below 2."
    meera_client.patch("/api/v1/me/mentor-profile/availability", json={"capacity": 3})
    assert _answer(meera_client, sent[2]["id"], "accept").status_code == 200


def test_the_ongoing_limit(world: World) -> None:
    world.admin.put("/api/v1/admin/settings", json={"ongoing_mentorship_limit": 1})
    (meera_client, meera), (vikram_client, vikram), (_, ravi) = (world.mentor(n) for n in ("Meera Iyer", "Vikram Rao", "Ravi Kumar"))
    student, _ = world.student()
    to_meera = world.sent(student, meera, mode="ONGOING")
    to_vikram = world.sent(student, vikram, mode="ONGOING")

    assert _answer(meera_client, to_meera["id"], "accept").status_code == 200
    expect_error(_answer(vikram_client, to_vikram["id"], "accept"), 409, "ONGOING_LIMIT")  # R4, checked again on accept
    expect_error(world.request(student, ravi, mode="ONGOING"), 409, "ONGOING_LIMIT")
    assert student.get(f"/api/v1/mentors/{ravi}").json()["ongoing_limit_reached"] is True
    assert world.request(student, ravi, mode="ONE_OFF").status_code == 201  # One-off calls don't count.


# ---- Declining, withdrawing and the cooldown ---------------------------------------------


def test_declining_with_a_referral_starts_the_cooldown(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    _, vikram = world.mentor("Vikram Rao")
    student, _ = world.student()
    sent = world.sent(student, meera)

    declined = _answer(meera_client, sent["id"], "decline", reason="NO_TIME", note="  Busy until March. " + "x" * 400, referred_mentor_id=vikram).json()
    assert (declined["status"], declined["decline_reason"]) == ("DECLINED", "NO_TIME")
    assert declined["decline_note"].startswith("Busy until March.") and len(declined["decline_note"]) == 300
    assert declined["referred_mentor"] == {"id": vikram, "name": "Vikram Rao", "role": "MENTOR", "avatar_url": AVATAR}
    assert _when(declined["can_request_again_at"]) == _when(declined["decided_at"]) + timedelta(days=30)  # D-03
    assert _notes(student, "REQUEST_DECLINED") == [
        ("REQUEST_DECLINED", "Meera Iyer declined your request", "See the reason in My requests. Meera suggested Vikram Rao.", "/student/requests")
    ]
    assert _audit(world, "MENTORING_REQUEST")[-1][2:] == ("DECLINE", "PENDING", "DECLINED", "NO_TIME")

    expect_error(world.request(student, meera), 409, "COOLDOWN")
    page = student.get(f"/api/v1/mentors/{meera}").json()
    assert page["relationship"] == {"kind": "COOLDOWN", "until": declined["can_request_again_at"]}

    clock.advance(days=30, minutes=1)
    assert world.request(student, meera).status_code == 201


@pytest.mark.parametrize(
    ("body", "field"),
    [
        (lambda me, other, pending: {"reason": "NO_TIME", "referred_mentor_id": me}, "referred_mentor_id"),
        (lambda me, other, pending: {"reason": "NO_TIME", "referred_mentor_id": pending}, "referred_mentor_id"),
        (lambda me, other, pending: {"reason": "NO_TIME", "referred_mentor_id": 9999}, "referred_mentor_id"),
        (lambda me, other, pending: {"reason": "BUSY"}, "reason"),
    ],
    ids=["self", "unverified-mentor", "unknown", "unknown-reason"],
)
def test_a_decline_needs_a_known_reason_and_a_real_referral(world: World, body: Callable, field: str) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    _, vikram = world.mentor("Vikram Rao")
    _, pending = world.mentor("Kabir Shah", verify=False)
    student, _ = world.student()
    sent = world.sent(student, meera)
    expect_error(meera_client.post(f"{REQUESTS}/{sent['id']}/decline", json=body(meera, vikram, pending)), 400, "VALIDATION", field)
    assert student.get(f"{REQUESTS}/{sent['id']}").json()["status"] == "PENDING"


def test_students_withdraw_without_a_cooldown(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    sent = world.sent(student, meera)

    expect_error(_answer(other, sent["id"], "withdraw"), 403, "FORBIDDEN")
    expect_error(_answer(meera_client, sent["id"], "withdraw"), 403, "FORBIDDEN")
    withdrawn = _answer(student, sent["id"], "withdraw").json()
    assert (withdrawn["status"], withdrawn["can_request_again_at"]) == ("WITHDRAWN", None)
    expect_error(_answer(student, sent["id"], "withdraw"), 409, "INVALID_TRANSITION")
    assert world.request(student, meera).status_code == 201


# ---- Expiry and reminders (D-02) ---------------------------------------------------------


def test_reminders_then_expiry(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    student, _ = world.student(name="Asha Rao")
    sent = world.sent(student, meera)

    clock.advance(days=3, minutes=1)
    reminder = ("REQUEST_REMINDER", "Reminder: Asha is waiting for a reply", "The request expires in 4 days.", "/mentor/requests")
    assert _notes(meera_client, "REQUEST_REMINDER") == [reminder]
    assert _notes(meera_client, "REQUEST_REMINDER") == [reminder]  # Sent once.

    clock.advance(days=3)
    last_call = ("REQUEST_REMINDER", "Reminder: Asha is waiting for a reply", "The request expires in 1 day.", "/mentor/requests")
    assert _notes(meera_client, "REQUEST_REMINDER") == [last_call, reminder]

    clock.advance(days=1)
    expired = student.get(f"{REQUESTS}/{sent['id']}").json()
    assert (expired["status"], expired["decided_at"]) == ("EXPIRED", sent["expires_at"])
    assert _when(expired["can_request_again_at"]) == _when(sent["expires_at"]) + timedelta(days=30)  # D-03
    assert _notes(student, "REQUEST_EXPIRED") == [
        ("REQUEST_EXPIRED", "Your request to Meera expired", "No reply within 7 days. Try one of your suggested mentors.", "/mentors")
    ]
    assert _audit(world, "MENTORING_REQUEST")[-1] == (None, sent["id"], "EXPIRE", "PENDING", "EXPIRED", None)
    expect_error(_answer(meera_client, sent["id"], "accept"), 409, "INVALID_TRANSITION")  # R13
    expect_error(world.request(student, meera), 409, "COOLDOWN")


def test_the_background_loop_expires_requests_without_anyone_reading(world: World) -> None:
    _, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    sent = world.sent(student, meera)
    clock.advance(days=8)

    looping = create_app(make_settings(job_interval_seconds=0.05))
    with TestClient(looping):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            with world.app.state.session_factory() as db:
                if db.get(MentoringRequest, sent["id"]).status == "EXPIRED":
                    break
            time.sleep(0.05)
    with world.app.state.session_factory() as db:
        assert db.get(MentoringRequest, sent["id"]).status == "EXPIRED"


# ---- Only PENDING requests can be answered (R13) -----------------------------------------


def test_finished_requests_refuse_every_answer(world: World) -> None:
    (m_accept, accept_id), (m_decline, decline_id), (m_withdraw, withdraw_id), (m_expire, expire_id), (m_leave, leave_id) = (
        world.mentor(name) for name in ("Aarav Mehta", "Meera Iyer", "Ravi Kumar", "Vikram Rao", "Sana Kapoor")
    )
    student, _ = world.student()

    expiring = world.sent(student, expire_id)
    clock.advance(days=8)
    accepted = world.sent(student, accept_id)
    _answer(m_accept, accepted["id"], "accept")
    declined = world.sent(student, decline_id)
    _answer(m_decline, declined["id"], "decline", reason="NOT_A_FIT")
    withdrawn = world.sent(student, withdraw_id)
    _answer(student, withdrawn["id"], "withdraw")
    cancelled = world.sent(student, leave_id)
    m_leave.post("/api/v1/me/deactivate", json={})

    finished = {
        "ACCEPTED": (accepted, m_accept),
        "DECLINED": (declined, m_decline),
        "WITHDRAWN": (withdrawn, m_withdraw),
        "EXPIRED": (expiring, m_expire),
    }
    for status, (request, mentor) in finished.items():
        assert student.get(f"{REQUESTS}/{request['id']}").json()["status"] == status
        expect_error(_answer(mentor, request["id"], "accept"), 409, "INVALID_TRANSITION")
        expect_error(_answer(mentor, request["id"], "decline", reason="NO_TIME"), 409, "INVALID_TRANSITION")
        expect_error(_answer(student, request["id"], "withdraw"), 409, "INVALID_TRANSITION")
    assert student.get(f"{REQUESTS}/{cancelled['id']}").json()["status"] == "CANCELLED"
    expect_error(_answer(student, cancelled["id"], "withdraw"), 409, "INVALID_TRANSITION")


# ---- Who sees what -------------------------------------------------------------------------


def test_each_side_sees_only_its_own_requests(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    vikram_client, vikram = world.mentor("Vikram Rao")
    asha, _ = world.student(name="Asha Rao")
    ravi, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    to_meera = world.sent(asha, meera)
    to_vikram = world.sent(ravi, vikram)

    assert [r["id"] for r in asha.get(REQUESTS).json()] == [to_meera["id"]]
    assert [r["id"] for r in meera_client.get(REQUESTS).json()] == [to_meera["id"]]
    assert meera_client.get(REQUESTS, params={"status": "ACCEPTED"}).json() == []
    expect_error(asha.get(REQUESTS, params={"status": "LOST"}), 400, "VALIDATION", "status")

    # Another pair's request isn't revealed; answering another mentor's request is refused.
    expect_error(ravi.get(f"{REQUESTS}/{to_meera['id']}"), 404, "NOT_FOUND")
    expect_error(vikram_client.get(f"{REQUESTS}/{to_meera['id']}"), 404, "NOT_FOUND")
    expect_error(_answer(vikram_client, to_meera["id"], "accept"), 403, "FORBIDDEN")
    expect_error(_answer(vikram_client, to_meera["id"], "decline", reason="NO_TIME"), 403, "FORBIDDEN")
    expect_error(_answer(meera_client, 9999, "accept"), 404, "NOT_FOUND")

    assert world.admin.get(f"{REQUESTS}/{to_vikram['id']}").status_code == 200
    expect_error(world.admin.get(REQUESTS), 403, "FORBIDDEN")
    expect_error(_answer(world.admin, to_vikram["id"], "accept"), 403, "FORBIDDEN")
    expect_error(world.browser().get(REQUESTS), 401, "UNAUTHENTICATED")


# ---- When someone leaves (R10) -------------------------------------------------------------


def test_deactivating_cancels_pending_requests_and_ends_mentorships(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    vikram_client, vikram = world.mentor("Vikram Rao")
    student, student_id = world.student()
    accepted = world.sent(student, meera)
    _answer(meera_client, accepted["id"], "accept")
    pending = world.sent(student, vikram)

    student.post("/api/v1/me/deactivate", json={})

    assert _answer(vikram_client, pending["id"], "accept").json()["code"] == "INVALID_TRANSITION"
    assert vikram_client.get(f"{REQUESTS}/{pending['id']}").json()["status"] == "CANCELLED"
    assert _audit(world, "MENTORING_REQUEST")[-1] == (None, pending["id"], "CANCEL", "PENDING", "CANCELLED", "A participant is no longer active")
    with world.app.state.session_factory() as db:
        mentorship = db.scalars(select(Mentorship).where(Mentorship.student_id == student_id)).one()
        assert (mentorship.status, mentorship.end_reason) == ("ENDED", "A participant deactivated their account")
    assert _audit(world, "MENTORSHIP")[-1][2:] == ("END", "ACTIVE", "ENDED", "A participant deactivated their account")
    assert [n[:2] for n in _notes(meera_client, "MENTORSHIP_CHANGED")] == [
        ("MENTORSHIP_CHANGED", "A mentorship ended because the other participant left")
    ]
    assert _notes(vikram_client, "REQUEST_DECLINED") == []  # The student left; the mentor needn't be told.
    assert meera_client.get("/api/v1/me/mentor-profile").json()["places_used"] == 0


def test_a_mentor_leaving_tells_the_students_who_were_waiting(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    sent = world.sent(student, meera)
    meera_client.post("/api/v1/me/deactivate", json={})

    assert student.get(f"{REQUESTS}/{sent['id']}").json()["status"] == "CANCELLED"
    assert _notes(student, "REQUEST_DECLINED") == [
        ("REQUEST_DECLINED", "A request was cancelled", "The mentor's account is no longer active.", "/student/requests")
    ]


# ---- Reply times ---------------------------------------------------------------------------


def test_a_mentors_median_reply_time(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    asha, _ = world.student(name="Asha Rao")
    ravi, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    first, second = world.sent(asha, meera), world.sent(ravi, meera)

    assert world.admin.get(f"/api/v1/mentors/{meera}").json()["median_reply_days"] is None
    clock.advance(days=1)
    _answer(meera_client, first["id"], "accept")
    clock.advance(days=2)
    _answer(meera_client, second["id"], "decline", reason="NOT_A_FIT")
    assert world.admin.get(f"/api/v1/mentors/{meera}").json()["median_reply_days"] == 2.0
