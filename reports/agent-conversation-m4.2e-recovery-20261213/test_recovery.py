# isort: skip_file
import recovery as r
import asyncio
import json
import sqlite3
from contextlib import closing

import httpx
import pytest

import diagnostics as diag
import evaluate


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
    rows = r.preflight()[int(mode == "optionA") :]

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
        if mode == "negation":
            p["slots"] = [
                {
                    "name": "equipment",
                    "value": "x",
                    "scope": "PLAN",
                    "evidence": rows[i // 2]["query"]["message"],
                    "negated": True,
                    "correction": False,
                    "confidence": 0.5,
                    "requiresClarification": False,
                }
            ]
        if mode == "three" or (mode == "once" and i == 1):
            p["requiresClarification"] = False
        if mode == "schema" and i == 1:
            p["intent"] = "secret_canary"
        if mode == "evidence" and i == 1:
            p["slots"] = [slot("goal", "x", "secret_canary")]
        if mode == "weekday" and i == 1:
            p["availability"] = [window()]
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
    assert sum(l["reserved"] for l in evaluate.events(root)[1]) == (
        2839 if calls == 2 else 0
    )


def test_quota_and_digest(tmp_path, monkeypatch):
    root = tmp_path / "mock"
    run = r.start(root)
    with closing(sqlite3.connect(root / "session.db")) as db:
        db.execute(r.orig.DDL)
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
    bad.write_bytes(r.orig.MANIFEST.read_bytes() + b" ")
    monkeypatch.setattr(r.orig, "MANIFEST", bad)
    with pytest.raises(ValueError):
        r.preflight()


def slot(name, value, evidence, **kw):
    return {
        "name": name,
        "value": value,
        "evidence": evidence,
        "scope": "PLAN",
        "confidence": 0.9,
        "negated": False,
        "correction": False,
        "requiresClarification": False,
        **kw,
    }


def window(**kw):
    return {
        "weekday": "MONDAY",
        "relativeWeek": None,
        "status": "AVAILABLE",
        "evidence": "thứ hai rảnh",
        **kw,
    }


@pytest.mark.parametrize(
    ("mode", "code"),
    [
        ("once", "MISSING_INFORMATION_CONFLICT"),
        ("schema", "INVALID_ENUM"),
        ("evidence", "INVALID_EVIDENCE"),
        ("weekday", "AVAILABILITY_EVIDENCE_MISMATCH"),
        ("optionA", "done"),
    ],
)
def test_continue(tmp_path, mode, code):
    root = tmp_path / "mock"
    seen = []
    run = r.start(root, "A" if mode == "optionA" else "B", "controlled")
    asyncio.run(run.execute(transport(root, seen, mode)))
    answers, logs = evaluate.events(root)
    assert len(seen) == len(logs) == (38 if mode == "optionA" else 40)
    assert len(answers) == 19
    assert logs[1]["stage"] == code and logs[1]["usage_usd_nanos"] == 25000
    assert logs[3]["stage"] == "done"
    assert "secret_canary" not in json.dumps(logs)
    if mode != "optionA":
        assert "QA02" not in answers
    assert sum(l["reserved"] for l in logs) == 2839 * (len(seen) // 2)
    with pytest.raises(ValueError):
        r.start(root)


@pytest.mark.parametrize(
    ("mode", "n"), [("three", 6), ("revoke", 1), ("internal", 2), ("negation", 6)]
)
def test_controlled_stop(tmp_path, mode, n, monkeypatch):
    if mode == "internal":

        def broken(*args):
            raise ValueError("secret_canary")

        monkeypatch.setattr(diag, "validate", broken)
    root = tmp_path / "fake"
    run = r.start(root, "B", "controlled")
    seen = []
    with pytest.raises(ValueError):
        asyncio.run(run.execute(transport(root, seen, mode)))
    logs = evaluate.events(root)[1]
    assert len(seen) == len(logs) == n
    assert "secret_canary" not in json.dumps(logs)
    if mode == "internal":
        assert logs[-1]["stage"] == "INTERNAL_VALIDATOR_ERROR"
    assert (root / "session.db.stop").exists()


@pytest.mark.parametrize(
    ("patch", "code"),
    [
        ({"intent": "secret_canary"}, "INVALID_ENUM"),
        ({"correction": 0}, "SCHEMA_TYPE_ERROR"),
        ({"secret_canary": "private"}, "SCHEMA_EXTRA_FIELD"),
        ({"planWeekOrdinal": 3}, "INVALID_PLAN_WEEK_ORDINAL"),
        ({"availability": [window(relativeWeek=4)]}, "INVALID_RELATIVE_WEEK"),
        ({"availability": [window(weekday="FRIDAY")]}, "INVALID_WEEKDAY"),
        ({"availability": [window(), window()]}, "AVAILABILITY_CONFLICT"),
        ({"availability": [window()] * 15}, "INVALID_AVAILABILITY"),
        (
            {"availability": [window()], "explicitAction": True},
            "EXPLICIT_ACTION_CONFLICT",
        ),
        (
            {"requiresClarification": False, "missingInformation": []},
            "CLARIFICATION_CONFLICT",
        ),
        ({"slots": [slot("goal", "x", "x")] * 2}, "DUPLICATE_SLOT"),
        ({"slots": [slot("goal", "x", "x", negated=True)]}, "INCONSISTENT_NEGATION"),
        (
            {"slots": [slot("goal", "x", "x", correction=True)]},
            "INCONSISTENT_CORRECTION",
        ),
        *[
            ({"slots": [slot(k, v, e)]}, c)
            for k, v, e, c in [
                ("goal", "x", "secret_canary", "INVALID_EVIDENCE"),
                ("targetReference", "draftId", "x", "UNSUPPORTED_REFERENCE"),
                ("durationDays", "0", "x", "INVALID_NUMBER"),
                ("portion", "0", "x", "INVALID_AMOUNT"),
                ("preferredTime", "25:10", "x", "INVALID_TIME"),
                ("startDate", "x", "x", "INVALID_DATE"),
                ("sessionOrdinal", "3", "x", "INVALID_SESSION_ORDINAL"),
                ("dayOrdinal", "2", "x", "INVALID_DAY_ORDINAL"),
                ("secret_canary", "x", "x", "INVALID_SLOT"),
            ]
        ],
    ],
)
def test_codes(patch, code):
    meta = {}
    with pytest.raises(diag.Issue):
        diag.checked(json.dumps({**reply(), **patch}), "x thứ hai rảnh", meta)
    assert meta["code"] == code and "secret_canary" not in json.dumps(meta)


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        ("{", "INVALID_JSON"),
        ("{}", "SCHEMA_REQUIRED_FIELD"),
        ('{"k":1,"k":2}', "DUPLICATE_JSON_KEY"),
        (" " * 16385, "OUTPUT_SIZE_LIMIT"),
    ],
)
def test_json(raw, code):
    with pytest.raises(diag.Issue, match=code):
        diag.checked(raw, "", {})


