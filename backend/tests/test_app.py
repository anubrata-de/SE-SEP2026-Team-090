from fastapi.testclient import TestClient

from tests.helpers import FRONTEND


def test_health(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_routes_live_under_api_v1(client: TestClient) -> None:
    assert client.get("/health").status_code == 404
    assert client.get("/api/health").status_code == 404


def test_unknown_route_uses_the_error_shape(client: TestClient) -> None:
    response = client.get("/api/v1/nothing-here")
    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"


def test_cors_preflight_allows_the_frontend_with_cookies(client: TestClient) -> None:
    response = client.options(
        "/api/v1/me",
        headers={
            "Origin": FRONTEND,
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND
    assert response.headers["access-control-allow-credentials"] == "true"


def test_cors_refuses_other_origins(client: TestClient) -> None:
    preflight = client.options(
        "/api/v1/auth/google",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert preflight.status_code == 400
    assert "access-control-allow-origin" not in preflight.headers

    simple = client.get("/api/v1/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in simple.headers


def test_error_responses_carry_cors_headers(client: TestClient) -> None:
    response = client.get("/api/v1/me", headers={"Origin": FRONTEND})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == FRONTEND
