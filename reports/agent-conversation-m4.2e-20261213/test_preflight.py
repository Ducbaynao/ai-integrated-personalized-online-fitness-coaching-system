import asyncio
import json
import sqlite3
from contextlib import closing

import httpx
import pytest

import runner as r
from score import compare


def reply():
    # Constant technical fixture, independent of all dataset labels.
    return {
        "version": "cv13-v3",
        "intent": "UNKNOWN",
        "domain": "UNKNOWN",
        "scope": "UNKNOWN",
        "slots": [],
        "negated": False,
        "correction": False,
        "requiresClarification": True,
        "missingInformation": ["intent"],
        "availability": [],
        "planWeekOrdinal": None,
        "explicitAction": False,
    }


def transport(root, seen, mode="ok"):
    rows = r.preflight()

    def handler(request):
        i = len(seen)
        seen.append(request.url.path)
        assert request.method == "POST" and str(request.url) == (
            r.qa.BASE if i % 2 else r.qa.COUNT
        )
        body = json.loads(request.content)
        assert set(body) == {"input", "instructions", "model", "reasoning", "text"} | (
            {"store", "service_tier", "max_output_tokens"} if i % 2 else set()
        )
        assert json.loads(body["input"]) == rows[i // 2]["query"]
        assert body["text"]["format"]["schema"] == r.v3.Proposal.model_json_schema()
        assert (
            not {"original", "labels", "expected", "history", "id", "turns"}
            & json.loads(body["input"]).keys()
        )
        if mode == "stop":
            (root / "session.db.stop").touch()
        if mode == "timeout":
            raise httpx.ReadTimeout("mock")
        if mode == "429":
            return httpx.Response(429)
        if mode == "redirect":
            return httpx.Response(307, headers={"Location": "https://example.invalid"})
        if i % 2 == 0:
            return httpx.Response(
                200,
                json={
                    "object": "response.input_tokens",
                    "input_tokens": 16385 if mode == "cap" else 50,
                },
            )
        p = reply()
        if mode == "invalid":
            p["draftId"] = "1"
        if mode == "negation":
            p["slots"] = [
                {
                    "name": "equipment",
                    "value": "x",
                    "scope": "PLAN",
                    "evidence": "tập",
                    "negated": True,
                    "correction": False,
                    "confidence": 0.5,
                    "requiresClarification": False,
                }
            ]
        data = {
            "model": r.MODEL,
            "status": "completed",
            "usage": {"input_tokens": 50, "output_tokens": 40, "total_tokens": 90},
            "output": [
                {
                    "type": "message",
                    "role": "assistant",
                    "status": "completed",
                    "content": [{"type": "output_text", "text": json.dumps(p)}],
                }
            ],
        }
        if mode == "model":
            data["model"] = "other"
        if mode == "usage":
            del data["usage"]
        if mode == "limit":
            data["usage"].update(output_tokens=2401, total_tokens=2451)
        if mode == "count":
            data["usage"]["input_tokens"] = 55
        if mode == "tools":
            data["output"] = [{"type": "function_call"}]
        return httpx.Response(200, json=data)

    return httpx.MockTransport(handler)


def test_twenty(tmp_path):
    root = tmp_path / "mock"
    run = r.start(root)
    seen = []
    asyncio.run(run.execute(transport(root, seen)))
    assert len(seen) == 40
    events, ledger = r.replay(root)
    assert ledger["reservedMicro"] == 56780 and len(events) == 20
    report = compare(events, ledger, "MOCK_INFRA_ONLY")
    assert set(report["lanes"]) == set("ABCD")
    assert len(report["cases"]) == 20
    assert all(x["B"]["predicted"]["intent"] == "UNKNOWN" for x in report["cases"])
    assert sum(x["A"]["status"] == "CONTEXT_INSUFFICIENT" for x in report["cases"]) == 4
    assert sum(x["turns"] == 2 for x in run.rows) == 5
    assert (root / "session.db.stop").exists()
    with pytest.raises(ValueError):
        r.Benchmark(root)
    with pytest.raises(ValueError):
        r.start(root)
    with closing(sqlite3.connect(root / "session.db")) as db:
        assert db.execute("select count(distinct case_id) from calls").fetchone() == (
            20,
        )
        with db:
            db.execute("update calls set result_hash='bad' where id=3")
    with pytest.raises(ValueError):
        r.replay(root)
    assert not r.LIVE.exists()
    r.preflight()


@pytest.mark.parametrize(
    ("mode", "calls"),
    [
        ("429", 1),
        ("redirect", 1),
        ("timeout", 1),
        ("stop", 1),
        ("cap", 1),
        ("usage", 2),
        ("count", 2),
        ("limit", 2),
        ("model", 2),
        ("invalid", 2),
        ("negation", 2),
        ("tools", 2),
    ],
)
def test_stop(tmp_path, mode, calls):
    root = tmp_path / "mock"
    run = r.start(root)
    seen = []
    with pytest.raises((ValueError, httpx.ReadTimeout)):
        asyncio.run(run.execute(transport(root, seen, mode)))
    assert len(seen) == calls
    assert (root / "session.db.stop").exists()
    with pytest.raises(ValueError):
        r.Benchmark(root)
    assert r.replay(root)[1]["reservedMicro"] == (2839 if calls == 2 else 0)


def test_quota_and_digest(tmp_path, monkeypatch):
    root = tmp_path / "mock"
    run = r.start(root)
    with closing(sqlite3.connect(root / "session.db")) as db:
        db.execute(r.DDL)
        with pytest.raises(ValueError):
            run.reserve(db, 0, b"bad")
        for i in range(40):
            body = r.canonical(run.rows[i // 2])[i % 2]
            run.reserve(db, i, body)
            with pytest.raises(ValueError):
                run.reserve(db, i, body)
            with db:
                db.execute("update calls set done=1 where id=?", (i,))
        with pytest.raises(ValueError):
            run.reserve(db, 40, body)
        with pytest.raises(ValueError):
            r.Benchmark(root).reserve(db, 0, r.canonical(run.rows[0])[0])
        assert db.execute("select sum(reserved) from calls").fetchone() == (56780,)
    bad = tmp_path / "bad"
    bad.write_bytes(r.MANIFEST.read_bytes() + b" ")
    monkeypatch.setattr(r, "MANIFEST", bad)
    with pytest.raises(ValueError):
        r.preflight()
