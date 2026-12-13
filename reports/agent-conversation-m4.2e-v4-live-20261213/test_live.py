import asyncio
import json
import sqlite3
from contextlib import closing

import httpx
import pytest

import live as r
import report


def reply():
    # Constant technical fixture, independent of all dataset labels.
    return {
        "version": "cv13-v4",
        "intent": "UNKNOWN",
        "domain": "UNKNOWN",
        "scope": "UNKNOWN",
        "slots": [],
        "negated": False,
        "correction": False,
        "requiresClarification": True,
        "missingInformation": ["intent"],
        "availability": [],
        "attributes": [],
        "actionEvidence": None,
        "explicitAction": False,
    }


def transport(root, seen, mode="ok"):
    rows = r.preflight()[int(mode == "optionA") :]

    def handler(request):
        i = len(seen)
        with closing(sqlite3.connect(root / "session.db")) as db:
            assert db.execute(
                "select count(*),sum(reserved) from calls"
            ).fetchone() == (i + 1, (i + 1) // 2 * r.RESERVE)
        seen.append(request.url.path)
        assert request.method == "POST" and str(request.url) == (
            r.qa.BASE if i % 2 else r.qa.COUNT
        )
        body = json.loads(request.content)
        assert set(body) == {"input", "instructions", "model", "reasoning", "text"} | (
            {"store", "service_tier", "max_output_tokens"} if i % 2 else set()
        )
        assert json.loads(body["input"]) == rows[i // 2]["query"]
        assert body["text"]["format"]["schema"] == r.contract.Answer.model_json_schema()
        assert (
            not {"original", "labels", "expected", "history", "id", "turns"}
            & json.loads(body["input"]).keys()
        )
        if mode == "revoke":
            (root / "approval").write_text("revoked")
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
        if mode == "three" or (mode == "two" and i < 4) or (mode == "once" and i == 1):
            p["requiresClarification"] = False
        if mode == "schema" and i == 1:
            p["intent"] = "secret_canary"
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


@pytest.mark.parametrize(
    "mode,n",
    [
        ("429", 1),
        ("redirect", 1),
        ("timeout", 1),
        ("stop", 1),
        ("revoke", 1),
        ("cap", 1),
        ("model", 2),
        ("usage", 2),
        ("count", 2),
        ("limit", 2),
        ("tools", 2),
        ("invalid", 2),
        ("three", 6),
    ],
)
def test_stops(tmp_path, mode, n):
    root = tmp_path / "mock"
    w = r.start(root, mode="controlled")
    seen = []
    with pytest.raises((ValueError, httpx.HTTPError, r.contract.Reject, RuntimeError)):
        asyncio.run(w.execute(transport(root, seen, mode)))
    assert len(seen) == n
    logs = report.replay(root)["logs"]
    assert len(logs) == n
    with pytest.raises(ValueError):
        r.Benchmark(root)
    with pytest.raises(ValueError):
        r.start(root)


@pytest.mark.parametrize(
    "mode,bad", [("ok", 0), ("once", 1), ("two", 2), ("schema", 1)]
)
def test_twenty(tmp_path, mode, bad):
    root = tmp_path / "mock"
    seen = []
    w = r.start(root, mode="controlled")
    asyncio.run(w.execute(transport(root, seen, mode)))
    results = report.replay(root)
    assert len(seen) == 40
    assert sum(x["reserved"] for x in results["logs"]) == 56780
    assert results["summary"]["v4"]["common"]["B"]["total"] == 16 - bad
    assert results["summary"]["historical"]["all"]["B"]["coverage"] == 20 - bad
    assert all(
        c["scores"]["A"] == c["scores"]["E2"] or c["reasons"][1] != "PARSER"
        for c in results["cases"]
        if not c["calls"]["E2"]
    )
    assert "secret_canary" not in json.dumps(results)


def test_covered_read():
    from signals import decide

    q = {"message": "Xem lịch tập hiện tại", "pending": False, "domain": "WORKOUT"}
    p = {
        "intent": "READ",
        "domain": "WORKOUT",
        "slots": [],
        "negated": False,
        "correction": False,
        "clarify": False,
    }
    assert not decide(q, p)["call"]


def test_aborted(tmp_path):
    root = tmp_path / "mock"
    w = r.start(root)
    with closing(sqlite3.connect(root / "session.db")) as db:
        db.execute(r.orig.DDL)
        body = r.canonical(w.rows[0])
        with pytest.raises(ValueError):
            w.reserve(db, 0, b"wrong")
        with pytest.raises(ValueError):
            w.reserve(db, 40, b"wrong")
        w.reserve(db, 0, body[0])
        with db:
            db.execute("update calls set done=1")
        w.reserve(db, 1, body[1])
        with pytest.raises(ValueError):
            r.Benchmark(root).reserve(db, 0, body[0])
        assert db.execute("select sum(reserved) from calls").fetchone() == (2839,)


def test_strict(tmp_path):
    root = tmp_path / "mock"
    seen = []
    with pytest.raises(r.contract.Reject):
        asyncio.run(r.start(root).execute(transport(root, seen, "once")))
    assert len(seen) == 2


def test_context():
    from signals import decide

    p = {
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "slots": [],
        "windows": [],
        "negated": False,
        "correction": False,
        "clarify": False,
    }
    q = {"message": "Sửa bài đó", "pending": True, "domain": "WORKOUT"}
    for kw in (
        {"targets": ["WORKOUT", "WORKOUT"]},
        {"pending_valid": False},
        {"targets": ["MEALS"]},
    ):
        d = decide(q, p, **kw)
        assert d["signals"]["missingContext"] and not d["call"]
    q["pending"] = False
    for s in (
        "nó",
        "bài đó",
        "món vừa rồi",
        "Đừng đổi lịch",
        "Xem lịch",
        "Em rảnh thứ sáu",
    ):
        d = decide({**q, "message": s}, p)
        assert d["signals"]["intentConflict"] and not d["call"]
    p.update(intent="CREATE", slots=[("workoutLocation", "HOME", False)])
    d = decide({**q, "message": "Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ."}, p)
    assert d["call"] and {
        "afterWork",
        "frequency",
        "equipmentQuantity",
        "weightUnknown",
    } <= set(d["gaps"])


def test_examples_through_unpack():
    from test_v4 import attr, slot, window

    for text, fields in [
        (
            "Sau giờ làm rảnh ba tối",
            {
                "availability": [
                    window(
                        "Sau giờ làm rảnh ba tối",
                        frequency=3,
                        timeWindow="EVENING",
                        afterWork=True,
                    )
                ]
            },
        ),
        (
            "Thứ ba tăng ca",
            {
                "availability": [
                    window(
                        "Thứ ba tăng ca",
                        weekday="TUESDAY",
                        source="INFERRED",
                        status="UNKNOWN",
                        inferredConstraint="OVERTIME",
                    )
                ]
            },
        ),
        (
            "buoi 2 sang 6h",
            {
                "slots": [
                    slot("sessionOrdinal", "2", "buoi 2"),
                    slot("preferredTime", "06:00", "6h"),
                ]
            },
        ),
        (
            "Protein là gì",
            {
                "intent": "READ",
                "domain": "KNOWLEDGE",
                "attributes": [
                    attr("knowledgeTopic", "NUTRITION", "Protein"),
                    attr("knowledgeConcept", "PROTEIN", "Protein"),
                ],
            },
        ),
        (
            "Mới tập lại nhẹ",
            {
                "attributes": [
                    attr("intensity", "LIGHT", "nhẹ"),
                    attr("returnToTraining", True, "tập lại"),
                ]
            },
        ),
    ]:
        q = {
            "message": text,
            "version": "cv13-v4",
            "pending": False,
            "domain": "UNKNOWN",
        }
        result = {
            "status": "completed",
            "model": r.MODEL,
            "usage": {"input_tokens": 20, "output_tokens": 30, "total_tokens": 50},
            "output": [
                {
                    "type": "message",
                    "status": "completed",
                    "role": "assistant",
                    "content": [
                        {
                            "type": "output_text",
                            "text": json.dumps({**reply(), **fields}),
                        }
                    ],
                }
            ],
        }
        assert r.unpack(result, 20, q)[0].version == "cv13-v4"


def test_digests_and_schema(tmp_path, monkeypatch):
    m = r.read(r.MANIFEST)
    m["cases"][0]["requests"][0] = "0" * 64
    bad = tmp_path / "bad.json"
    bad.write_bytes(r.encode(m))
    with monkeypatch.context() as patch:
        patch.setattr(r, "MANIFEST", bad)
        with pytest.raises(ValueError):
            r.preflight()
    schema = r.contract.Answer.model_json_schema()
    schema["additionalProperties"] = True
    with pytest.raises(ValueError):
        r.check_schema(schema)


def test_predispatch():
    for row, z in zip(r.rows(), r.read(r.HERE / "snapshots.json"), strict=True):
        plan = r.lanes.prepare(row["query"], z)
        local = r.lanes.evaluate(row, plan)
        assert set(local) == {k for k, v in plan["calls"].items() if not v}
        assert "B" not in local
