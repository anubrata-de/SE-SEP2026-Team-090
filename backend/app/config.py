"""Settings, read from environment variables or backend/.env."""

import re
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

DEV_SECRET_KEY = "dev-only-secret-change-me"
# The local database from the README's setup steps.
DEV_DATABASE_URL = "postgresql+psycopg://mentor_connect:mentor_connect@localhost:5432/mentor_connect"
_POSTGRES_SCHEMES = ("postgresql+psycopg", "postgresql", "postgres")

# A list that can be written in the environment as "a,b,c".
CommaList = Annotated[list[str], NoDecode]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"
    # Port for `python -m app`. The frontend's VITE_API_BASE_URL must use the same one.
    port: int = 8000
    # PostgreSQL. Plain postgres:// and postgresql:// URLs, as Neon and Supabase give them, work too.
    database_url: str = DEV_DATABASE_URL
    secret_key: str = DEV_SECRET_KEY

    # Origins that may call the API with cookies. "*" isn't allowed with credentials.
    cors_origins: CommaList = ["http://localhost:5173"]

    session_cookie_name: str = "mc_session"
    session_max_age_seconds: int = 7 * 24 * 60 * 60
    session_https_only: bool = False

    google_client_id: str = ""
    # Local development only: "dev:<email>[:<name>]" counts as a verified Google account. With
    # GOOGLE_CLIENT_ID set too, real Google sign-in keeps working alongside it.
    dev_fake_google: bool = False
    signup_token_ttl_seconds: int = 10 * 60

    # Every account signs in with an IITM Google Workspace account. The `hd` claim must be one of
    # these domains or a subdomain of one (ds.study.iitm.ac.in), and the address decides the role.
    allowed_google_domains: CommaList = ["study.iitm.ac.in", "alumni.iitm.ac.in"]
    # Students: roll number (year, f or ds, 6 or 7 digits) at a programme subdomain,
    # e.g. 23f1000123@ds.study.iitm.ac.in or 22ds1000456@es.study.iitm.ac.in
    student_email_pattern: str = r"\d{2}(f|ds)\d{6,7}@[a-z]{2}\.study\.iitm\.ac\.in"
    # Mentors: their IITM alumni address, e.g. jane.doe@alumni.iitm.ac.in
    mentor_email_pattern: str = r"[a-z0-9][a-z0-9._-]*@alumni\.iitm\.ac\.in"
    # Admins: a staff address, e.g. mentoring.admin@study.iitm.ac.in, and listed in ADMIN_EMAILS.
    # Nobody can sign up as one.
    admin_email_pattern: str = r"[a-z0-9][a-z0-9._-]*@study\.iitm\.ac\.in"
    admin_emails: CommaList = []

    # Rule numbers such as mentor capacity aren't here: they're admin-editable settings (app/modules/rules, R14).

    # How often the scheduled jobs (request expiry and reminders) run in the background. 0 turns the
    # background loop off; the jobs still run before every read that depends on them.
    job_interval_seconds: float = 300

    # Development only: the API answers from MOCK_DATA_DIR (<table>.json files, gitignored) instead of
    # PostgreSQL. Fill the folder with `npm run export:mock-data` in frontend/.
    use_mock_data: bool = False
    mock_data_dir: str = "mock_data"

    # AI writing help (app/modules/ai). Any OpenAI-compatible chat API: Groq, Gemini, Cloudflare Workers AI,
    # AI Pipe. The fallback is tried when the main one is out of free quota or down. With neither set, AI is off
    # and the frontend hides its buttons.
    ai_base_url: str = ""
    ai_api_key: str = ""
    ai_model: str = ""
    # Sent as reasoning_effort when set ("low" suits gpt-oss and Gemini); some providers refuse it.
    ai_reasoning_effort: str = ""
    ai_fallback_base_url: str = ""
    ai_fallback_api_key: str = ""
    ai_fallback_model: str = ""
    ai_fallback_reasoning_effort: str = ""
    # AI calls each person may make per day (UTC), so one person can't use up the shared free quota.
    ai_daily_limit: int = 30
    ai_timeout_seconds: float = 25

    @field_validator("database_url")
    @classmethod
    def _postgres_with_psycopg(cls, url: str) -> str:
        scheme, separator, rest = url.partition("://")
        if not separator or scheme not in _POSTGRES_SCHEMES:
            raise ValueError(f"DATABASE_URL must be a PostgreSQL URL, such as {DEV_DATABASE_URL}")
        return f"postgresql+psycopg://{rest}"  # The driver in requirements.txt (psycopg 3).

    @field_validator("cors_origins", "allowed_google_domains", "admin_emails", mode="before")
    @classmethod
    def _split_commas(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator("allowed_google_domains", "admin_emails")
    @classmethod
    def _lowercase(cls, value: list[str]) -> list[str]:
        return [item.lower() for item in value]

    @field_validator("student_email_pattern", "mentor_email_pattern", "admin_email_pattern")
    @classmethod
    def _valid_regex(cls, value: str) -> str:
        try:
            re.compile(value)
        except re.error as exc:
            raise ValueError(f"Invalid regular expression: {exc}") from exc
        return value

    @model_validator(mode="after")
    def _check_safety(self) -> "Settings":
        if self.dev_fake_google and self.app_env == "production":
            raise ValueError("DEV_FAKE_GOOGLE must be false in production.")
        if self.use_mock_data and self.app_env == "production":
            raise ValueError("USE_MOCK_DATA must be false in production.")
        if not self.dev_fake_google and not self.google_client_id:
            raise ValueError("Set GOOGLE_CLIENT_ID, or DEV_FAKE_GOOGLE=true for local development.")
        if "*" in self.cors_origins:
            raise ValueError("CORS_ORIGINS can't be '*' because the API uses cookies. List the frontend origins.")
        if self.app_env == "production":
            if self.secret_key == DEV_SECRET_KEY or len(self.secret_key) < 32:
                raise ValueError("Set SECRET_KEY to a random value of at least 32 characters.")
            if not self.session_https_only:
                raise ValueError("SESSION_HTTPS_ONLY must be true in production.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
