import asyncio
import json
import sqlite3
from contextlib import closing

import httpx
import pytest

import export41 as report
import runner41 as r


def reply():
    # Constant technical fixture, independent of all dataset labels.
    return {
        "version": "cv13-v4.1",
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
        assert body["text"]["format"]["schema"] == r.fields.Answer41.model_json_schema()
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
        if mode != "three":
            p.update(
                intent="READ",
                domain="WORKOUT",
                scope="PLAN",
                requiresClarification=False,
                missingInformation=[],
            )
        if mode == "partial":
            p["slots"] = [
                {
                    "name": "preferredTime",
                    "value": "18:00",
                    "evidence": "secret_canary",
                    "scope": "WORKOUT",
                    "negated": False,
                    "correction": False,
                    "confidence": 0.85,
                    "requiresClarification": False,
                    "source": "NORMALIZED",
                }
            ]
        if mode == "badSchema" or mode == "schema" and i == 1:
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
        ("badSchema", 6),
    ],
)
def test_stops(tmp_path, mode, n):
    root = tmp_path / "mock"
    w = r.start(root, mode="EVALUATION_ONLY")
    seen = []
    with pytest.raises((ValueError, httpx.HTTPError, r.contract.Reject, RuntimeError)):
        asyncio.run(w.execute(transport(root, seen, mode)))
    assert len(seen) == n
    logs = report.replay(root)["logs"]
    assert len(logs) == n
    with pytest.raises(ValueError):
        r.Benchmark(root, mode="EVALUATION_ONLY")
    with pytest.raises(ValueError):
        r.start(root, mode="EVALUATION_ONLY")


@pytest.mark.parametrize("mode,bad", [("ok", 0), ("partial", 0), ("schema", 1)])
def test_twenty(tmp_path, mode, bad):
    root = tmp_path / "mock"
    seen = []
    w = r.start(root, mode="EVALUATION_ONLY")
    asyncio.run(w.execute(transport(root, seen, mode)))
    results = report.replay(root)
    assert len(seen) == 40
    assert sum(x["reserved"] for x in results["logs"]) == 56780
    assert results["summary"]["derived"]["common"]["B"]["n"] == 16 - bad
    assert results["summary"]["derived"]["all"]["B"]["covered"] == 20 - bad
    if mode == "partial":
        assert all(
            c["diagnostic"]["invalidFields"] and c["usable"] for c in results["cases"]
        )
        assert sum(c["stage"] == "PARTIAL" for c in results["cases"]) == 16
    assert all(not c["businessEligible"] for c in results["cases"])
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
    w = r.start(root, mode="EVALUATION_ONLY")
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
            r.Benchmark(root, mode="EVALUATION_ONLY").reserve(db, 0, body[0])
        assert db.execute("select sum(reserved) from calls").fetchone() == (2839,)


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
            "version": "cv13-v4.1",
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
        assert r.unpack(result, 20, q)[0]["usable"]


def test_digests_and_schema(tmp_path, monkeypatch):
    m = r.read(r.MANIFEST)
    m["cases"][0]["requests"][0] = "0" * 64
    bad = tmp_path / "bad.json"
    bad.write_bytes(r.encode(m))
    with monkeypatch.context() as patch:
        patch.setattr(r, "MANIFEST", bad)
        with pytest.raises(ValueError):
            r.preflight()
    schema = r.fields.Answer41.model_json_schema()
    schema["additionalProperties"] = True
    with pytest.raises(ValueError):
        r.check_schema(schema)


def test_predispatch():
    for row, z in zip(r.rows(), r.read(r.PREV / "snapshots.json"), strict=True):
        plan = r.lanes.prepare(row["query"], z)
        local = r.lanes.evaluate(row, plan)["scores"]["derived"]
        assert set(local) == {k for k, v in plan["calls"].items() if not v}
        assert "B" not in local


def synthetic(message, slots, targets, attrs=None, **kw):
    source = {
        "message": message,
        "version": r.fields.VERSION,
        "pending": False,
        "domain": "WORKOUT",
    }
    data = {
        **reply(),
        "intent": "CREATE",
        "scope": "WORKOUT",
        "domain": "WORKOUT",
        "requiresClarification": False,
        "missingInformation": [],
        "slots": slots,
        "attributes": attrs or [],
        **kw,
    }
    answer = r.lanes.inspect_answer(json.dumps(data), source)
    gold = {
        "intent": "CREATE",
        "scope": "WORKOUT",
        "domain": "WORKOUT",
        "clarify": False,
        "slots": targets,
        "negated": False,
        "correction": False,
        "weekday": None,
        "week": None,
        "availability": None,
        "negative": [],
    }
    row = {
        "query": source,
        "labels": gold,
        "group": "qa",
        "id": "manual",
        "turns": 1,
        "context": "OK",
    }
    a = {
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "scope": "WORKOUT",
        "clarify": False,
        "slots": [],
        "negated": False,
        "correction": False,
        "windows": [],
    }
    plan = {
        "A": a,
        "D": a,
        "E": a,
        "E2": a,
        "E2.1": {**a, "clarify": True},
        "signals21": {},
        "gaps21": [],
        "calls": {k: k in ("B", "E2.1") for k in r.lanes.NAMES},
        "reasons": ["", "", "RECHECK_CREATE"],
    }
    return r.lanes.evaluate(row, plan, answer)


