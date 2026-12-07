"""E6: an admin suspends and reinstates accounts (PRODUCT.md §3 "User account", R10), and lists users."""

import pytest
from fastapi.testclient import TestClient

from app.common.clock import clock
from app.common.locks import get_for_update
from app.errors import ApiError
from app.jobs import run_due
from app.modules.accounts import service as accounts_service
from app.modules.accounts.models import User
from app.modules.requests import service as requests_service
from app.modules.requests.schemas import CreateRequestIn
from tests.helpers import OTHER_STUDENT_EMAIL, STUDENT_EMAIL, Meanwhile, expect_error, sign_in
from tests.world import QUESTION, World

USERS = "/api/v1/admin/users"


def _act(client: TestClient, user_id: int, action: str):  # type: ignore[no-untyped-def]
    return client.post(f"{USERS}/{user_id}/{action}", json={})


def _news(client: TestClient, kind: str) -> list[tuple]:
    return [(n["title"], n["body"], n["link"]) for n in client.get("/api/v1/me/notifications").json() if n["type"] == kind]


def _admin_id(world: World) -> int:
    return world.admin.get("/api/v1/me").json()["id"]


# ---- Suspending and reinstating ------------------------------------------------------------


def test_a_suspended_user_is_logged_out_until_they_are_reinstated(world: World) -> None:
    student, student_id = world.student()
    assert _act(world.admin, student_id, "suspend").status_code == 204
    expect_error(student.get("/api/v1/me"), 401, "ACCOUNT_SUSPENDED")
    expect_error(sign_in(student, world.google, STUDENT_EMAIL), 403, "ACCOUNT_SUSPENDED")

    assert _act(world.admin, student_id, "reinstate").status_code == 204
    assert sign_in(student, world.google, STUDENT_EMAIL).json()["status"] == "LOGGED_IN"
    assert world.audit("USER")[-2:] == [
        (_admin_id(world), student_id, "SUSPEND", "ACTIVE", "SUSPENDED", None),
        (_admin_id(world), student_id, "REINSTATE", "SUSPENDED", "ACTIVE", None),
    ]


def test_suspending_a_student_cancels_requests_and_suspends_open_mentorships(world: World) -> None:
    student, student_id = world.student()
    mentors = {name: world.mentor(name) for name in ("Active One", "Paused One", "Ended One", "Waiting One")}
    ids = {name: world.mentorship(student, *mentors[name]) for name in ("Active One", "Paused One", "Ended One")}
    student.post(f"/api/v1/mentorships/{ids['Paused One']}/pause", json={})
    student.post(f"/api/v1/mentorships/{ids['Ended One']}/end", json={"reason": "We covered everything."})
    waiting, waiting_id = mentors["Waiting One"]
    request_id = world.sent(student, waiting_id)["id"]

    world.suspend(student_id)

    statuses = {name: mentors[name][0].get(f"/api/v1/mentorships/{ids[name]}").json()["status"] for name in ids}
    assert statuses == {"Active One": "SUSPENDED", "Paused One": "SUSPENDED", "Ended One": "ENDED"}
    assert world.audit("MENTORSHIP")[-2:] == [
        (_admin_id(world), ids["Active One"], "SUSPEND", "ACTIVE", "SUSPENDED", "A participant was suspended"),
        (_admin_id(world), ids["Paused One"], "SUSPEND", "PAUSED", "SUSPENDED", "A participant was suspended"),
    ]
    for name in ("Active One", "Paused One"):
        news = ("Your mentorship is suspended while an admin reviews an account", "", f"/mentorships/{ids[name]}")
        assert _news(mentors[name][0], "MENTORSHIP_CHANGED")[0] == news
    assert waiting.get(f"/api/v1/requests/{request_id}").json()["status"] == "CANCELLED"
    expect_error(waiting.post(f"/api/v1/requests/{request_id}/accept", json={}), 409, "INVALID_TRANSITION")


