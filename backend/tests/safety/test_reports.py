"""E6: reporting someone, and how an admin resolves a report (PRODUCT.md §3 "Report", D-12)."""

import pytest
from fastapi.testclient import TestClient

from app.common.clock import clock
from app.common.locks import get_for_update
from app.errors import ApiError
from app.modules.accounts.models import User
from app.modules.safety import service as safety_service
from app.modules.safety.constants import AdminAction
from app.modules.safety.models import Report
from tests.helpers import AVATAR, OTHER_STUDENT_EMAIL, Meanwhile, expect_error
from tests.world import World

REPORTS = "/api/v1/reports"
ADMIN_REPORTS = "/api/v1/admin/reports"
REASON = "Asked for my phone number after I said no, twice."


def _resolve(client: TestClient, report_id: int, action: str = "NONE"):  # type: ignore[no-untyped-def]
    return client.post(f"{ADMIN_REPORTS}/{report_id}/resolve", json={"action": action})


def _admin_id(world: World) -> int:
    return world.admin.get("/api/v1/me").json()["id"]


# ---- Reporting ---------------------------------------------------------------------------


def test_either_participant_can_report_the_other_and_the_admin_sees_it(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student(name="Asha Rao")
    mentorship_id = world.mentorship(student, meera, meera_id)
    student.post(f"/api/v1/mentorships/{mentorship_id}/messages", json={"body": "A private message"})

    response = student.post(REPORTS, json={"reported_user_id": meera_id, "mentorship_id": mentorship_id, "reason": f"  {REASON} "})
    assert response.status_code == 201
    first = response.json()
    assert {key: value for key, value in first.items() if key != "created_at"} == {
        "id": first["id"],
        "reporter": {"id": student_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR},
        "reported": {"id": meera_id, "name": "Meera Iyer", "role": "MENTOR", "avatar_url": AVATAR, "account_status": "ACTIVE"},
        "mentorship_id": mentorship_id,
        "reason": REASON,
        "status": "OPEN",
        "admin_action": None,
        "resolved_at": None,
        "resolved_by": None,
    }
    clock.advance(minutes=1)
    second = meera.post(REPORTS, json={"reported_user_id": student_id, "reason": REASON}).json()
    assert second["mentorship_id"] is None

    listed = world.admin.get(ADMIN_REPORTS)
    assert listed.json() == [second, first]  # Newest first.
    assert "A private message" not in listed.text and "@" not in listed.text  # D-12, R7.
    assert world.audit("REPORT") == [
        (student_id, first["id"], "CREATE", None, "OPEN", None),
        (meera_id, second["id"], "CREATE", None, "OPEN", None),
    ]
    assert [n["type"] for n in meera.get("/api/v1/me/notifications").json()].count("MENTORSHIP_CHANGED") == 0  # Not told.


def test_a_report_is_about_another_student_or_mentor_with_a_description(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()

    def report(user_id: int, reason: str = REASON, **more: object):  # type: ignore[no-untyped-def]
        return student.post(REPORTS, json={"reported_user_id": user_id, "reason": reason, **more})

    expect_error(report(student_id), 400, "VALIDATION", "reported_user_id")
    expect_error(report(_admin_id(world)), 400, "VALIDATION", "reported_user_id")
    expect_error(report(9999), 404, "NOT_FOUND")
    for reason in ("x" * 19, " " * 30, "x" * 1001):
        expect_error(report(meera_id, reason), 400, "VALIDATION", "reason")
    assert report(meera_id, "x" * 20).status_code == 201
    assert report(meera_id, "x" * 1000).status_code == 201


def test_the_mentorship_in_a_report_is_the_one_between_the_two(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    ravi, ravi_id = world.mentor("Ravi Kumar")
    asha, _ = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Nina Shah")
    with_meera = world.mentorship(asha, meera, meera_id)
    someone_elses = world.mentorship(other, ravi, ravi_id)

    def report(user_id: int, mentorship_id: int):  # type: ignore[no-untyped-def]
        return asha.post(REPORTS, json={"reported_user_id": user_id, "mentorship_id": mentorship_id, "reason": REASON})

    expect_error(report(ravi_id, with_meera), 400, "VALIDATION", "mentorship_id")
    expect_error(report(ravi_id, someone_elses), 404, "NOT_FOUND")  # Its existence isn't revealed.
    expect_error(report(meera_id, 9999), 404, "NOT_FOUND")
    assert world.admin.get(ADMIN_REPORTS).json() == []


def test_admins_review_reports_and_everyone_else_files_them(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    report_id = world.reported(student, meera_id)
    for client in (student, meera):
        expect_error(client.get(ADMIN_REPORTS), 403, "FORBIDDEN")
        expect_error(_resolve(client, report_id), 403, "FORBIDDEN")
    expect_error(world.admin.post(REPORTS, json={"reported_user_id": meera_id, "reason": REASON}), 403, "FORBIDDEN")
    expect_error(world.browser().get(ADMIN_REPORTS), 401, "UNAUTHENTICATED")


# ---- Resolving ---------------------------------------------------------------------------


@pytest.mark.parametrize(("action", "account"), [("NONE", "ACTIVE"), ("WARNING", "ACTIVE"), ("SUSPENSION", "SUSPENDED")])
def test_resolving_records_the_action_and_only_a_suspension_changes_the_account(world: World, action: str, account: str) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    report_id, still_open = world.reported(student, meera_id), world.reported(student, meera_id)

    response = _resolve(world.admin, report_id, action)
    assert response.status_code == 200
    resolved = response.json()
    assert (resolved["status"], resolved["admin_action"], resolved["reported"]["account_status"]) == ("RESOLVED", action, account)
    assert resolved["resolved_at"] is not None
    assert resolved["resolved_by"]["id"] == _admin_id(world)
    assert world.audit("REPORT")[-1] == (_admin_id(world), report_id, "RESOLVE", "OPEN", "RESOLVED", action)
    mentorship = student.get(f"/api/v1/mentorships/{mentorship_id}").json()
    assert mentorship["status"] == ("SUSPENDED" if action == "SUSPENSION" else "ACTIVE")  # R10.

    assert [r["id"] for r in world.admin.get(ADMIN_REPORTS, params={"status": "OPEN"}).json()] == [still_open]
    assert [r["id"] for r in world.admin.get(ADMIN_REPORTS, params={"status": "RESOLVED"}).json()] == [report_id]
    expect_error(_resolve(world.admin, report_id, "SUSPENSION"), 409, "INVALID_TRANSITION")  # Resolved is final.


def test_a_suspension_for_someone_no_longer_active_is_only_recorded(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    _, ravi_id = world.mentor("Ravi Kumar")
    student, _ = world.student()
    about_meera, about_ravi = world.reported(student, meera_id), world.reported(student, ravi_id)
    meera.post("/api/v1/me/deactivate", json={})
    world.suspend(ravi_id)
    before = world.audit("USER")

    assert _resolve(world.admin, about_meera, "SUSPENSION").json()["reported"]["account_status"] == "DEACTIVATED"
    assert _resolve(world.admin, about_ravi, "SUSPENSION").json()["reported"]["account_status"] == "SUSPENDED"
    assert world.audit("USER") == before


def test_resolving_needs_a_known_action_and_report(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    report_id = world.reported(student, meera_id)
    expect_error(_resolve(world.admin, report_id, "BAN"), 400, "VALIDATION", "action")
    expect_error(world.admin.post(f"{ADMIN_REPORTS}/{report_id}/resolve", json={}), 400, "VALIDATION", "action")
    for action in ("NONE", "SUSPENSION"):
        expect_error(_resolve(world.admin, 9999, action), 404, "NOT_FOUND")
    expect_error(world.admin.get(ADMIN_REPORTS, params={"status": "LOST"}), 400, "VALIDATION", "status")


def test_two_admins_resolving_at_once_leave_one_outcome(world: World) -> None:
    _, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    report_id = world.reported(student, meera_id)
    factory, admin_id = world.app.state.session_factory, _admin_id(world)
    with factory() as db:
        get_for_update(db, Report, report_id)
        slower = Meanwhile(
            factory,
            lambda other: safety_service.resolve_report(other, other.get(User, admin_id), report_id, AdminAction.SUSPENSION),
        )
        assert slower.is_waiting()
        safety_service.resolve_report(db, db.get(User, admin_id), report_id, AdminAction.NONE)
        slower.finish()
    assert isinstance(slower.error, ApiError) and slower.error.code == "INVALID_TRANSITION"
    report = world.admin.get(ADMIN_REPORTS).json()[0]
    assert (report["admin_action"], report["reported"]["account_status"]) == ("NONE", "ACTIVE")
