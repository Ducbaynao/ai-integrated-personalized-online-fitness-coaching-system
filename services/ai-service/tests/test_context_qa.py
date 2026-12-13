import json
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import context_qa as qa
from app.api.routes.internal_interpretation import Interpretation

root = Path(__file__).resolve().parents[3] / "reports/agent-conversation-m4.2g-20261213"


def load(n):
    return json.loads((root / (n + ".json")).read_text(encoding="utf8"))


def test_contract():
    for name, model in [("request", qa.Snapshot), ("response", qa.Result)]:
        assert model.model_json_schema() == load(name)
    assert qa.checked(load("answer"), qa.Snapshot(**load("fixture"))).scope == "SESSION"
    with pytest.raises(ValueError):
        Interpretation(**load("fixture"))
    with pytest.raises(ValueError):
        qa.Snapshot(**load("fixture"), targetId="fake")
    assert Interpretation(version="cv13-v3", message="hi", pending=False, domain="UNKNOWN")


@pytest.mark.parametrize(
    "field,value", [("evidence", "không có trong câu"), ("confidence", 0.1), ("value", "99")]
)
def test_field(field, value):
    data = load("answer")
    data["facts"][0][field] = value
    r = qa.checked(data, qa.Snapshot(**load("fixture")))
    assert r.conflicts and len(r.facts) == 1 and r.clarify


@pytest.mark.parametrize("field", ["scope", "target", "operation", "intent", "facts", "version"])
def test_incomplete(field):
    data = load("answer")
    del data[field]
    with pytest.raises(ValueError):
        qa.checked(data, qa.Snapshot(**load("fixture")))


def test_invalid_or_disabled(monkeypatch):
    app = FastAPI()
    app.include_router(qa.router)
    monkeypatch.setattr(qa.settings, "internal_service_key", "synthetic")
    path = "/internal/v1/workflows/intent/interpret/context"
    with TestClient(app) as client:
        assert client.post(path, json=load("fixture")).status_code == 401
        client.headers["X-Internal-Service-Key"] = "synthetic"
        assert client.post(path, json=load("fixture")).status_code == 503
        monkeypatch.setattr(qa.settings, "environment", "qa")

        async def invalid(q):
            return {"targetId": "fake"}

        app.state.synthetic_context = invalid
        assert client.post(path, json=load("fixture")).status_code == 503
        app.state.synthetic_context = qa.fake
        assert client.post(path, json=load("fixture")).json() == load("answer")


@pytest.mark.parametrize(
    "msg,k,values",
    [
        ("tôi có ghế tập và tạ đơn", "equipment", {"BENCH", "WEIGHTS"}),
        ("dị ứng trứng và đậu phộng", "allergy", {"EGG", "PEANUT"}),
        ("nghỉ thứ ba và chủ nhật", "rest", {"TUE", "SUN"}),
        ("tập thứ ba và thứ năm", "weekday", {"TUE", "THU"}),
        ("ăn cơm và đậu", "food", {"RICE", "TOFU"}),
        ("buổi sáng và buổi tối", "window", {"MORNING", "EVENING"}),
        ("tránh chạy và nhảy", "avoid", {"RUN", "JUMP", "RUN_JUMP"}),
    ],
)
def test_many(msg, k, values):
    q = qa.Snapshot(**(load("fixture") | {"message": msg}))
    f = qa.checked(qa.rules(q).model_dump(), q)
    assert {x.value for x in f.facts if x.name == k and not x.negative} == values


def test_timeout_and_recovery(monkeypatch):
    import asyncio

    app = FastAPI()
    app.include_router(qa.router)
    monkeypatch.setattr(qa.settings, "internal_service_key", "synthetic")
    monkeypatch.setattr(qa.settings, "environment", "qa")

    async def slow(query):
        await asyncio.Event().wait()

    app.state.synthetic_context = slow
    path = "/internal/v1/workflows/intent/interpret/context"
    with TestClient(app) as client:
        client.headers["X-Internal-Service-Key"] = "synthetic"
        assert client.post(path, json=load("fixture")).status_code == 503
        app.state.synthetic_context = qa.fake
        assert client.post(path, json=load("fixture")).status_code == 200


def test_interjection_not_intensity():
    assert "intensity" not in qa.extract("ở nhà nhé").slots
    assert qa.extract("tập nhẹ nhé").slots["intensity"] == "LIGHT"
