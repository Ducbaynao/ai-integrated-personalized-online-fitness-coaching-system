import asyncio
import json
import os
import sqlite3
import time
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import internal_shadow as sh
from app.core import qa_budget as guard
from app.core.config import settings
from app.core.model_profiles import ENDPOINT, TEXT

FIXTURES = (
    Path(__file__).resolve().parents[3] / "reports/agent-conversation-m4.2b-20261213/technical.json"
)


@pytest.fixture
def qa(monkeypatch, tmp_path):
    for key, value in {
        "environment": "qa",
        "semantic_qa_approved": True,
        "semantic_qa_model": TEXT,
        "semantic_qa_ledger": str(tmp_path / "run.db"),
        "semantic_qa_requests": 12,
        "semantic_qa_input_micros_per_million": 150000,
        "semantic_qa_output_micros_per_million": 600000,
        "semantic_qa_budget_micros": 200000,
        "qa_shadow_enabled": True,
        "qa_shadow_model": TEXT,
        "qa_task_limits": {"shadow": 11, "read": 1, "nutrition": 2, "workout": 1, "knowledge": 1},
        "internal_service_key": "qa-only",
        "openai_api_url": ENDPOINT,
        "openai_store": False,
        "openai_api_key": settings.openai_api_key.__class__("test-only"),
    }.items():
        monkeypatch.setattr(settings, key, value)
    return {"model": TEXT, "max_completion_tokens": 100, "store": False}


def result():
    return {"model": TEXT, "usage": {"prompt_tokens": 20, "completion_tokens": 10}}


def test_shadow_http(qa, monkeypatch):
    fixtures = json.loads(FIXTURES.read_text(encoding="utf8"))
    calls = []

    def provider(request):
        body = json.loads(request.content)
        assert "tools" not in body and body["response_format"]["json_schema"]["strict"]
        assert str(request.url) == ENDPOINT
        row = fixtures[len(calls)]
        assert body["messages"][1]["content"] == row["text"]
        calls.append(1)
        return httpx.Response(
            200,
            json={
                **result(),
                "choices": [
                    {"finish_reason": "stop", "message": {"content": json.dumps(row["expected"])}}
                ],
            },
        )

    original = sh.analyze
    monkeypatch.setattr(sh, "analyze", lambda query: original(query, httpx.MockTransport(provider)))
    app = FastAPI()
    app.include_router(sh.router)
    endpoint = "/internal/v1/qa/intent-shadow"
    client = TestClient(app)
    assert client.post(endpoint, json={"message": "x"}).status_code == 401
    headers = {"X-Internal-Service-Key": "qa-only"}
    assert (
        client.post(endpoint, json={"message": "x", "model": "other"}, headers=headers).status_code
        == 422
    )
    events = []
    for row in fixtures:
        start = time.perf_counter()
        response = client.post(endpoint, headers=headers, json={"message": row["text"]})
        assert response.json() == row["expected"]
        events.append(
            {
                "raw": response.text,
                "requests": 1,
                "ms": (time.perf_counter() - start) * 1000,
                "tokens": None,
                "usd": None,
                "mutation": None,
            }
        )
    if os.environ.get("EXPORT_TECHNICAL_SHADOW") == "true":
        output = FIXTURES.parents[2] / "services/backend/target/shadow-fake.json"
        output.write_text(json.dumps(events, ensure_ascii=False), encoding="utf8")
    assert len(calls) == 11
    assert client.post(endpoint, headers=headers, json={"message": "x"}).status_code == 503
    assert len(calls) == 11


@pytest.mark.parametrize(
    "field,value",
    [
        ("name", "draftId"),
        ("value", "18:00"),
        ("confidence", 2),
        ("evidence", "absent"),
        ("scope", "GLOBAL"),
    ],
)
def test_reject_invention(field, value):
    row = json.loads(FIXTURES.read_text(encoding="utf8"))[1]
    slot = row["expected"]["slots"][0]
    if field == "value":
        slot["name"] = "preferredTime"
    slot[field] = value
    with pytest.raises(ValueError):
        sh.validate(json.dumps(row["expected"]), row["text"])


def test_shared_quota(qa, monkeypatch):
    calls = []

    def fake(request):
        calls.append(1)
        return httpx.Response(200, json=result())

    monkeypatch.setattr(settings, "semantic_qa_requests", 3)
    with httpx.Client(transport=httpx.MockTransport(fake)) as client:
        guard.post("nutrition", client, ENDPOINT, json=qa)
        guard.post("nutrition", client, ENDPOINT, json=qa)
        with pytest.raises(httpx.RequestError):
            guard.post("nutrition", client, ENDPOINT, json=qa)
        guard.post("workout", client, ENDPOINT, json=qa)
    with (
        httpx.Client(transport=httpx.MockTransport(fake)) as restarted,
        pytest.raises(httpx.RequestError),
    ):
        guard.post("read", restarted, ENDPOINT, json=qa)
    assert len(calls) == 3
    with sqlite3.connect(settings.semantic_qa_ledger) as db:
        assert db.execute(
            "SELECT sum(prompt),sum(completion),sum(actual) FROM attempts"
        ).fetchone() == (60, 30, 27)


