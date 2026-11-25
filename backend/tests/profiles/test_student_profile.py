from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from tests.helpers import FakeGoogle, create_tag, expect_error, sign_in_admin, sign_up_mentor, sign_up_student

PROFILE = "/api/v1/me/student-profile"


@pytest.fixture
def admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    client = browser()
    sign_in_admin(client, google)
    return client


@pytest.fixture
def tags(admin: TestClient) -> dict[str, dict]:
    return {
        name: create_tag(admin, kind, name)
        for kind, name in [
            ("PATHWAY", "Job"),
            ("PATHWAY", "Higher studies"),
            ("DOMAIN", "Data science"),
            ("SKILL", "SQL"),
            ("SKILL", "Python"),
        ]
    }


def _form(**changes: object) -> dict:
    return {"level": "DEGREE", "expected_graduation": "2026", "summary": "Deciding between a master's and a job.", "tag_ids": [], **changes}


def test_a_new_student_has_an_empty_profile(client: TestClient, google: FakeGoogle) -> None:
    me = sign_up_student(client, google)
    assert client.get(PROFILE).json() == {
        "user_id": me["id"],
        "level": "DIPLOMA",
        "expected_graduation": "2027",
        "summary": "",
        "career": [],
        "linkedin_url": None,
        "github_url": None,
        "cv_url": None,
        "pathways": [],
        "domains": [],
        "skills": [],
    }


def test_students_save_their_needs_with_tags_grouped_by_type(
    browser: Callable[[], TestClient], google: FakeGoogle, tags: dict[str, dict]
) -> None:
    student = browser()
    sign_up_student(student, google)
    ids = [tags["Python"]["id"], tags["Job"]["id"], tags["Data science"]["id"], tags["SQL"]["id"], tags["Job"]["id"]]

    saved = student.put(PROFILE, json=_form(tag_ids=ids))
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert (body["level"], body["expected_graduation"], body["summary"]) == ("DEGREE", "2026", _form()["summary"])
    assert [t["name"] for t in body["pathways"]] == ["Job"]  # The duplicate is dropped.
    assert [t["name"] for t in body["domains"]] == ["Data science"]
    assert [t["name"] for t in body["skills"]] == ["Python", "SQL"]
    assert student.get(PROFILE).json() == body


def test_summaries_are_cut_to_600_characters(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    assert len(client.put(PROFILE, json=_form(summary="x" * 700)).json()["summary"]) == 600


def test_only_active_tags_from_the_list_can_be_saved(
    browser: Callable[[], TestClient], google: FakeGoogle, admin: TestClient, tags: dict[str, dict]
) -> None:
    student = browser()
    sign_up_student(student, google)
    expect_error(student.put(PROFILE, json=_form(tag_ids=[9999])), 400, "VALIDATION", "tag_ids")

    job, sql = tags["Job"]["id"], tags["SQL"]["id"]
    student.put(PROFILE, json=_form(tag_ids=[job, sql]))
    admin.patch(f"/api/v1/admin/tags/{sql}", json={"active": False})

    # An inactive tag stays on the profile, but a save that still includes it is refused.
    assert [(t["name"], t["active"]) for t in student.get(PROFILE).json()["skills"]] == [("SQL", False)]
    expect_error(student.put(PROFILE, json=_form(tag_ids=[job, sql])), 400, "VALIDATION", "tag_ids")
    assert student.put(PROFILE, json=_form(tag_ids=[job])).json()["skills"] == []


@pytest.mark.parametrize(
    ("changes", "field"),
    [({"level": "PHD"}, "level"), ({"expected_graduation": "next year"}, "expected_graduation"), ({"tag_ids": None}, "tag_ids")],
)
def test_bad_values_are_refused(client: TestClient, google: FakeGoogle, changes: dict, field: str) -> None:
    sign_up_student(client, google)
    expect_error(client.put(PROFILE, json=_form(**changes)), 400, "VALIDATION", field)


def test_a_saved_change_lets_a_rejected_student_resubmit(
    browser: Callable[[], TestClient], google: FakeGoogle, admin: TestClient, tags: dict[str, dict]
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    student.put(PROFILE, json=_form(tag_ids=[tags["Job"]["id"]]))
    admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "Pick the level you're studying at."})

    student.put(PROFILE, json=_form(tag_ids=[tags["Job"]["id"]]))  # The same values again aren't an edit.
    assert student.get("/api/v1/me").json()["can_resubmit"] is False

    student.put(PROFILE, json=_form(level="DIPLOMA", tag_ids=[tags["Job"]["id"]]))
    assert student.get("/api/v1/me").json()["can_resubmit"] is True
    assert student.post("/api/v1/me/resubmit-verification", json={}).json()["verification_status"] == "PENDING"


