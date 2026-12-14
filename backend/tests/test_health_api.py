from fastapi.testclient import TestClient


def test_health_endpoint_returns_ok(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_admin_insights_are_not_public(client: TestClient) -> None:
    response = client.get("/api/v1/admin/insights/performance")
    assert response.status_code == 401
    assert response.json()["code"] == "AUTH_REQUIRED"
