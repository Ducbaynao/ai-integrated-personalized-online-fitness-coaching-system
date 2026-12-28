"""Offline contract tests for the V7 planning call."""

import asyncio
import json

import httpx
import pytest
from pydantic import SecretStr

pytest.importorskip("langgraph")
from app.agent_v2 import semantic_v7 as m


def request(**changes):
    return m.DialogueRequest.model_validate(
        {
            "message": "Lo cho mình từ bữa ăn tới chuyện vận động 2 tuần, mỗi tuần 3 buổi nhé.",
            "today": "2026-12-22",
            "context": "EMPTY",
            "collecting": False,
            "missing": [],
            "pendingScope": None,
            "canRemember": True,
            "allowModel": True,
            "role": "STUDENT",
            "media": "NONE",
            "durationDays": None,
            "startDate": None,
        }
        | changes
    )


def response(**changes):
    body = {
        "intent": "CREATE",
        "tasks": ["WORKOUT", "MEALS"],
        "evidence": "bữa ăn tới chuyện vận động",
        "durationDays": 14,
        "startDate": None,
        "question": None,
        "operations": [],
        "swap": None,
        "facts": [{"key": "preferredDaysPerWeek", "value": "3", "quote": "3 buổi"}],
    } | changes
    call = {"type": "function", "function": {"name": m._NAME, "arguments": json.dumps(body)}}
    return {
        "choices": [
            {"finish_reason": "tool_calls", "message": {"content": None, "tool_calls": [call]}}
        ],
        "usage": {"prompt_tokens": 584, "completion_tokens": 67},
    }


@pytest.fixture
def provider(monkeypatch):
    sent = []
    pending = []
    original = httpx.AsyncClient

    def handle(req):
        sent.append(json.loads(req.content))
        reply = pending.pop(0)
        if isinstance(reply, Exception):
            raise reply
        if isinstance(reply, int):
            return httpx.Response(reply)
        return httpx.Response(200, json=reply)

    monkeypatch.setattr(
        m.httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handle), **kw)
    )
    for key, value in {
        "f01_provider": "openai",
        "openai_api_key": SecretStr("offline"),
        "openai_api_url": m.ENDPOINT,
        "qa_stop_outbound": False,
        "semantic_qa_approved": False,
        "environment": "test",
    }.items():
        monkeypatch.setattr(m.settings, key, value)
    return sent, pending


def run(memory=None, **changes):
    usage = m.Usage()
    result = asyncio.run(m.plan(request(**changes), memory or {}, usage))
    return result, usage


def test_tool_contract_and_projection(provider):
    sent, pending = provider
    pending.append(response())
    result, usage = run(
        {
            "maxCalls": 2,
            "timeoutMs": 7000,
            "userId": "NEVER_SEND",
            "facts": {"measurements": "NEVER_SEND", "trainingLocation": "HOME"},
            "openTasks": ["WORKOUT", "MEALS"],
            "recentTurns": ["tuần tới"],
            "lastQuestion": "Bao lâu?",
            "workoutDates": ["2026-12-25", "2026-12-23"],
            "referenceDate": "2026-12-23",
        }
    )
    assert result.tasks == ["WORKOUT", "MEALS"] and result.durationDays == 14
    assert result.slots == {"preferredDaysPerWeek": 3}
    assert usage.calls == 1 and usage.output_tokens == 67 and usage.input_tokens == 584
    (payload,) = sent
    assert payload["store"] is False and payload["parallel_tool_calls"] is False
    assert payload["max_completion_tokens"] <= 480
    assert payload["tool_choice"]["function"]["name"] == "propose_turn"
    spec = payload["tools"][0]["function"]
    assert spec["strict"] is True
    schema = spec["parameters"]
    for obj in [schema, *schema["$defs"].values()]:
        assert obj["additionalProperties"] is False
        assert set(obj["required"]) == set(obj["properties"])
    data = json.loads(payload["messages"][1]["content"])
    assert data["workoutDates"] == ["2026-12-23", "2026-12-25"]
    assert data["facts"] == {"trainingLocation": "HOME"}
    assert data["lastQuestion"] == "Bao lâu?" and data["recentTurns"] == ["tuần tới"]
    for key in ("NEVER_SEND", "allowModel", "canRemember", "timeoutMs", "maxCalls"):
        assert key not in json.dumps(payload)


@pytest.mark.parametrize(
    "invalid",
    [
        {"intent": "ACCEPT"},
        {"intent": "APPLY"},
        {"userId": "x"},
        {"evidence": "unrelated"},
        {"startDate": "2026-02-30"},
        {"durationDays": -1},
        {"durationDays": True},
        {"facts": [{"key": "noAllergiesReported", "quote": "Lo cho mình", "value": "true"}]},
        {"facts": [{"key": "preferredTime", "quote": "3 buổi", "value": "26:00"}]},
        {"facts": [{"key": "temporaryGoal", "quote": "not in message", "value": "WEIGHT_LOSS"}]},
        {"facts": [{"key": "foodRestrictions", "quote": "Lo cho mình", "value": "Cá"}]},
    ],
)
def test_reject_unsafe_or_unsupported_claims(provider, invalid):
    sent, pending = provider
    pending.append(response(**invalid))
    result, usage = run()
    assert result is None and usage.calls == len(sent) == 1 and usage.output_tokens == 67


