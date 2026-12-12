import pytest
from pydantic import ValidationError

from app.config import Settings
from app.errors import ApiError
from app.modules.accounts.constants import Role
from app.modules.auth.email_rules import role_for_identity
from app.modules.auth.google import GoogleIdentity, identity_from_claims
from tests.helpers import ADMIN_EMAIL, make_settings


def _identity(email: str, *, hd: str | None = "from-email", verified: bool = True) -> GoogleIdentity:
    return GoogleIdentity(
        sub="sub",
        email=email,
        email_verified=verified,
        hosted_domain=email.partition("@")[2] if hd == "from-email" else hd,
        name="Asha",
        picture=None,
    )


@pytest.mark.parametrize(
    ("email", "role"),
    [
        ("23f1000123@ds.study.iitm.ac.in", Role.STUDENT),
        ("21f3004567@ds.study.iitm.ac.in", Role.STUDENT),
        ("22ds1000456@es.study.iitm.ac.in", Role.STUDENT),
        ("21f100045@ds.study.iitm.ac.in", Role.STUDENT),
        ("jane.doe@alumni.iitm.ac.in", Role.MENTOR),
        ("jane_doe2@alumni.iitm.ac.in", Role.MENTOR),
        (ADMIN_EMAIL, Role.ADMIN),
    ],
)
def test_email_structure_decides_the_role(email: str, role: Role) -> None:
    assert role_for_identity(_identity(email), make_settings()) is role


@pytest.mark.parametrize(
    "identity",
    [
        _identity("23f1000123@study.iitm.ac.in"),  # Roll number on the wrong domain.
        _identity("1234@ds.study.iitm.ac.in"),  # Neither structure.
        _identity("23x1000123@ds.study.iitm.ac.in"),  # Neither f nor ds.
        _identity("jane.doe@study.iitm.ac.in"),  # A staff address that isn't on the admin list.
        _identity("jane.doe@ds.study.iitm.ac.in"),  # A name on a student domain.
        _identity("asha@gmail.com", hd=None),  # Personal Google account.
        _identity("asha@iitm.ac.in"),  # IITM, but not an allowed Workspace domain.
        _identity("23f1000123@ds.study.iitm.ac.in", hd=None),  # IITM address without the Workspace claim.
        _identity("23f1000123@ds.study.iitm.ac.in", verified=False),
    ],
)
def test_other_accounts_are_not_allowed(identity: GoogleIdentity) -> None:
    with pytest.raises(ApiError) as caught:
        role_for_identity(identity, make_settings())
    assert caught.value.code == "EMAIL_NOT_ALLOWED"


def test_identity_from_google_claims() -> None:
    identity = identity_from_claims(
        {
            "sub": "1234",
            "email": "23F1000123@DS.Study.IITM.ac.in",
            "email_verified": True,
            "hd": "ds.study.iitm.ac.in",
            "name": "Asha Rao",
            "picture": "https://lh3.googleusercontent.com/a/photo",
        }
    )
    assert identity.email == "23f1000123@ds.study.iitm.ac.in"
    assert identity.email_verified is True
    assert identity.picture == "https://lh3.googleusercontent.com/a/photo"


def test_requires_a_google_client_id() -> None:
    with pytest.raises(ValidationError, match="GOOGLE_CLIENT_ID"):
        make_settings(google_client_id="")


def test_production_refuses_dev_fake_google() -> None:
    with pytest.raises(ValidationError, match="DEV_FAKE_GOOGLE"):
        make_settings(app_env="production", dev_fake_google=True, secret_key="x" * 40, session_https_only=True)


def test_production_needs_a_real_secret_and_https_cookies() -> None:
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        make_settings(app_env="production")
    with pytest.raises(ValidationError, match="SESSION_HTTPS_ONLY"):
        make_settings(app_env="production", secret_key="x" * 40)


def test_cors_wildcard_is_refused() -> None:
    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        make_settings(cors_origins=["*"])


def test_lists_can_be_comma_separated_in_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client")
    monkeypatch.setenv("ADMIN_EMAILS", "A.Admin@study.iitm.ac.in, b.admin@study.iitm.ac.in")
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173,https://mentor.example")
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.admin_emails == ["a.admin@study.iitm.ac.in", "b.admin@study.iitm.ac.in"]
    assert settings.cors_origins == ["http://localhost:5173", "https://mentor.example"]


@pytest.mark.parametrize(
    "url",
    [
        "postgres://user:secret@db.example:5432/mentor_connect",
        "postgresql://user:secret@db.example:5432/mentor_connect",
        "postgresql+psycopg://user:secret@db.example:5432/mentor_connect",
    ],
)
def test_postgres_urls_use_psycopg(url: str) -> None:
    assert make_settings(database_url=url).database_url == "postgresql+psycopg://user:secret@db.example:5432/mentor_connect"


@pytest.mark.parametrize("url", ["sqlite:///./mentor_connect.db", "mysql://user@localhost/db", "localhost:5432"])
def test_other_databases_are_refused(url: str) -> None:
    with pytest.raises(ValidationError, match="PostgreSQL"):
        make_settings(database_url=url)
