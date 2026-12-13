import asyncio
import json
import sqlite3
import time
from contextlib import closing

import httpx
import pytest
from smoke_worker import answer

from app.core.smoke_session import initialize
from app.evaluation import cv13_responses as qa


@pytest.fixture
def run(tmp_path):
    root = tmp_path / "run"
    initialize(root)
    (root / "approval").write_text(f"{qa.policy()} {int(time.time()) + 120}")
    return qa.Run(root)


def fake(i):
    if i % 2 == 0:
        return {"object": "response.input_tokens", "input_tokens": 1100}
    return {
        "model": qa.MODEL,
        "status": "completed",
        "usage": {"input_tokens": 1100, "output_tokens": 500, "total_tokens": 1600},
        "output": [
            {
                "type": "message",
                "status": "completed",
                "role": "assistant",
                "content": [{"type": "output_text", "text": json.dumps(answer(i // 2 + 1))}],
            }
        ],
    }


def test_preflight(run):
    sent = []

    def send(req):
        i = len(sent)
        assert str(req.url) == (qa.BASE if i % 2 else qa.COUNT)
        body = json.loads(req.content)
        assert req.method == "POST" and body["input"] == qa.MESSAGES[i // 2]
        assert body["instructions"] == qa.PROMPT and body["model"] == "gpt-6-luna"
        assert body["text"]["format"]["strict"]
        if i % 2:
            assert body.pop("store") is False and body.pop("max_output_tokens") == 1600
            assert body.pop("service_tier") == "default"
            assert body == sent[-1]
        assert set(body) == {"input", "model", "instructions", "text", "reasoning"}
        sent.append(body)
        return httpx.Response(200, json=fake(i))

    transport = httpx.MockTransport(send)
    asyncio.run(run.execute(transport))
    assert run.stop.exists()
    with closing(sqlite3.connect(run.session.path)) as db:
        assert db.execute("select count(*),sum(reserved),sum(done) from calls").fetchone() == (
            6,
            7317,
            6,
        )
        for i in (6, 7):
            with pytest.raises(ValueError):
                run.reserve(db, i, b"")
    with pytest.raises(ValueError):
        asyncio.run(qa.Run(run.root).execute(transport))
    assert len(sent) == 6
    report = qa.compare(run.root)
    assert report["mutations"] == 0 and all(row["valid"] for row in report["cases"])


@pytest.mark.parametrize(
    "error",
    [
        "count",
        "overflow",
        "payload",
        "wrong",
        "cut",
        "missing",
        "usage",
        "output",
        "schema",
        429,
        503,
        "timeout",
        "budget",
        "revoke",
        "redirect",
        "cancel",
    ],
)
def test_stop(run, error, monkeypatch):
    sent = []
    if error == "budget":
        monkeypatch.setattr(qa, "BUDGET", 2438)

    async def send(request):
        i = len(sent)
        sent.append(str(request.url))
        data = fake(i)
        if not i:
            if error == "overflow":
                data["input_tokens"] = 16385
            if error == "count":
                data["input_tokens"] = True
            if error == "payload":
                monkeypatch.setattr(qa, "PROMPT", "changed")
            if error == "revoke":
                run.approval.write_text("revoked")
                await asyncio.sleep(1)
                pytest.fail("not cancelled")
        else:
            if error == "wrong":
                data["model"] += "-new"
            if error == "cut":
                data["status"] = "incomplete"
            if error == "missing":
                data.pop("usage")
            if error == "usage":
                data["usage"]["input_tokens"] = 1101
            if error == "output":
                data["usage"].update(output_tokens=1601, total_tokens=2701)
            if error == "schema":
                data["output"][0]["content"][0]["text"] = "{}"
            if error == "timeout":
                raise httpx.ReadTimeout("simulated")
            if error == "cancel":
                raise asyncio.CancelledError
            if error == "redirect":
                return httpx.Response(307, headers={"Location": "https://example.invalid"})
            if isinstance(error, int):
                return httpx.Response(error)
        return httpx.Response(200, json=data)

    with pytest.raises((ValueError, KeyError, httpx.ReadTimeout, asyncio.CancelledError)):
        asyncio.run(run.execute(httpx.MockTransport(send)))
    assert run.stop.exists()
    assert len(sent) == (1 if error in ("count", "overflow", "payload", "budget", "revoke") else 2)
    with closing(sqlite3.connect(run.session.path)) as db:
        assert db.execute("select sum(reserved) from calls").fetchone()[0] == (
            (len(sent) - 1) * 2439
        )


def test_pre_stopped_never_sends(run):
    run.stop.touch()
    with pytest.raises(ValueError):
        asyncio.run(run.execute(httpx.MockTransport(lambda _: pytest.fail("sent"))))


def test_max_cost():
    response = fake(1)
    response["usage"] = {"input_tokens": 16384, "output_tokens": 1600, "total_tokens": 17984}
    assert qa.unpack(response, 16384, qa.MESSAGES[0])[2] == 2439
    assert 3 * qa.RESERVE == 7317 <= qa.BUDGET


@pytest.mark.parametrize("value", ["5", "5kg", "5 kg", "5.0", "5,00 KG"])
def test_smoke_one_weight_keeps_source(value):
    data = fake(1)
    part = data["output"][0]["content"][0]
    payload = json.loads(part["text"])
    weight = next(s for s in payload["slots"] if s["name"] == "equipmentWeight")
    weight["value"] = value
    part["text"] = json.dumps(payload)
    raw, _, _ = qa.unpack(data, 1100, qa.MESSAGES[0])
    assert next(s for s in json.loads(raw)["slots"] if s["name"] == "equipmentWeight") == {
        **weight,
        "value": "5",
    }


@pytest.mark.parametrize(
    ("value", "message"),
    [
        ("50kg", qa.MESSAGES[0]),
        ("5lb", qa.MESSAGES[0]),
        ("5kg", qa.MESSAGES[0].replace("5kg", "15kg")),
        ("5 kg", qa.MESSAGES[0].replace("5kg", "5lb")),
    ],
)
def test_no_invented_weight(value, message):
    payload = answer(1)
    next(s for s in payload["slots"] if s["name"] == "equipmentWeight")["value"] = value
    with pytest.raises(qa.InvalidResponse):
        qa.analysis(json.dumps(payload), message)


@pytest.mark.parametrize(
    ("failure", "reason"),
    [
        ("input", "input_count"),
        ("schema", "analysis_schema"),
        ("model", "model_mismatch"),
        ("evidence", "analysis_invalid_evidence"),
        ("json", "response_json"),
    ],
)
def test_http_200_failure_is_diagnosable(run, failure, reason):
    sent = []

    def send(request):
        sent.append(request.url)
        if len(sent) == 1:
            return httpx.Response(
                200, json={"object": "response.input_tokens", "input_tokens": 641}
            )
        assert len(sent) == 2
        data = fake(1)
        data["usage"].update(input_tokens=641, total_tokens=1141)
        if failure == "input":
            data["usage"].update(input_tokens=642, total_tokens=1142)
        if failure == "model":
            data["model"] = "wrong"
        if failure == "json":
            return httpx.Response(200, content=b"invalid")
        if failure == "schema":
            data["output"][0]["content"][0]["text"] = "{}"
        if failure == "evidence":
            payload = answer(1)
            payload["slots"][0]["evidence"] = "not-in-input"
            data["output"][0]["content"][0]["text"] = json.dumps(payload)
        return httpx.Response(200, json=data)

    with pytest.raises(qa.InvalidResponse, match=reason):
        asyncio.run(run.execute(httpx.MockTransport(send)))
    assert run.stop.exists() and len(sent) == 2
    with closing(sqlite3.connect(run.session.path)) as db:
        assert db.execute(
            "select status,stage,reserved,done,cost,result from calls where id=1"
        ).fetchone() == (200, reason, 2439, 0, None, None)
        if failure != "json":
            assert db.execute(
                "select reported_input,reported_output from calls where id=1"
            ).fetchone() == (642 if failure == "input" else 641, 500)


@pytest.mark.parametrize(
    ("case", "error", "semantic"),
    [
        ("A", None, None),
        ("B", "analysis_missing_requires_clarification", None),
        ("C", "analysis_unknown_requires_clarification", None),
        ("D", None, "semantic_intent"),
        ("E", "analysis_too_many_slots", None),
        ("F", "analysis_too_many_missing_fields", None),
        ("G", "analysis_slot_requires_clarification", None),
        ("H", None, "semantic_conflicting_frequency"),
        ("I", None, "semantic_negated_equipment_present"),
        ("J", None, None),
        ("K", None, "semantic_unexpected_missing"),
    ],
)
def test_q2_contract(tmp_path, monkeypatch, case, error, semantic):
    from app.services.shadow_evaluator import evaluate

    message = qa.ORIGINAL_MESSAGES[1]
    expected = answer(2)
    payload = answer(2)
    if case == "B":
        payload["missingInformation"] = ["targetReference"]
    if case in ("C", "D"):
        payload.update(intent="UNKNOWN", requiresClarification=case == "D")
    if case == "E":
        payload["slots"] *= 11
    if case == "F":
        payload.update(missingInformation=["intent"] * 25, requiresClarification=True)
    if case == "G":
        payload["slots"][0]["requiresClarification"] = True
    if case == "H":
        payload["slots"].append({**payload["slots"][0], "value": "4", "evidence": "4 buổi"})
    if case == "I":
        payload["slots"][1]["negated"] = False
    if case == "J":
        payload["slots"][2]["value"] = "RESISTANCE_BAND"
    if case == "K":
        payload.update(missingInformation=["goal", "startDate"], requiresClarification=True)
    raw = json.dumps(payload)
    row = evaluate([{"expected": expected, "text": message}], [expected], [{"raw": raw}])["cases"][
        0
    ]
    assert row["error_code"] == error
    assert row["valid"] == (error is None)
    if semantic:
        assert semantic in row["semantic_errors"]
    elif not error:
        assert not row["semantic_errors"]
    monkeypatch.setattr(qa, "MESSAGES", (message,))
    root = tmp_path / "run"
    initialize(root)
    (root / "approval").write_text(f"{qa.policy()} {int(time.time()) + 120}")
    run = qa.Run(root)
    sent = []

    def send(req):
        i = len(sent)
        sent.append(req)
        data = fake(i)
        if i:
            data["output"][0]["content"][0]["text"] = raw
            data["private"] = "never-copy-me"
        return httpx.Response(200, json=data)

    execute = run.execute(httpx.MockTransport(send))
    if error:
        with pytest.raises(qa.InvalidResponse, match=error):
            asyncio.run(execute)
    else:
        asyncio.run(execute)
    assert run.stop.exists() and len(sent) == 2
    with closing(sqlite3.connect(run.session.path)) as db:
        db.row_factory = sqlite3.Row
        r = db.execute("select * from calls where id=1").fetchone()
        diag = json.loads(r["diagnostic"])
        assert r["run_id"] and r["case_id"] == 2 and r["prompt_version"] == "cv13-v2"
        assert r["hash"] == qa.digest(sent[1].content) and len(r["response_hash"]) == 64
        assert diag["provider_status"] == "completed" and diag["model_matches"]
        assert diag["error_code"] == error and diag["usage_usd_nanos"] == 360000
        assert diag["slot_count"] == len(payload["slots"])
        assert diag["missing_count"] == len(payload["missingInformation"])
        assert diag["requiresClarification"] == payload["requiresClarification"]
        assert diag["intent"] == payload["intent"]
        assert all(
            w not in r["diagnostic"]
            for w in ["never-copy-me", "evidence", "DUMBBELL", "Bearer", "mock"]
        )
        if error:
            assert (
                r["stage"] == error and not r["done"] and r["cost"] is None and r["result"] is None
            )
        else:
            assert json.loads(r["result"]) == payload


@pytest.mark.parametrize(
    ("key", "value", "reason"),
    [
        ("confidence", 1.01, "invalid_confidence"),
        ("evidence", "absent", "invalid_evidence"),
        ("value", "-2", "invalid_number"),
        ("name", "unknown", "unsupported_field"),
        ("name", "startDate", "invalid_date"),
        ("name", "preferredTime", "invalid_time"),
        ("name", "food", "invalid_reference"),
    ],
)
def test_v2_rejections(key, value, reason):
    payload = answer(2)
    payload["slots"][0][key] = value
    if value == "food":
        payload["slots"][0]["value"] = "unsupported"
    with pytest.raises(qa.InvalidResponse, match="analysis_" + reason):
        qa.analysis(json.dumps(payload), qa.MESSAGES[1])


def test_prompt_pin_and_duplicates():
    assert (
        qa.digest(qa.PROMPT.encode())
        == "f74a306fb6388e8743ca14515e942a6378948b3b2151aefaca06a8b3a20ca99b"
    )
    with pytest.raises(qa.InvalidResponse, match="analysis_json"):
        qa.analysis('{"intent":"READ","intent":"UPDATE"}', qa.MESSAGES[1])
    payload = answer(2)
    payload["slots"].append(payload["slots"][0])
    with pytest.raises(qa.InvalidResponse, match="analysis_duplicate_slot"):
        qa.analysis(json.dumps(payload), qa.MESSAGES[1])


def test_smoke_domains_time_and_availability():
    from app.services.shadow_evaluator import evaluate

    samples = [answer(i) for i in (1, 2, 3)]
    cases = [{"text": m, "expected": p} for m, p in zip(qa.MESSAGES, samples, strict=True)]
    events = [{"raw": json.dumps(p)} for p in samples]
    slots = {
        s["name"]: s["value"]
        for s in json.loads(qa.unpack(fake(1), 1100, qa.MESSAGES[0])[0])["slots"]
    }
    assert slots["equipmentQuantity"] == "2" and slots["equipmentWeight"] == "5"
    assert slots["preferredTimeWindow"] == "EVENING" and "preferredTime" not in slots
    events[0]["raw"] = json.dumps({**samples[0], "domain": "BOTH"})
    rows = evaluate(cases, samples, events)["cases"]
    assert "semantic_domain" in rows[0]["semantic_errors"]
    assert rows[2]["shadow"]["actual"]["requiresClarification"]
    assert rows[2]["shadow"]["actual"]["intent"] == "UNKNOWN"


def test_diagnostics_before_stop_no_free_text(run, monkeypatch):
    original = qa.store_diagnostic
    calls = []

    def inspect(db, i, metadata, code=None):
        assert not run.stop.exists()
        original(db, i, metadata, code)
        with closing(sqlite3.connect(run.session.path.as_uri() + "?mode=ro", uri=True)) as reader:
            diag = reader.execute("select diagnostic from calls where id=?", (i,)).fetchone()[0]
            assert "not-allowed" not in diag
            calls.append(json.loads(diag)["error_code"])

    monkeypatch.setattr(qa, "store_diagnostic", inspect)

    def send(request):
        if str(request.url) == qa.COUNT:
            return httpx.Response(200, json=fake(0))
        data = fake(1)
        data["output"][0]["content"][0]["text"] = json.dumps({**answer(1), "domain": "not-allowed"})
        return httpx.Response(200, json=data)

    with pytest.raises(qa.InvalidResponse, match="analysis_unsupported_field"):
        asyncio.run(run.execute(httpx.MockTransport(send)))
    assert calls == ["analysis_unsupported_field"] and run.stop.exists()


def test_smoke_q23_boundaries(tmp_path, monkeypatch):
    import runpy
    from pathlib import Path

    path = (
        Path(__file__).resolve().parents[3]
        / "reports/agent-conversation-m4.2c-live-20261213/run_q23_v2.py"
    )
    launcher = runpy.run_path(str(path))
    for key in ("ROOT", "BUDGET", "MESSAGES"):
        monkeypatch.setattr(qa, key, getattr(qa, key))
    runner = launcher["restrict"](qa)
    assert qa.policy() == launcher["PIN"]
    # CI checkouts have no local ledgers. Test only the scenario policy here.
    monkeypatch.setitem(runner.reserve.__globals__, "check_history", lambda _: None)
    root = tmp_path / "trial"
    initialize(root)
    (root / "approval").write_text(f"{qa.policy()} {int(time.time()) + 120}")
    sent = []

    def send(request):
        i = len(sent)
        assert i < 4 and json.loads(request.content)["input"] == qa.ORIGINAL_MESSAGES[1 + i // 2]
        sent.append(i)
        return httpx.Response(200, json=fake(2 + i))

    asyncio.run(runner(root).execute(httpx.MockTransport(send)))
    assert sent == [0, 1, 2, 3] and (root / "session.db.stop").exists()
    with closing(sqlite3.connect(root / "session.db")) as db:
        assert db.execute("select case_id from calls order by id").fetchall() == [
            (2,),
            (2,),
            (3,),
            (3,),
        ]
        assert db.execute("select sum(reserved) from calls").fetchone() == (4878,)
