from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


def test_internal_classifier_is_explicit_and_read_only(monkeypatch):
    monkeypatch.setattr(settings, "internal_service_key", "test-only")
    monkeypatch.setattr(settings, "semantic_classifier_provider", "disabled")
    client = TestClient(app)
    path = "/internal/v1/workflows/intent/classify"
    body = {"message": "mình cần bạn giải nghĩa squat", "remainingMs": 900}
    headers = {"X-Internal-Service-Key": "test-only"}
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, json=body, headers=headers).status_code == 503
    monkeypatch.setattr(settings, "semantic_classifier_provider", "simulated")
    result = client.post(path, json=body, headers=headers).json()
    assert result["intent"] == "READ" and result["evidence"] == body["message"]
    body["message"] = "xóa và lưu ngay"
    assert client.post(path, json=body, headers=headers).json()["requiresClarification"]
    assert client.post(path, json={**body, "draftId": "x"}, headers=headers).status_code == 422
