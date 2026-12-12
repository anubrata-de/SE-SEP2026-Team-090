"""R11: an admin reads the audit log, and no route changes it."""

import pytest

from app.common.clock import clock
from tests.helpers import AVATAR, expect_error
from tests.world import World

AUDIT_LOG = "/api/v1/admin/audit-log"


def test_the_log_is_newest_first_with_who_did_what(world: World) -> None:
    student, student_id = world.student(name="Asha Rao")
    _, meera_id = world.mentor("Meera Iyer")
    request_id = world.sent(student, meera_id)["id"]
    clock.advance(days=8)  # Reading the log runs the jobs first, so the expiry is already in it.

    response = world.admin.get(AUDIT_LOG)
    assert "@" not in response.text  # R7.
    newest, sent = response.json()["items"][:2]
    assert {key: value for key, value in newest.items() if key not in ("id", "created_at")} == {
        "actor": None,  # The system.
        "entity_type": "MENTORING_REQUEST",
        "entity_id": request_id,
        "action": "EXPIRE",
        "from_status": "PENDING",
        "to_status": "EXPIRED",
        "reason": None,
    }
    assert sent["actor"] == {"id": student_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR}
    assert (sent["action"], sent["created_at"] < newest["created_at"]) == ("CREATE", True)


def test_the_log_is_filtered_by_record_and_paged(world: World) -> None:
    _, student_id = world.student()
    world.suspend(student_id)

    def actions(**params: object) -> list[str]:
        return [row["action"] for row in world.admin.get(AUDIT_LOG, params=params).json()["items"]]  # type: ignore[arg-type]

    assert actions(entity_type="USER", entity_id=student_id) == ["SUSPEND", "VERIFY", "REGISTER"]
    assert set(actions(entity_type="TAG")) == {"CREATE"}
    assert actions(entity_type="TAG", entity_id=9999) == []

    whole = world.admin.get(AUDIT_LOG).json()
    assert (whole["page"], whole["page_size"], whole["total"]) == (1, 25, len(whole["items"]))
    pages = [world.admin.get(AUDIT_LOG, params={"page": page, "page_size": 4}).json() for page in (1, 2, 3, 4)]
    assert [row for page in pages for row in page["items"]] == whole["items"]
    assert {page["total"] for page in pages} == {whole["total"]}


@pytest.mark.parametrize("params", [{"page": 0}, {"page_size": 101}, {"entity_type": "PLANET"}, {"entity_id": "one"}])
def test_bad_parameters_are_refused(world: World, params: dict) -> None:
    expect_error(world.admin.get(AUDIT_LOG, params=params), 400, "VALIDATION", next(iter(params)))


def test_the_log_is_for_admins_and_read_only(world: World) -> None:
    meera, _ = world.mentor("Meera Iyer")
    student, _ = world.student()
    for client in (student, meera):
        expect_error(client.get(AUDIT_LOG), 403, "FORBIDDEN")
    expect_error(world.browser().get(AUDIT_LOG), 401, "UNAUTHENTICATED")
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        assert world.admin.request(method, AUDIT_LOG).status_code == 405
        assert world.admin.request(method, f"{AUDIT_LOG}/1").status_code == 404
