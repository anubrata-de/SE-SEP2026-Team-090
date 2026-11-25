"""Optional LinkedIn, GitHub and CV links on student and mentor profiles."""

import pytest
from fastapi.testclient import TestClient

from tests.helpers import FakeGoogle, expect_error, sign_up_student

STUDENT_PROFILE = "/api/v1/me/student-profile"
MENTOR_PROFILE = "/api/v1/me/mentor-profile"
LINKS = {
    "linkedin_url": "https://www.linkedin.com/in/asha-rao",
    "github_url": "https://github.com/asharao",
    "cv_url": "https://drive.google.com/file/d/abc123/view",
}


def _student_form(**changes: object) -> dict:
    return {"level": "DEGREE", "expected_graduation": "2026", "summary": "", "tag_ids": [], **changes}


def test_students_save_links_keep_them_when_left_out_and_clear_them_when_empty(client: TestClient, google: FakeGoogle) -> None:
    sign_up_student(client, google)
    saved = client.put(STUDENT_PROFILE, json=_student_form(**LINKS)).json()
    assert {k: saved[k] for k in LINKS} == LINKS
    assert {k: client.put(STUDENT_PROFILE, json=_student_form()).json()[k] for k in LINKS} == LINKS
    cleared = client.put(STUDENT_PROFILE, json=_student_form(github_url="", cv_url=None)).json()
    assert (cleared["linkedin_url"], cleared["github_url"], cleared["cv_url"]) == (LINKS["linkedin_url"], None, None)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("linkedin_url", "http://www.linkedin.com/in/asha"),  # Not https.
        ("linkedin_url", "https://linkedin.example.com/in/asha"),  # Not LinkedIn.
        ("github_url", "https://gitlab.com/asha"),
        ("github_url", "github.com/asha"),  # No scheme.
        ("cv_url", "javascript:alert(1)"),
        ("cv_url", "https://example.com/" + "a" * 300),
    ],
)
def test_links_must_be_full_https_links_on_the_right_site(client: TestClient, google: FakeGoogle, field: str, value: str) -> None:
    sign_up_student(client, google)
    response = expect_error(client.put(STUDENT_PROFILE, json=_student_form(**{field: value})), 400, "VALIDATION")
    assert field in response["fields"]


def test_students_see_a_mentors_links_and_linked_mentors_see_a_students(world) -> None:
    mentor, mentor_id = world.mentor("Meera Iyer")
    body = mentor.get(MENTOR_PROFILE).json()
    form = {k: body[k] for k in ("graduation_year", "current_role", "organisation", "experience", "modes_offered")}
    saved = mentor.put(MENTOR_PROFILE, json={**form, "tag_ids": [], "linkedin_url": LINKS["linkedin_url"]}).json()
    assert saved["linkedin_url"] == LINKS["linkedin_url"]

    student, student_id = world.student()
    student.put(STUDENT_PROFILE, json=_student_form(github_url=LINKS["github_url"]))
    page = student.get(f"/api/v1/mentors/{mentor_id}").json()
    assert (page["linkedin_url"], page["github_url"], page["cv_url"]) == (LINKS["linkedin_url"], None, None)
    # The search card stays short: links are on the mentor's page only.
    assert "linkedin_url" not in student.get("/api/v1/mentors").json()["items"][0]

    assert world.request(student, to=mentor_id).status_code == 201
    assert mentor.get(f"/api/v1/students/{student_id}").json()["github_url"] == LINKS["github_url"]