@pytest.mark.parametrize(
    "mode", ["wrong", "missing", "timeout", "429", "stop", "revocation", "mutation", "drift"]
)
def test_fuse(qa, monkeypatch, mode):
    calls = []

    def fake(request):
        calls.append(1)
        data = result()
        if mode == "wrong":
            data["model"] = "other"
        if mode == "missing":
            del data["usage"]
        if mode == "timeout":
            raise httpx.ReadTimeout("offline")
        if mode == "429":
            return httpx.Response(429)
        if mode == "drift":
            monkeypatch.setattr(settings, "semantic_qa_requests", 99)
        if mode == "revocation":
            monkeypatch.setattr(settings, "semantic_qa_approved", False)
        if mode in ("stop", "mutation"):
            guard.stop()
        return httpx.Response(200, json=data)

    async def attempt():
        async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
            with pytest.raises(httpx.HTTPError):
                await guard.apost("knowledge", client, ENDPOINT, json=qa)

    asyncio.run(attempt())
    with pytest.raises(httpx.RequestError):
        guard.reserve("nutrition", ENDPOINT, qa)
    assert len(calls) == 1


def test_disallowed_tasks(qa):
    for task in ("vision", "agent", "rerank", "embedding", "blocked"):
        with pytest.raises(httpx.RequestError):
            guard.reserve(task, ENDPOINT, qa)
    for payload in (
        {**qa, "model": "other"},
        {**qa, "max_completion_tokens": 9999},
        {**qa, "messages": ["x" * 40000]},
    ):
        with pytest.raises(httpx.RequestError):
            guard.reserve("workout", ENDPOINT, payload)


def test_new_model_explicit_shadow_only(qa, monkeypatch):
    monkeypatch.setattr(settings, "semantic_qa_model", "gpt-6-luna")
    monkeypatch.setattr(settings, "qa_shadow_model", "gpt-6-luna")
    row = json.loads(FIXTURES.read_text(encoding="utf8"))[0]

    def fake(request):
        assert json.loads(request.content)["reasoning_effort"] == "none"
        return httpx.Response(
            200,
            json={
                **result(),
                "model": "gpt-6-luna",
                "choices": [
                    {"finish_reason": "stop", "message": {"content": json.dumps(row["expected"])}}
                ],
            },
        )

    got = asyncio.run(sh.analyze(sh.Query(message=row["text"]), httpx.MockTransport(fake)))
    assert got.intent == "CREATE"
    with pytest.raises(httpx.RequestError):
        guard.reserve("read", ENDPOINT, {**qa, "model": "gpt-6-luna"})


def test_evaluation_does_not_reward_invalid_or_invented_slots():
    from app.services.shadow_evaluator import evaluate

    row = json.loads(FIXTURES.read_text(encoding="utf8"))[1]
    parser = {**row["expected"], "slots": {"preferredTime": "18:00"}}
    report = evaluate([row], [parser], [{"raw": "{}", "requests": 1}])
    assert report["cases"][0]["parser"]["unsupported"]
    assert not report["cases"][0]["valid"]
    assert report["metrics"]["shadow"]["intent"] == 0
    assert report["mutations"] is None


def test_restart_and_remaining_one(qa, monkeypatch):
    import importlib

    monkeypatch.setattr(settings, "semantic_qa_requests", 1)
    ticket = guard.reserve("workout", ENDPOINT, qa)
    guard.settle(ticket, result())
    restarted = importlib.reload(guard)
    with pytest.raises(httpx.RequestError):
        restarted.reserve("nutrition", ENDPOINT, qa)
    monkeypatch.setattr(settings, "semantic_qa_requests", 99)
    with pytest.raises(httpx.RequestError):
        restarted.reserve("nutrition", ENDPOINT, qa)


def test_simultaneous_budget_last_slot(qa, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    monkeypatch.setattr(settings, "semantic_qa_requests", 1)
    gate = Barrier(2)

    def run(task):
        gate.wait(timeout=3)
        try:
            ticket = guard.reserve(task, ENDPOINT, qa)
        except httpx.RequestError:
            return False
        guard.settle(ticket, result())
        return True

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sum(pool.map(run, ["workout", "nutrition"])) == 1