def test_representation():
    text = "Tuần tới muốn tập nhẹ trở lại sau thời gian dài nghỉ"
    for action in ("UNKNOWN", "CREATE", "RESUME"):
        p = {
            **reply(),
            "intent": action,
            "domain": "WORKOUT",
            "missingInformation": ["durationDays", "sessionsPerWeek"],
            "slots": [slot("relativeStart", "NEXT_WEEK", "Tuần tới")],
        }
        assert diag.checked(json.dumps(p), text, {}).intent == action
    for name in ("intensity", "returnToTraining", "inactivityDuration"):
        p["slots"] = [slot(name, "LIGHT", "nhẹ")]
        with pytest.raises(diag.Issue, match="INVALID_SLOT"):
            diag.checked(json.dumps(p), text, {})


def test_semantic_transition(tmp_path, monkeypatch):
    root = tmp_path / "mock"
    run = r.start(root, "B", "controlled")
    # Independent synthetic grading stub, never used for accuracy.
    answers = iter(["FAIL", "PASS"] * 10)
    monkeypatch.setattr(r.score, "evaluate", lambda *_: {"status": next(answers)})
    seen = []
    asyncio.run(run.execute(transport(root, seen)))
    logs = evaluate.events(root)[1]
    assert logs[1]["caseStatus"] == "SEMANTIC_FAIL" and logs[3]["caseStatus"] == "PASS"
    assert len(seen) == 40


def test_pilot():
    report = evaluate.compare(r.LIVE)
    cases = {c["id"]: c for c in report["cases"]}
    assert report["metrics"]["D"]["triggerCount"] == 0
    assert 0 < report["metrics"]["E"]["triggerCount"] < 20
    assert cases["QA04"]["E"]["predicted"]["windows"][0]["status"] == "UNAVAILABLE"
    assert {"session2", "06:00"} <= set(cases["QA18"]["E"]["correct"])
    assert "Tuesday" not in cases["QA20"]["E"]["unsupported"]
    assert "Thursday" in cases["QA20"]["E"]["correct"]
    assert "14days" in cases["QA40"]["E"]["correct"]
    assert cases["QA40"]["E"]["predicted"]["clarify"]
    assert all(c["E"]["status"] == "NOT_RUN" for c in cases.values() if c["trigger"])


def test_original_twenty_in_isolation(tmp_path, monkeypatch):
    import test_preflight

    assert r.orig.LIVE.exists() and (r.orig.LIVE / "session.db.stop").exists()
    monkeypatch.setattr(r.orig, "LIVE", tmp_path / "unused-live")
    test_preflight.test_twenty(tmp_path)


def test_explicit_correction_and_slot_path():
    raw = json.dumps({**reply(), "slots": [slot("goal", "x", "secret_canary")]})
    meta = {}
    with pytest.raises(diag.Issue):
        diag.checked(raw, "x", meta)
    assert meta["path"] == ["slots", 0, "evidence"] and meta["slotName"] == "goal"
    assert meta["slotIndex"] == 0 and "secret_canary" not in json.dumps(meta)
