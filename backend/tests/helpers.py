import os
from collections.abc import Callable
from threading import Thread
from typing import Any

from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.errors import ApiError
from app.modules.auth.google import GoogleIdentity

# Tests empty this database before each test, so it must be a separate one whose name ends in "_test".
TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://mentor_connect:mentor_connect@localhost:5432/mentor_connect_test"
)

FRONTEND = "http://localhost:5173"
STUDENT_EMAIL = "23f1000123@ds.study.iitm.ac.in"
OTHER_STUDENT_EMAIL = "23f1000456@ds.study.iitm.ac.in"
THIRD_STUDENT_EMAIL = "23f1000789@ds.study.iitm.ac.in"
MENTOR_EMAIL = "jane.doe@alumni.iitm.ac.in"
ADMIN_EMAIL = "mentoring.admin@study.iitm.ac.in"
AVATAR = "https://lh3.googleusercontent.com/a/photo-1"

STUDENT_FORM = {"level": "DIPLOMA", "expected_graduation": "2027"}
MENTOR_FORM = {
    "graduation_year": 2024,
    "current_role": "Data Analyst",
    "organisation": "Acme Analytics",
    "experience": "Two years building dashboards and mentoring juniors.",
    "modes_offered": "BOTH",
    "confirms_graduate": True,
}

_FROM_EMAIL: Any = object()


def make_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "app_env": "test",
        "database_url": TEST_DATABASE_URL,
        "secret_key": "test-secret",
        "google_client_id": "test-client-id",
        "cors_origins": [FRONTEND],
        "admin_emails": [ADMIN_EMAIL],
        "job_interval_seconds": 0,  # Tests run the jobs through the reads that need them.
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)  # type: ignore[call-arg]


class FakeGoogle:
    """Stands in for Google: a credential is a key into the accounts a test registered."""

    def __init__(self) -> None:
        self.accounts: dict[str, GoogleIdentity] = {}

    def account(
        self,
        email: str,
        *,
        sub: str | None = None,
        hd: str | None = _FROM_EMAIL,
        verified: bool = True,
        name: str = "Asha Rao",
        picture: str | None = AVATAR,
    ) -> str:
        credential = f"credential-{len(self.accounts)}"
        self.accounts[credential] = GoogleIdentity(
            sub=sub or f"sub|{email}",
            email=email,
            email_verified=verified,
            hosted_domain=email.partition("@")[2] if hd is _FROM_EMAIL else hd,
            name=name,
            picture=picture,
        )
        return credential

    def __call__(self, credential: str) -> GoogleIdentity:
        if credential not in self.accounts:
            raise ApiError(401, "GOOGLE_AUTH_FAILED", "Google sign-in failed. Please try again.")
        return self.accounts[credential]


def sign_in(client: TestClient, google: FakeGoogle, email: str, **account: Any) -> Response:
    return client.post("/api/v1/auth/google", json={"credential": google.account(email, **account)})


def sign_in_admin(client: TestClient, google: FakeGoogle) -> dict:
    response = sign_in(client, google, ADMIN_EMAIL)
    assert response.status_code == 200, response.text
    return response.json()["user"]


def sign_up_student(client: TestClient, google: FakeGoogle, email: str = STUDENT_EMAIL, **account: Any) -> dict:
    started = sign_in(client, google, email, **account)
    assert started.status_code == 200, started.text
    response = client.post(
        "/api/v1/auth/register",
        json={"google_signup_token": started.json()["signup_token"], **STUDENT_FORM},
    )
    assert response.status_code == 201, response.text
    return response.json()


def sign_up_mentor(client: TestClient, google: FakeGoogle, email: str = MENTOR_EMAIL, **form: Any) -> dict:
    started = sign_in(client, google, email)
    assert started.status_code == 200, started.text
    response = client.post(
        "/api/v1/auth/mentor-applications",
        json={"google_signup_token": started.json()["signup_token"], **MENTOR_FORM, **form},
    )
    assert response.status_code == 201, response.text
    return response.json()


def create_tag(admin: TestClient, kind: str, name: str) -> dict:
    response = admin.post("/api/v1/admin/tags", json={"type": kind, "name": name})
    assert response.status_code == 201, response.text
    return response.json()


def expect_error(response: Response, status: int, code: str, field: str | None = None) -> dict:
    assert response.status_code == status, response.text
    body = response.json()
    assert body["code"] == code, body
    if field is not None:
        assert field in body.get("fields", {}), body
    return body


class Meanwhile:
    """Makes `call` in another thread, for tests where two changes overlap.

    The call gets a database session of its own, closed when it's done, so a failing test leaves no locks behind.
    """

    def __init__(self, session_factory: sessionmaker[Session], call: Callable[[Session], Any]) -> None:
        self.result: Any = None
        self.error: Exception | None = None

        def run() -> None:
            try:
                with session_factory() as db:
                    self.result = call(db)
            except Exception as exc:
                self.error = exc

        self._thread = Thread(target=run, daemon=True)
        self._thread.start()

    def is_waiting(self) -> bool:
        """Still going after half a second, so it must be waiting for a lock."""
        self._thread.join(timeout=0.5)
        return self._thread.is_alive()

    def finish(self) -> None:
        self._thread.join(timeout=10)
        assert not self._thread.is_alive(), "It never finished."
