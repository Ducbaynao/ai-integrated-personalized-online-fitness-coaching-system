from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_retired_text_estimator_has_no_internal_route() -> None:
    path = "/internal/v1/food-text-estimates/generate"
    assert path not in app.openapi()["paths"]
    assert client.post(path, json={}).status_code == 404
