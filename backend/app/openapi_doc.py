"""The API documentation as OpenAPI YAML: backend/openapi.yaml.

FastAPI builds the OpenAPI document from the routes and their request and response models. This adds what
FastAPI can't know: the error body every endpoint uses ({code, message, fields}, with 400 for validation
rather than FastAPI's 422), the session cookie, and which routes are public.

Regenerate it after changing a route:

    python -m app.openapi_doc            # writes openapi.yaml
    python -m app.openapi_doc --check    # fails if openapi.yaml is stale (tests/test_openapi.py checks this too)
"""

import argparse
import pathlib
import sys
from typing import Any

import yaml
from fastapi.openapi.utils import get_openapi

from app.config import Settings
from app.factory import API_PREFIX, create_app

OPENAPI_FILE = pathlib.Path(__file__).resolve().parents[1] / "openapi.yaml"

# Routes anyone may call, without a session.
PUBLIC_PATHS = {
    f"{API_PREFIX}/health",
    f"{API_PREFIX}/auth/google",
    f"{API_PREFIX}/auth/register",
    f"{API_PREFIX}/auth/mentor-applications",
    f"{API_PREFIX}/auth/logout",
}

DESCRIPTION = """\
The API behind Mentor Connect, Team 090's Student Mentoring & Career Support Platform.

**Base path.** Every route is under `/api/v1`.

**Signing in.** Everyone signs in with an IITM Google account; there are no passwords.

1. `POST /api/v1/auth/google` with the ID token from Google's button (in development, with `DEV_FAKE_GOOGLE=true`, the
   credential `dev:<email>:<name>` stands in for it).
2. An existing account is logged in: the response sets the `mc_session` cookie (signed, HttpOnly, SameSite=Lax).
3. A first sign-in returns `SIGNUP_REQUIRED` with a 10-minute `signup_token`; send it with the profile form to
   `POST /api/v1/auth/register` (students) or `POST /api/v1/auth/mentor-applications` (mentors).

The email decides the role: a roll number at `xx.study.iitm.ac.in` is a student, `@alumni.iitm.ac.in` is a mentor, and
an allowlisted `@study.iitm.ac.in` address is an admin. Send the cookie on every other call (`credentials: 'include'`).

**Errors.** Every error has the body `{"code", "message", "fields"?}` (the `ApiError` schema). Validation errors are
`400 VALIDATION`, with `fields` naming each bad field. Codes are listed in `frontend/src/api/errors.ts`.

**Times.** Timestamps are ISO 8601 in UTC; the frontend shows them in IST.

**Privacy.** No response carries another user's email or contact details (R7), and admins see counts and statuses,
never message or note content (R9).
"""

ERROR_SCHEMA: dict[str, Any] = {
    "type": "object",
    "description": "The body of every error response.",
    "required": ["code", "message"],
    "properties": {
        "code": {"type": "string", "description": "Machine-readable error code.", "examples": ["VALIDATION", "PENDING_LIMIT"]},
        "message": {"type": "string", "description": "A message that's safe to show the user."},
        "fields": {
            "type": "object",
            "description": "For VALIDATION: the problem with each field, by field name.",
            "additionalProperties": {"type": "string"},
        },
    },
}

ERRORS = {
    "400": "Refused input: `VALIDATION` with `fields`, or another code such as `SIGNUP_EXPIRED`.",
    "401": "Not signed in (`UNAUTHENTICATED`), or the account is suspended or deactivated.",
    "403": "Signed in but not allowed: `FORBIDDEN`, `NOT_VERIFIED`, `EMAIL_NOT_ALLOWED` and the like.",
    "404": "Not found, or not yours to see (`NOT_FOUND`).",
    "409": "Conflicts with the current state: `INVALID_TRANSITION`, or a limit such as `PENDING_LIMIT` or `MENTOR_FULL`.",
}


def _error(description: str) -> dict[str, Any]:
    return {"description": description, "content": {"application/json": {"schema": {"$ref": "#/components/schemas/ApiError"}}}}


def build() -> dict[str, Any]:
    """The OpenAPI document, with the error body, the session cookie and public routes filled in."""
    settings = Settings(_env_file=None, app_env="development", dev_fake_google=True, use_mock_data=False)  # type: ignore[call-arg]
    app = create_app(settings)
    doc = get_openapi(
        title=app.title,
        version=app.version,
        description=DESCRIPTION,
        routes=app.routes,
        servers=[{"url": "http://localhost:8000", "description": "Local development"}],
    )
    components = doc.setdefault("components", {})
    schemas = components.setdefault("schemas", {})
    schemas.pop("HTTPValidationError", None)
    schemas.pop("ValidationError", None)
    schemas["ApiError"] = ERROR_SCHEMA
    components["securitySchemes"] = {
        "session": {
            "type": "apiKey",
            "in": "cookie",
            "name": "mc_session",
            "description": "Set by POST /api/v1/auth/google (or the sign-up calls) and cleared by POST /api/v1/auth/logout.",
        }
    }

    for path, item in doc["paths"].items():
        public = path in PUBLIC_PATHS
        for method, operation in item.items():
            responses = operation.setdefault("responses", {})
            responses.pop("422", None)
            has_input = "requestBody" in operation or bool(operation.get("parameters"))
            wanted = {
                "400": has_input,
                "401": not public,
                "403": not public,
                "404": "{" in path,
                "409": method in ("post", "put", "patch", "delete") and not public,
            }
            for status, description in ERRORS.items():
                if wanted[status]:
                    responses.setdefault(status, _error(description))
            if not public:
                operation["security"] = [{"session": []}]
    return doc


class _Dumper(yaml.SafeDumper):
    """Writes multi-line text, such as descriptions, as readable YAML blocks."""


def _str(dumper: yaml.SafeDumper, value: str) -> yaml.ScalarNode:
    style = "|" if "\n" in value else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", value, style=style)


_Dumper.add_representer(str, _str)


def render() -> str:
    header = "# Generated by `python -m app.openapi_doc` from the FastAPI app. Don't edit by hand.\n"
    return header + yaml.dump(build(), Dumper=_Dumper, sort_keys=False, allow_unicode=True, width=120)


def main() -> None:
    parser = argparse.ArgumentParser(description="Write or check backend/openapi.yaml.")
    parser.add_argument("--check", action="store_true", help="fail if openapi.yaml is stale instead of writing it")
    args = parser.parse_args()
    expected = render()
    if args.check:
        if not OPENAPI_FILE.exists() or OPENAPI_FILE.read_text() != expected:
            sys.exit(f"{OPENAPI_FILE} is stale. Run `python -m app.openapi_doc` and commit it.")
        print(f"{OPENAPI_FILE} is up to date.")
        return
    OPENAPI_FILE.write_text(expected)
    print(f"Wrote {OPENAPI_FILE}")


if __name__ == "__main__":
    main()