def test_move_and_swap(provider):
    _, pending = provider
    move = {
        "kind": "MOVE_WORKOUT",
        "date": "2026-12-23",
        "time": "16:00",
        "slot": None,
        "percent": None,
        "ingredient": None,
    }
    food = {
        "kind": "REPLACE_FOOD",
        "date": "2026-12-23",
        "slot": "LUNCH",
        "source": "gà",
        "replacement": "cá",
        "quantity": 140,
        "basis": "GRAM",
    }
    for ops, swap, valid in [
        ([move], None, True),
        ([], food, True),
        ([move], food, False),
        ([], food | {"source": "duck"}, False),
        ([move | {"time": "28:00"}], None, False),
    ]:
        pending.append(
            response(
                intent="EDIT",
                tasks=["WORKOUT" if ops else "MEALS"],
                durationDays=None,
                facts=[],
                evidence="mai",
                operations=ops,
                swap=swap,
            )
        )
        result, _ = run(
            context="BOTH",
            message="mai dời tập sang 16 giờ" if ops else "mai thay gà bằng 140g cá bữa trưa",
        )
        if valid:
            assert result.operations == ops and result.swap == swap
        else:
            assert result is None


def test_metered_repair(provider):
    sent, pending = provider
    pending.extend([response(evidence="bad"), response()])
    result, usage = run({"maxCalls": 2})
    assert result.intent == "CREATE" and len(sent) == usage.calls == 2
    assert usage.input_tokens == 1168 and usage.output_tokens == 134


def test_never_loop(provider):
    sent, pending = provider
    pending.extend([response(evidence="bad"), response(intent="ACCEPT")])
    result, usage = run({"maxCalls": 100})
    assert result is None and usage.calls == len(sent) == 2


@pytest.mark.parametrize(
    "failure", [401, 429, 500, httpx.ReadTimeout("slow"), response() | {"usage": {}}, {}]
)
def test_unmetered_failure_does_not_retry(provider, failure):
    sent, pending = provider
    pending.append(failure)
    result, usage = run({"maxCalls": 2})
    assert result is None and usage.calls == len(sent) == 1
    assert usage.input_tokens is None and usage.output_tokens is None


def test_reject_duplicate_and_arbitrary_functions(provider):
    _, pending = provider
    duplicate = response()
    calls = duplicate["choices"][0]["message"]["tool_calls"]
    calls.append(calls[0])
    wrong = response()
    wrong["choices"][0]["message"]["tool_calls"][0]["function"]["name"] = "accept"
    pending.extend([duplicate, wrong])
    for _ in range(2):
        assert run()[0] is None


def test_skip_forbidden_calls(provider):
    sent, _ = provider
    for q in [{"allowModel": False}, {"role": "TRAINER"}, {"media": "INBODY"}]:
        assert run(**q)[0] is None
    for memory in [{"maxCalls": 0}, {"timeoutMs": 5}]:
        assert run(memory)[0] is None
    assert sent == []


def test_qa_path_respects_ledger(provider, monkeypatch):
    sent, pending = provider
    monkeypatch.setattr(m.settings, "environment", "qa")
    events = []
    monkeypatch.setattr(m, "reserve", lambda *args: events.append("reserve") or "ticket")
    monkeypatch.setattr(m, "settle", lambda ticket, data: events.append(ticket))
    data = response()
    raw = data["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"]
    data["choices"] = [{"finish_reason": "stop", "message": {"content": raw}}]
    pending.append(data)
    assert run()[0].tasks == ["WORKOUT", "MEALS"]
    assert events == ["reserve", "ticket"] and "tools" not in sent[0]


def test_diagnostics_never_log_untrusted_values(provider, caplog):
    _, pending = provider
    pending.extend([response(evidence="never_log_this"), response()])
    with caplog.at_level("INFO", logger=m.__name__):
        result, _usage = run({"maxCalls": 2})
    assert result.intent == "CREATE"
    assert "reason=INVALID_EVIDENCE" in caplog.text
    assert "inputTokens=1168 outputTokens=134" in caplog.text
    assert "never_log_this" not in caplog.text and "chuyện vận động" not in caplog.text


def test_timeout_after_incomplete_repair_is_unmetered(provider, caplog):
    _, pending = provider
    pending.extend([response(intent="APPLY"), httpx.ReadTimeout("private data")])
    with caplog.at_level("INFO", logger=m.__name__):
        result, usage = run({"maxCalls": 2, "timeoutMs": 5200})
    assert result is None and usage.calls == 2 and usage.input_tokens is None
    assert "status=TIMEOUT" in caplog.text and "budgetMs=5200" in caplog.text
    assert "private data" not in caplog.text