def test_only_students_have_a_student_profile(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    mentor = browser()
    sign_up_mentor(mentor, google)
    expect_error(mentor.get(PROFILE), 403, "FORBIDDEN")
    expect_error(mentor.put(PROFILE, json=_form()), 403, "FORBIDDEN")
    expect_error(browser().get(PROFILE), 401, "UNAUTHENTICATED")


# ---- GET /students/{id} ------------------------------------------------------------------


def test_admins_see_a_student_without_contact_details(
    browser: Callable[[], TestClient], google: FakeGoogle, admin: TestClient, tags: dict[str, dict]
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    student.put(PROFILE, json=_form(tag_ids=[tags["Job"]["id"], tags["Python"]["id"]]))

    view = admin.get(f"/api/v1/students/{me['id']}").json()
    assert set(view) == {"id", "name", "level", "expected_graduation", "summary", "career", "linkedin_url", "github_url", "cv_url", "pathways", "domains", "skills"}
    assert (view["id"], view["name"], view["level"]) == (me["id"], me["name"], "DEGREE")
    assert [t["name"] for t in view["pathways"] + view["skills"]] == ["Job", "Python"]


def test_mentors_only_see_students_linked_to_them(
    browser: Callable[[], TestClient], google: FakeGoogle, admin: TestClient
) -> None:
    me = sign_up_student(browser(), google)
    mentor = browser()
    mentor_me = sign_up_mentor(mentor, google)
    # No request or mentorship links them yet.
    expect_error(mentor.get(f"/api/v1/students/{me['id']}"), 403, "FORBIDDEN")
    expect_error(admin.get(f"/api/v1/students/{mentor_me['id']}"), 404, "NOT_FOUND")  # Not a student.
    expect_error(admin.get("/api/v1/students/9999"), 404, "NOT_FOUND")


def test_students_cannot_look_up_students(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    me = sign_up_student(student, google)
    expect_error(student.get(f"/api/v1/students/{me['id']}"), 403, "FORBIDDEN")


STEP = {"kind": "WORK", "title": "Data analyst intern", "organisation": "Retail company", "start_year": 2024, "end_year": 2024, "summary": "Built weekly sales dashboards."}


def test_students_keep_an_experience_timeline_newest_first(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    current = {"kind": "STUDY", "title": "BS in Data Science", "organisation": "IIT Madras", "start_year": 2022, "end_year": None, "summary": ""}
    saved = client.put(PROFILE, json=_form(career=[STEP, current])).json()
    assert saved["career"] == [current, STEP]
    # Leaving career out keeps it; an empty list clears it.
    assert client.put(PROFILE, json=_form()).json()["career"] == [current, STEP]
    assert client.put(PROFILE, json=_form(career=[])).json()["career"] == []


def test_a_student_timeline_is_checked_like_a_mentor_career(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    expect_error(client.put(PROFILE, json=_form(career=[{**STEP, "end_year": 2023}])), 400, "VALIDATION")
    expect_error(client.put(PROFILE, json=_form(career=[STEP] * 9)), 400, "VALIDATION")


def test_linked_mentors_see_the_student_timeline(world) -> None:
    student, student_id = world.student()
    student.put(PROFILE, json=_form(career=[STEP]))
    mentor, mentor_id = world.mentor("Meera Iyer")
    assert world.request(student, to=mentor_id).status_code == 201
    assert mentor.get(f"/api/v1/students/{student_id}").json()["career"] == [STEP]
