import asyncio
import json
import sqlite3
from contextlib import closing

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from smoke_worker import answer, configure, settings, shadow

from app.core import qa_budget as budget
from app.core.smoke_session import MESSAGES, MODEL, Session, initialize, size


@pytest.fixture
def run(tmp_path, monkeypatch):
    root = tmp_path / "session"
    initialize(root)
    for key in type(settings).model_fields:
        monkeypatch.setattr(settings, key, getattr(settings, key))
    configure(root)
    monkeypatch.setattr(budget, "_session", None)
    session = Session(root)
    budget.bind_smoke(session)
    return session


@pytest.mark.parametrize("text", [*MESSAGES, "ắ🙂🧘" * 400, '\n"\\' * 400, "A" * 1200])
def test_full_envelope(run, text):
    query = shadow.Query(message=text)
    body = shadow.build_request(query)
    assert len(text.encode()) < size(body) < 15360
    assert body["reasoning_effort"] == "none"
    with pytest.raises(HTTPException):
        asyncio.run(shadow.analyze(query))
    with pytest.raises(ValidationError):
        shadow.Query(message="a" * 1201)
    body["response_format"]["json_schema"]["schema"]["description"] = "🙂" * 4096
    with pytest.raises(httpx.RequestError):
        budget.reserve("shadow", shadow.ENDPOINT, body)


def test_ledger_and_scope(run):
    body = shadow.build_request(shadow.Query(message=MESSAGES[0]))
    for task in (
        "read",
        "knowledge",
        "nutrition",
        "workout",
        "embedding",
        "agent",
        "rerank",
        "inbody",
        "vision",
    ):
        with pytest.raises(httpx.RequestError):
            budget.reserve(task, shadow.ENDPOINT, body)
    with pytest.raises(FileExistsError):
        initialize(run.path.parent)
    settings.semantic_qa_ledger = str(run.path.with_name("another.db"))
    with pytest.raises(ValueError):
        budget.reserve("shadow", shadow.ENDPOINT, body)
    settings.semantic_qa_ledger = str(run.path)
    run.path.rename(run.path.with_suffix(".old"))
    with pytest.raises(FileNotFoundError):
        budget.reserve("shadow", shadow.ENDPOINT, body)
    assert not run.path.exists()


@pytest.mark.parametrize(
    "failure", ["timeout", "cancel", 429, 503, "usage", "model", "schema", "redirect"]
)
def test_failed_attempt_never_reopens(run, failure):
    calls = []
    query = shadow.Query(message=MESSAGES[0])

    def fake(request):
        calls.append(run.dispatch(request, shadow.build_request(query)))
        if failure == "timeout":
            raise httpx.ReadTimeout("fake")
        if failure == "cancel":
            raise asyncio.CancelledError
        if failure == "redirect":
            return httpx.Response(307, headers={"Location": "https://example.invalid"})
        return httpx.Response(
            failure if isinstance(failure, int) else 200,
            json={
                "model": MODEL + "-unknown" if failure == "model" else MODEL,
                "usage": None
                if failure == "usage"
                else {"prompt_tokens": 5, "completion_tokens": 4},
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "content": "{}" if failure == "schema" else json.dumps(answer(1))
                        },
                    }
                ],
            },
        )

    for _ in range(2):
        with pytest.raises((HTTPException, asyncio.CancelledError)):
            asyncio.run(shadow.analyze(query, httpx.MockTransport(fake)))
    assert calls == [1]
    with closing(sqlite3.connect(run.path)) as db:
        assert db.execute("select calls,spent,locked from quota").fetchone() == (1, 2439, 1)


def _compete(root, barrier, results):
    configure(root)
    budget.bind_smoke(Session(root))
    body = shadow.build_request(shadow.Query(message=MESSAGES[0]))
    barrier.wait(timeout=15)
    try:
        budget.reserve("shadow", shadow.ENDPOINT, body)
        results.put(True)
    except httpx.RequestError:
        results.put(False)


def test_two_processes_one_reservation(run):
    import multiprocessing

    ctx = multiprocessing.get_context("spawn")
    results = ctx.Queue()
    barrier = ctx.Barrier(2)
    workers = [
        ctx.Process(target=_compete, args=(run.path.parent, barrier, results)) for _ in range(2)
    ]
    for p in workers:
        p.start()
    for p in workers:
        p.join(25)
        assert p.exitcode == 0
    assert sorted(results.get(timeout=2) for _ in workers) == [False, True]


def test_byte_boundary(run):
    body = shadow.build_request(shadow.Query(message=MESSAGES[0]))
    body["padding"] = ""
    body["padding"] = "x" * (15360 - len(json.dumps(body, ensure_ascii=False).encode()))
    with pytest.raises(httpx.RequestError):
        budget.reserve("shadow", shadow.ENDPOINT, {**body, "padding": body["padding"] + "x"})
    assert budget.reserve("shadow", shadow.ENDPOINT, body)[2] == 1
