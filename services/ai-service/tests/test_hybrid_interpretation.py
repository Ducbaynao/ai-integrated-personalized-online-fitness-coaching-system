import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from smoke_worker import answer

from app.api.routes import internal_interpretation as v3
from app.core.smoke_session import MESSAGES


def fixture(index):
    return {
        **answer(index),
        "version": v3.VERSION,
        "availability": [],
        "planWeekOrdinal": None,
        "explicitAction": False,
    }


def test_interpretation_is_private_and_fixture_only(monkeypatch):
    app = FastAPI()
    app.include_router(v3.router)
    client = TestClient(app)
    monkeypatch.setattr(v3.settings, "environment", "qa")
    monkeypatch.setattr(v3.settings, "internal_service_key", "test-hybrid")
    path = "/internal/v1/workflows/intent/interpret"
    headers = {"X-Internal-Service-Key": "test-hybrid"}
    data = {"version": v3.VERSION, "message": MESSAGES[0], "domain": "WORKOUT", "pending": False}
    assert client.post(path, json=data).status_code == 401
    assert client.post(path, json=data, headers=headers).status_code == 503
    calls = []

    async def fake(body):
        calls.append(body)
        return json.dumps(fixture(1))

    app.state.synthetic_interpreter = fake
    assert client.post(path, json={**data, "draftId": "x"}, headers=headers).status_code == 422
    assert client.post(path, json=data, headers=headers).json() == fixture(1)
    assert len(calls) == 1 and json.loads(calls[0]["input"]) == data
    assert "tools" not in calls[0] and calls[0]["text"]["format"]["strict"]
    assert len(json.dumps(calls[0]).encode()) < 15360


def test_corrected_absence():
    p = fixture(2)
    assert v3.checked(json.dumps(p), MESSAGES[1]).slots[1].negated
    p["negated"] = False
    with pytest.raises(ValueError, match="inconsistent"):
        v3.checked(json.dumps(p), MESSAGES[1])


def test_grouped_availability():
    p = fixture(3)
    p["slots"] = []
    p["availability"] = [
        {
            "weekday": "WEDNESDAY",
            "relativeWeek": 1,
            "status": "UNAVAILABLE",
            "evidence": "thứ tư tuần sau tôi bận",
        },
        {
            "weekday": "THURSDAY",
            "relativeWeek": None,
            "status": "AVAILABLE",
            "evidence": "thứ năm thì tôi rảnh",
        },
    ]
    assert v3.checked(json.dumps(p), MESSAGES[2]).availability[1].relativeWeek is None
    with pytest.raises(ValueError, match="action"):
        v3.checked(json.dumps({**p, "explicitAction": True}), MESSAGES[2])
    p["slots"] = [{**answer(3)["slots"][0], "name": "dayOrdinal", "value": "4"}]
    with pytest.raises(ValueError, match="ordinal"):
        v3.checked(json.dumps(p), MESSAGES[2])
    p["slots"] = []
    for key, value in [("weekday", "FRIDAY"), ("status", "UNAVAILABLE"), ("relativeWeek", 1)]:
        altered = {**p, "availability": [{**p["availability"][1], key: value}]}
        with pytest.raises(ValueError, match="availability"):
            v3.checked(json.dumps(altered), MESSAGES[2])
    p["availability"][1]["evidence"] = "made up"
    with pytest.raises(ValueError, match="availability"):
        v3.checked(json.dumps(p), MESSAGES[2])


def test_ordinals_are_bound_to_the_right_unit_and_number():
    proposal = fixture(3)
    proposal["slots"] = []
    proposal["planWeekOrdinal"] = 2
    assert v3.checked(json.dumps(proposal), "Tuần thứ hai của giáo án").planWeekOrdinal == 2
    with pytest.raises(ValueError, match="ordinal"):
        v3.checked(json.dumps(proposal), "Thứ hai tuần sau")
    for name, evidence in [("sessionOrdinal", "Buổi tập thứ tư"), ("dayOrdinal", "Ngày thứ tư")]:
        slot = {**answer(3)["slots"][0], "evidence": evidence, "name": name, "value": "4"}
        data = {**proposal, "planWeekOrdinal": None, "slots": [slot]}
        assert v3.checked(json.dumps(data), evidence).slots[0].value == "4"
        slot["value"] = "5"
        with pytest.raises(ValueError, match="ordinal"):
            v3.checked(json.dumps(data), evidence)
