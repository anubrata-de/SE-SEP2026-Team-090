"""USE_MOCK_DATA: the API answers from the mock-data files, never from PostgreSQL."""

import json
import pathlib

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.factory import create_app
from tests.helpers import FakeGoogle, make_settings, sign_in

# A PostgreSQL address nothing listens on: if mock mode touched it, these tests would fail.
UNREACHABLE = "postgresql+psycopg://nobody:nothing@127.0.0.1:1/nowhere"
STUDENT = "22f1000101@ds.study.iitm.ac.in"
MENTOR = "meera.iyer@alumni.iitm.ac.in"
ADMIN = "mentoring.admin@study.iitm.ac.in"
T = "2026-09-01T09:00:00.000Z"


def _user(id_: int, email: str, name: str, role: str) -> dict:
    return {
        "id": id_, "email": email, "google_sub": f"dev|{email}", "name": name, "role": role,
        "account_status": "ACTIVE", "verification_status": "VERIFIED", "verified_by_id": None if id_ == 1 else 1,
        "verified_at": T, "submitted_at": T, "profile_edited_at": T, "resubmitted": False, "created_at": T,
    }


def _write_demo(folder: pathlib.Path) -> pathlib.Path:
    tables = {
        "users": [_user(1, ADMIN, "Program Admin", "ADMIN"), _user(2, MENTOR, "Meera Iyer", "MENTOR"), _user(3, STUDENT, "Aarav Sen", "STUDENT")],
        "tags": [{"id": 1, "type": "PATHWAY", "name": "Higher studies", "active": True}],
        "student_profiles": [{"user_id": 3, "level": "DEGREE", "expected_graduation": "2026", "summary": "", "is_hidden": False}],
        "mentor_profiles": [{
            "user_id": 2, "graduation_year": 2023, "current_role": "Machine learning engineer", "organisation": "Health-tech company",
            "experience": "Three years building ML products after the BS degree.", "modes_offered": "BOTH", "capacity": 2,
            "accepting_requests": True, "is_hidden": False,
        }],
        "profile_tags": [{"user_id": 2, "tag_id": 1}, {"user_id": 3, "tag_id": 1}],
        "mentoring_requests": [{
            "id": 1, "student_id": 3, "mentor_id": 2, "decision_tag_id": 1, "already_tried": "Compared programme lists.",
            "question": "Which MS programmes in Germany would you shortlist for data science, and why?", "mode": "ONGOING",
            "status": "PENDING", "created_at": T, "expires_at": "2099-01-01T00:00:00.000Z", "reminders_sent": 0,
        }],
    }
    for name, rows in tables.items():
        (folder / f"{name}.json").write_text(json.dumps(rows))
    return folder


def _mock_app(folder: pathlib.Path, google: FakeGoogle) -> TestClient:
    app = create_app(make_settings(use_mock_data=True, mock_data_dir=str(folder), database_url=UNREACHABLE, admin_emails=[ADMIN]))
    app.state.google_verifier = google
    return TestClient(app)


def _as(client: TestClient, google: FakeGoogle, email: str) -> None:
    response = sign_in(client, google, email, sub=f"dev|{email}")
    assert response.json()["status"] == "LOGGED_IN", response.text


def test_serves_and_changes_the_mock_data_without_postgres(tmp_path: pathlib.Path, google: FakeGoogle) -> None:
    folder = _write_demo(tmp_path)
    with _mock_app(folder, google) as student, _mock_app(folder, google) as other_start:
        _as(student, google, STUDENT)
        assert student.get("/api/v1/me").json()["name"] == "Aarav Sen"
        assert [m["name"] for m in student.get("/api/v1/mentors").json()["items"]] == ["Meera Iyer"]
        assert [r["status"] for r in student.get("/api/v1/requests").json()] == ["PENDING"]

        # Writes work with every rule: the mentor accepts once, and a second accept is refused.
        student.post("/api/v1/auth/logout")
        _as(student, google, MENTOR)
        assert student.post("/api/v1/requests/1/accept").json()["status"] == "ACCEPTED"
        assert student.post("/api/v1/requests/1/accept").json()["code"] == "INVALID_TRANSITION"

        # Another start begins again from the files.
        _as(other_start, google, MENTOR)
        assert other_start.get("/api/v1/requests/1").json()["status"] == "PENDING"


def test_admin_from_the_mock_data_can_use_admin_pages(tmp_path: pathlib.Path, google: FakeGoogle) -> None:
    with _mock_app(_write_demo(tmp_path), google) as admin:
        _as(admin, google, ADMIN)
        assert admin.get("/api/v1/admin/verification-queue").status_code == 200


def test_refuses_to_start_without_the_folder_or_with_unknown_columns(tmp_path: pathlib.Path, google: FakeGoogle) -> None:
    with pytest.raises(FileNotFoundError, match="export:mock-data"):
        _mock_app(tmp_path / "missing", google)
    (tmp_path / "users.json").write_text(json.dumps([{**_user(1, ADMIN, "Program Admin", "ADMIN"), "password": "x"}]))
    with pytest.raises(ValueError, match="unknown columns"):
        _mock_app(tmp_path, google)


def test_production_refuses_use_mock_data() -> None:
    with pytest.raises(ValidationError, match="USE_MOCK_DATA"):
        make_settings(app_env="production", use_mock_data=True, secret_key="x" * 40, session_https_only=True,
                      dev_fake_google=False, google_client_id="client")
