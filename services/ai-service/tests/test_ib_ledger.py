import json
import multiprocessing as mp
import os
import sqlite3
import time
from contextlib import closing

import httpx
import pytest
from test_semantic_independent import query

from app.qa.ledger import MODEL, RESERVE, Denied, Ledger
from app.qa.provider import POLICY, Adapter, build


def connect(path):
    return Ledger(path, "worker-capability", POLICY)


def run_worker(path, stage, ready, release):
    ledger = connect(path)
    request = build(query("Tôi tập tại phòng khách"))
    ready.set()
    release.wait(12)
    if stage == "stop":
        ledger.seal()
        return
    try:
        ident = str(os.getpid())
        ledger.reserve(ident, request, time.time() + 10)
        if stage == "race":
            return
        if stage == "before":
            os._exit(31)
        ledger.advance(ident, request, "reserved", "count")
        if stage == "count":
            os._exit(32)
        ledger.advance(ident, request, "count", "generation", 41)
        os._exit(33)
    except Denied:
        os._exit(21)


def launch(path, stage, n=1):
    ctx = mp.get_context("spawn")
    release = ctx.Event()
    events = [ctx.Event() for _ in range(n)]
    workers = [ctx.Process(target=run_worker, args=(path, stage, e, release)) for e in events]
    for w in workers:
        w.start()
    for e in events:
        assert e.wait(20)
    release.set()
    for w in workers:
        w.join(20)
        assert not w.is_alive()
    return sorted(w.exitcode for w in workers)


@pytest.fixture
def db(tmp_path):
    ledger = connect(tmp_path / "temporary.db")
    ledger.create(1)
    return ledger


def inspect(db):
    with closing(sqlite3.connect(db.path)) as con:
        return con.execute("select stage,reserved,actual from calls").fetchall(), con.execute(
            "select sealed from session"
        ).fetchone()[0]


@pytest.mark.parametrize(
    ("stage", "codes", "expected"),
    [
        ("race", [0, 21], "reserved"),
        ("before", [31], "reserved"),
        ("count", [32], "count"),
        ("generation", [33], "generation"),
    ],
)
def test_crash_restart(db, stage, codes, expected):
    assert launch(db.path, stage, len(codes)) == codes
    assert inspect(db)[0] == [(expected, RESERVE, None)]
    with pytest.raises(Denied):
        connect(db.path).reserve("next", build(query("Đổi giờ")), time.time() + 5)


def test_revoked_worker(db):
    assert launch(db.path, "stop") == [0]
    with pytest.raises(Denied):
        db.reserve("old", build(query("Đổi giờ")), time.time() + 5)
    with pytest.raises(FileExistsError):
        connect(db.path).create(5)


def test_digest(db):
    b = build(query("Tôi ở nhà"))
    db.reserve("x", b, time.time() + 5)
    db.advance("x", b, "reserved", "count")
    for key in ["input", "instructions", "text", "model"]:
        with pytest.raises(Denied):
            db.advance("x", {**b, key: "changed"}, "count", "generation", 32)
    for x in [Ledger(db.path, "other", POLICY), Ledger(db.path, "worker-capability", "bad")]:
        with pytest.raises(Denied):
            x.advance("x", b, "count", "generation", 32)


@pytest.mark.parametrize(
    "fault",
    [
        "ok",
        400,
        429,
        500,
        "timeout",
        "stop",
        "late",
        "wrong",
        "missing",
        "negative",
        "huge",
        "boolean",
        "tool",
        "id",
        "oversize",
        "revoked",
        "quota",
    ],
)
def test_protocol(db, fault):
    calls = []

    def respond(req):
        calls.append(req.url.path)
        if len(calls) == 1:
            if isinstance(fault, int):
                return httpx.Response(
                    fault, json={"error": {"message": "redact", "code": "invalid_value"}}
                )
            if fault == "timeout":
                raise httpx.ReadTimeout("expired")
            if fault == "stop":
                connect(db.path).seal()
            return httpx.Response(200, json={"input_tokens": 20000 if fault == "quota" else 41})
        if fault == "late":
            time.sleep(0.09)
        if fault == "revoked":
            connect(db.path).seal()
        if fault == "oversize":
            return httpx.Response(200, content=b"x" * 65537)
        p = {
            "intent": "INFORM",
            "domain": "WORKOUT",
            "scope": "PLAN",
            "operation": "INFORM",
            "facts": [
                {
                    "name": "location",
                    "evidence": "phòng khách",
                    "value": "HOME",
                    "negative": False,
                    "corrected": False,
                }
            ],
            "changes": [],
            "clarification": False,
        }
        if fault == "id":
            p["targetId"] = "invented"
        out = {"negative": -1, "huge": 2401, "boolean": True}.get(fault, 80)
        obj = {
            "model": "wrong" if fault == "wrong" else MODEL,
            "status": "completed",
            "output": [
                {
                    "type": "function_call" if fault == "tool" else "message",
                    "role": "assistant",
                    "content": [{"type": "output_text", "text": json.dumps(p)}],
                }
            ],
            "usage": {"input_tokens": 41, "output_tokens": out, "total_tokens": 41 + out},
        }
        if fault == "missing":
            del obj["usage"]
        return httpx.Response(200, json=obj)

    a = Adapter(db, transport=httpx.MockTransport(respond))
    q = query("Tôi tập trong phòng khách")
    if fault == "ok":
        assert a.evaluate(q).facts[0].value == "HOME"
        assert inspect(db)[0] == [("done", RESERVE, 44100)]
    else:
        with pytest.raises(Denied):
            a.evaluate(q, 0.05 if fault == "late" else 1.75)
        assert inspect(db)[1] == 1 and inspect(db)[0][0][2] is None
        assert "redact" not in str(a.diag)
    assert len(calls) == (1 if fault in (400, 429, 500, "timeout", "stop", "quota") else 2)
