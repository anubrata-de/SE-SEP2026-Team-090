"""backend/openapi.yaml documents every route and stays in step with the code."""

import re

import pytest
import yaml

from app.openapi_doc import OPENAPI_FILE, render

HTTP_TS = OPENAPI_FILE.parents[1] / "frontend" / "src" / "api" / "http.ts"


def test_openapi_yaml_is_up_to_date() -> None:
    assert OPENAPI_FILE.read_text() == render(), "Run `python -m app.openapi_doc` and commit backend/openapi.yaml."


def test_routes_carry_the_error_body_and_the_session_cookie() -> None:
    doc = yaml.safe_load(OPENAPI_FILE.read_text())
    paths = doc["paths"]
    assert {"/api/v1/auth/google", "/api/v1/me", "/api/v1/mentors", "/api/v1/requests/{request_id}/accept"} <= set(paths)

    accept = paths["/api/v1/requests/{request_id}/accept"]["post"]
    assert accept["security"] == [{"session": []}]
    assert {"401", "404", "409"} <= set(accept["responses"])
    assert accept["responses"]["409"]["content"]["application/json"]["schema"] == {"$ref": "#/components/schemas/ApiError"}

    google = paths["/api/v1/auth/google"]["post"]
    assert "security" not in google and "401" not in google["responses"]
    # Validation errors are 400 {code, message, fields}, never FastAPI's 422.
    assert "422" not in yaml.safe_dump(paths) and "HTTPValidationError" not in doc["components"]["schemas"]


@pytest.mark.skipif(not HTTP_TS.exists(), reason="the frontend isn't checked out")
def test_every_call_the_frontend_makes_has_a_route() -> None:
    def generic(path: str) -> str:
        return re.sub(r"\$?\{[^}]+\}", "{}", path)

    routes = {
        (method, generic(path.removeprefix("/api/v1")))
        for path, item in yaml.safe_load(OPENAPI_FILE.read_text())["paths"].items()
        for method in item
    }
    source = HTTP_TS.read_text()
    calls = {
        ("delete" if method == "del" else method, generic(path))
        for method, _, path in re.findall(r"\b(get|post|put|patch|del)\((['`])(/.*?)\2", source)
    }
    assert len(calls) > 70
    assert calls <= routes, sorted(calls - routes)