def test_suspending_a_mentor_takes_them_out_of_search_and_tells_waiting_students(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    request_id = world.sent(student, meera_id)["id"]
    world.suspend(meera_id)

    assert student.get(f"/api/v1/requests/{request_id}").json()["status"] == "CANCELLED"
    assert _news(student, "REQUEST_DECLINED") == [
        ("A request was cancelled", "The mentor's account is no longer active.", "/student/requests")
    ]
    assert student.get("/api/v1/mentors").json()["total"] == 0
    expect_error(world.request(student, meera_id), 404, "NOT_FOUND")

    _act(world.admin, meera_id, "reinstate")
    assert world.request(student, meera_id).status_code == 201  # A cancelled request starts no cooldown.


def test_reinstating_an_account_leaves_its_mentorships_suspended(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    world.suspend(student_id)
    _act(world.admin, student_id, "reinstate")
    assert meera.get(f"/api/v1/mentorships/{mentorship_id}").json()["status"] == "SUSPENDED"
    expect_error(meera.post(f"/api/v1/mentorships/{mentorship_id}/resume", json={}), 409, "INVALID_TRANSITION")


def test_every_account_status_allows_only_the_listed_changes(world: World) -> None:
    _, active = world.student()
    _, suspended = world.mentor("Sana Kapoor")
    world.suspend(suspended)
    leaver, deactivated = world.mentor("Meera Iyer")
    leaver.post("/api/v1/me/deactivate", json={})
    before = world.audit("USER")

    expect_error(_act(world.admin, suspended, "suspend"), 409, "INVALID_TRANSITION")
    expect_error(_act(world.admin, deactivated, "suspend"), 409, "INVALID_TRANSITION")
    expect_error(_act(world.admin, active, "reinstate"), 409, "INVALID_TRANSITION")
    expect_error(_act(world.admin, deactivated, "reinstate"), 409, "INVALID_TRANSITION")
    expect_error(_act(world.admin, _admin_id(world), "suspend"), 403, "FORBIDDEN")
    for action in ("suspend", "reinstate"):
        expect_error(_act(world.admin, 9999, action), 404, "NOT_FOUND")
    assert world.audit("USER") == before


# ---- The user list -------------------------------------------------------------------------


def test_the_user_list_has_statuses_and_open_reports_but_no_emails(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="asha rao")
    world.hide(meera_id)
    world.reported(student, meera_id)
    resolved = world.reported(student, meera_id)
    world.admin.post(f"/api/v1/admin/reports/{resolved}/resolve", json={"action": "WARNING"})

    response = world.admin.get(USERS)
    assert "@" not in response.text
    page = response.json()
    assert (page["total"], page["page"], page["page_size"]) == (3, 1, 20)
    rows = {row["id"]: row for row in page["items"]}
    assert [row["name"] for row in page["items"]] == sorted((r["name"] for r in page["items"]), key=str.lower)
    assert {key: value for key, value in rows[meera_id].items() if key != "created_at"} == {
        "id": meera_id,
        "name": "Meera Iyer",
        "role": "MENTOR",
        "account_status": "ACTIVE",
        "verification_status": "VERIFIED",
        "hidden": True,
        "open_reports": 1,
    }
    assert (rows[student_id]["hidden"], rows[student_id]["open_reports"]) == (False, 0)
    assert (rows[_admin_id(world)]["role"], rows[_admin_id(world)]["hidden"]) == ("ADMIN", False)


def test_the_user_list_is_searched_filtered_and_paged(world: World) -> None:
    for name in ("Meera Iyer", "Sameer Rao", "Nina Das", "Nina_Shah"):
        world.mentor(name)
    _, asha = world.student(name="Asha Rao")
    world.suspend(asha)

    def names(**params: object) -> list[str]:
        return [row["name"] for row in world.admin.get(USERS, params=params).json()["items"]]  # type: ignore[arg-type]

    assert names(q="MEER") == ["Meera Iyer", "Sameer Rao"]  # Any case, anywhere in the name.
    assert names(q=" rao ", role="MENTOR") == ["Sameer Rao"]
    assert names(q="_") == ["Nina_Shah"]  # Not a wildcard.
    assert names(q="%") == []
    assert names(account_status="SUSPENDED") == ["Asha Rao"]
    assert names(role="ADMIN", account_status="SUSPENDED") == []

    everyone = names()
    assert [names(page=page, page_size=2) for page in (1, 2, 3, 4)] == [everyone[:2], everyone[2:4], everyone[4:], []]
    assert world.admin.get(USERS, params={"page": 4, "page_size": 2}).json()["total"] == len(everyone) == 6


@pytest.mark.parametrize("params", [{"page": 0}, {"page_size": 101}, {"role": "GUEST"}, {"account_status": "LOST"}])
def test_bad_list_parameters_are_refused(world: World, params: dict) -> None:
    expect_error(world.admin.get(USERS, params=params), 400, "VALIDATION", next(iter(params)))


def test_only_admins_manage_users(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    for client, other in ((student, meera_id), (meera, student_id)):
        expect_error(client.get(USERS), 403, "FORBIDDEN")
        for action in ("suspend", "reinstate"):
            expect_error(_act(client, other, action), 403, "FORBIDDEN")
        for action in ("hide", "unhide"):
            expect_error(client.post(f"/api/v1/admin/profiles/{meera_id}/{action}", json={}), 403, "FORBIDDEN")


# ---- At the same moment ----------------------------------------------------------------------


def test_a_request_sent_while_its_mentor_is_suspended_is_refused(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    admin_id = _admin_id(world)
    body = CreateRequestIn(
        mentor_id=meera_id,
        decision_tag_id=world.tags["Job"],
        already_tried="Read two career guides and asked my seniors.",
        question=QUESTION,
        mode="ONE_OFF",  # type: ignore[arg-type]
    )
    factory = world.app.state.session_factory
    with factory() as db:
        mentor = accounts_service.lock_leaving(db, meera_id)  # The suspension has started.
        sending = Meanwhile(factory, lambda other: requests_service.create(other, other.get(User, student_id), body))
        assert sending.is_waiting()
        accounts_service.suspend_locked(db, db.get(User, admin_id), mentor)
        db.commit()
        sending.finish()
    assert isinstance(sending.error, ApiError) and sending.error.code == "NOT_FOUND"
    assert student.get("/api/v1/requests").json() == []


def test_accepting_while_the_mentor_is_suspended_does_not_deadlock(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    request_id = world.sent(student, meera_id)["id"]
    admin_id = _admin_id(world)
    factory = world.app.state.session_factory
    with factory() as db:
        get_for_update(db, User, student_id)  # The accept has started.
        suspending = Meanwhile(factory, lambda other: accounts_service.suspend(other, other.get(User, admin_id), meera_id))
        assert suspending.is_waiting()
        accepted = requests_service.accept(db, db.get(User, meera_id), request_id)
        suspending.finish()
    assert suspending.error is None
    assert accepted.status == "ACCEPTED"
    assert student.get(f"/api/v1/mentorships/{accepted.mentorship_id}").json()["status"] == "SUSPENDED"


def test_withdrawing_while_the_student_is_suspended_does_not_deadlock(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    request_id = world.sent(student, meera_id)["id"]
    admin_id = _admin_id(world)
    factory = world.app.state.session_factory
    with factory() as db:
        leaving = accounts_service.lock_leaving(db, student_id)
        withdrawing = Meanwhile(factory, lambda other: requests_service.withdraw(other, other.get(User, student_id), request_id))
        assert withdrawing.is_waiting()
        accounts_service.suspend_locked(db, db.get(User, admin_id), leaving)
        db.commit()
        withdrawing.finish()
    assert isinstance(withdrawing.error, ApiError) and withdrawing.error.code == "INVALID_TRANSITION"
    assert meera.get(f"/api/v1/requests/{request_id}").json()["status"] == "CANCELLED"


def test_the_jobs_pass_over_people_who_are_being_suspended(world: World) -> None:
    """The jobs change a request or mentorship, then tell its people. Suspending goes the other way round."""
    meera, meera_id = world.mentor("Meera Iyer")
    ravi, ravi_id = world.mentor("Ravi Kumar")
    asha, asha_id = world.student()
    nina, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Nina Shah")
    mentorship_id = world.mentorship(asha, meera, meera_id)
    overdue, unaffected = world.sent(asha, ravi_id)["id"], world.sent(nina, ravi_id)["id"]
    admin_id = _admin_id(world)
    clock.advance(days=31)

    factory = world.app.state.session_factory
    with factory() as db:
        leaving = accounts_service.lock_leaving(db, asha_id)
        sweeping = Meanwhile(factory, run_due)
        assert not sweeping.is_waiting()
        assert sweeping.error is None
        accounts_service.suspend_locked(db, db.get(User, admin_id), leaving)
        db.commit()

    assert ravi.get(f"/api/v1/requests/{overdue}").json()["status"] == "CANCELLED"
    assert ravi.get(f"/api/v1/requests/{unaffected}").json()["status"] == "EXPIRED"  # The sweep did the rest.
    assert meera.get(f"/api/v1/mentorships/{mentorship_id}").json()["status"] == "SUSPENDED"
    assert _news(meera, "INACTIVITY_NUDGE") == []