def test_false_positive():
    from test_v4 import slot

    s = "Tôi tập ở nhà 3 buổi mỗi tuần"
    slots = [
        slot("workoutLocation", "HOME", "ở nhà"),
        slot("sessionsPerWeek", "3", "3 buổi mỗi tuần"),
    ]
    targets = ["HOME", "3/week"]
    baseline = synthetic(s, slots, targets)
    assert baseline["scores"]["derived"]["B"]["passed"]
    assert baseline["beforeAsk"] and not baseline["final"]["E2.1"]["clarify"]
    assert baseline["merge"]["added"] == ["workoutLocation", "sessionsPerWeek"]
    assert not baseline["final"]["E2"]["slots"]
    bad = synthetic(s, slots + [slot("preferredTime", "18:00", s)], targets)
    v = bad["scores"]["derived"]["B"]
    assert (v["tp"], v["fp"], v["fn"]) == (2, 1, 0)
    assert v["categories"]["hallucinated"] == 1 and not v["passed"]
    assert bad["final"]["E2.1"]["clarify"] and len(bad["final"]["E2.1"]["slots"]) == 2
    extra = synthetic(
        s + ", lúc 18h", slots + [slot("preferredTime", "18:00", "18h")], targets
    )
    result = extra["scores"]["derived"]["B"]
    assert (
        result["unlabelledEvidenced"] == 1 and not result["categories"]["hallucinated"]
    )


def test_alias_and_derived():
    from test_v4 import attr, slot

    x = synthetic(
        "Từ tuần tới", [slot("relativeStart", "tuần sau", "tuần tới")], ["next_week"]
    )
    assert (
        x["scores"]["direct"]["B"]["tp"] == 0
        and x["scores"]["normalized"]["B"]["tp"] == 1
    )
    x = synthetic(
        "Protein là gì?",
        [],
        ["protein"],
        [attr("knowledgeConcept", "PROTEIN", "Protein")],
        intent="READ",
        domain="KNOWLEDGE",
    )
    assert (
        x["diagnostic"]["derivedFields"][0]["source"] == "DERIVED"
        and x["stage"] == "PARTIAL"
    )


def test_no_authority(tmp_path):
    with pytest.raises(ValueError):
        r.start(tmp_path / "session")
    assert not (tmp_path / "session").exists()


def test_postmerge_conflict():
    a = {
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "scope": "SESSION",
        "slots": [("preferredTime", "05:00", False)],
        "windows": [],
    }
    b = {
        **a,
        "slots": [("preferredTime", "06:00", False)],
        "correction": False,
        "negated": False,
        "clarify": False,
    }
    p = {"A": a, "reasons": ["target"]}
    data = {"requiresClarification": False}
    result, merge = r.lanes.combine21({"pending": True}, p, b, data)
    assert (
        result["clarify"]
        and not result["slots"]
        and merge["conflicts"] == ["preferredTime"]
    )
    result, merge = r.lanes.combine21(
        {"pending": True}, p, {**b, "slots": a["slots"]}, data
    )
    assert not result["clarify"] and not merge["targetRequired"]
    result, merge = r.lanes.combine21(
        {"pending": False}, p, {**b, "slots": a["slots"]}, data
    )
    assert result["clarify"] and merge["targetRequired"]


@pytest.mark.parametrize(
    "text,call,ask",
    [
        ("Đổi nó đi", False, True),
        ("Tạo lịch chạy nhẹ", True, False),
        ("Tôi muốn tập lại", True, True),
        ("Đổi giờ buổi 2 sang 6h", False, True),
        ("Tiếp tục giáo án đang tạo", False, True),
    ],
)
def test_trigger(text, call, ask):
    p = {
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "scope": "WORKOUT",
        "negated": False,
        "correction": False,
        "slots": [],
        "clarify": False,
    }
    d = r.lanes.route21({"message": text, "pending": False, "domain": "WORKOUT"}, p)
    assert (d["call"], d["base"]["clarify"]) == (call, ask)
