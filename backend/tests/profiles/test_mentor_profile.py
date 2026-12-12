from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from tests.helpers import MENTOR_FORM, FakeGoogle, create_tag, expect_error, sign_in_admin, sign_up_mentor, sign_up_student

PROFILE = "/api/v1/me/mentor-profile"
AVAILABILITY = f"{PROFILE}/availability"
THIS_YEAR = datetime.now(UTC).year

ANALYST = {"kind": "WORK", "title": "Data Analyst", "organisation": "Acme Analytics", "start_year": 2024, "end_year": None, "summary": ""}
MASTERS = {"kind": "STUDY", "title": "MS Data Science", "organisation": "IIT Madras", "start_year": 2023, "end_year": 2024, "summary": "Thesis on forecasting."}
INTERN = {"kind": "WORK", "title": "Intern", "organisation": "Acme", "start_year": 2022, "end_year": 2023, "summary": ""}


@pytest.fixture
def admin(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    client = browser()
    sign_in_admin(client, google)
    return client


@pytest.fixture
def mentor(browser: Callable[[], TestClient], google: FakeGoogle) -> TestClient:
    client = browser()
    sign_up_mentor(client, google)
    return client


def _form(**changes: object) -> dict:
    details = {key: value for key, value in MENTOR_FORM.items() if key != "confirms_graduate"}
    return {**details, "tag_ids": [], **changes}


def test_a_new_mentor_starts_with_their_current_role_on_their_career_path(
    client: TestClient, google: FakeGoogle
) -> None:
    me = sign_up_mentor(client, google)
    assert client.get(PROFILE).json() == {
        "user_id": me["id"],
        "graduation_year": 2024,
        "current_role": "Data Analyst",
        "organisation": "Acme Analytics",
        "experience": MENTOR_FORM["experience"],
        "career": [ANALYST],
        "modes_offered": "BOTH",
        "capacity": 2,  # The default_capacity setting (D-04).
        "accepting_requests": True,
        "places_used": 0,
        "linkedin_url": None,
        "github_url": None,
        "cv_url": None,
        "pathways": [],
        "domains": [],
        "skills": [],
    }


def test_a_role_that_names_a_course_starts_as_study(client: TestClient, google: FakeGoogle) -> None:
    sign_up_mentor(client, google, current_role="MS student", organisation="IIT Madras")
    assert [(step["kind"], step["title"]) for step in client.get(PROFILE).json()["career"]] == [("STUDY", "MS student")]


def test_mentors_save_their_profile_and_career_path_newest_first(mentor: TestClient, admin: TestClient) -> None:
    job = create_tag(admin, "PATHWAY", "Job")
    analytics = create_tag(admin, "DOMAIN", "Analytics")
    form = _form(
        experience="Three years in analytics teams, hiring and mentoring juniors.",
        modes_offered="ONE_OFF",
        career=[INTERN, ANALYST, MASTERS],
        tag_ids=[analytics["id"], job["id"]],
    )
    saved = mentor.put(PROFILE, json=form)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["career"] == [ANALYST, MASTERS, INTERN]  # Current first, then by end year.
    assert (body["modes_offered"], body["experience"]) == ("ONE_OFF", form["experience"])
    assert ([t["name"] for t in body["pathways"]], [t["name"] for t in body["domains"]]) == (["Job"], ["Analytics"])
    assert mentor.get(PROFILE).json() == body

    kept = mentor.put(PROFILE, json=_form(tag_ids=[job["id"]])).json()  # No career given: it's left as it was.
    assert kept["career"] == [ANALYST, MASTERS, INTERN]


@pytest.mark.parametrize(
    ("career", "field"),
    [
        ([ANALYST] * 9, "career"),
        ([{**INTERN, "start_year": 2023, "end_year": 2022}], "career.0.end_year"),
        ([ANALYST, {**INTERN, "start_year": 2014}], "career.1.start_year"),
        ([{**INTERN, "end_year": THIS_YEAR + 1}], "career.0.end_year"),
        ([{**INTERN, "title": "I"}], "career.0.title"),
        ([{**INTERN, "kind": "VOLUNTEER"}], "career.0.kind"),
        ([{**INTERN, "summary": "x" * 301}], "career.0.summary"),
    ],
    ids=["more-than-8", "ends-before-it-starts", "starts-before-2015", "ends-in-the-future", "short-title", "kind", "long-summary"],
)
def test_career_steps_are_checked(mentor: TestClient, career: list[dict], field: str) -> None:
    expect_error(mentor.put(PROFILE, json=_form(career=career)), 400, "VALIDATION", field)
    assert mentor.get(PROFILE).json()["career"] == [ANALYST]


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"graduation_year": 2020}, "graduation_year"),
        ({"experience": "Too short."}, "experience"),
        ({"modes_offered": "SOMETIMES"}, "modes_offered"),
        ({"tag_ids": [9999]}, "tag_ids"),
    ],
)
def test_the_application_checks_apply_to_every_save(mentor: TestClient, changes: dict, field: str) -> None:
    expect_error(mentor.put(PROFILE, json=_form(**changes)), 400, "VALIDATION", field)


def test_mentors_set_their_capacity_and_whether_they_accept_requests(mentor: TestClient, admin: TestClient) -> None:
    assert mentor.patch(AVAILABILITY, json={"capacity": 4}).json()["capacity"] == 4
    paused = mentor.patch(AVAILABILITY, json={"accepting_requests": False}).json()
    assert (paused["capacity"], paused["accepting_requests"]) == (4, False)

    expect_error(mentor.patch(AVAILABILITY, json={"capacity": 0}), 400, "VALIDATION", "capacity")
    refused = expect_error(mentor.patch(AVAILABILITY, json={"capacity": 6}), 400, "VALIDATION", "capacity")
    assert refused["message"] == "Choose a capacity from 1 to 5."  # The max_capacity setting (D-04).

    admin.put("/api/v1/admin/settings", json={"max_capacity": 8})
    assert mentor.patch(AVAILABILITY, json={"capacity": 7}).json()["capacity"] == 7


def test_a_saved_profile_change_counts_as_an_edit_but_availability_does_not(
    browser: Callable[[], TestClient], google: FakeGoogle, admin: TestClient
) -> None:
    mentor = browser()
    me = sign_up_mentor(mentor, google)
    admin.post(f"/api/v1/admin/users/{me['id']}/reject", json={"reason": "Add where you work now."})

    mentor.patch(AVAILABILITY, json={"capacity": 3, "accepting_requests": False})
    mentor.put(PROFILE, json=_form())  # The same values again.
    assert mentor.get("/api/v1/me").json()["can_resubmit"] is False

    mentor.put(PROFILE, json=_form(career=[ANALYST, INTERN]))
    assert mentor.get("/api/v1/me").json()["can_resubmit"] is True


def test_only_mentors_have_a_mentor_profile(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student = browser()
    sign_up_student(student, google)
    expect_error(student.get(PROFILE), 403, "FORBIDDEN")
    expect_error(student.put(PROFILE, json=_form()), 403, "FORBIDDEN")
    expect_error(student.patch(AVAILABILITY, json={"capacity": 3}), 403, "FORBIDDEN")
    expect_error(browser().get(PROFILE), 401, "UNAUTHENTICATED")
