from fastapi.testclient import TestClient


def test_admin_insights_are_not_public(client: TestClient) -> None:
    response = client.get("/api/v1/admin/insights/performance")
    assert response.status_code == 401
