"""Exercise the actual V20 graph, plus fault injection at the provider boundary."""

import asyncio

import httpx
import pytest
from fastapi import Response
from test_semantic_v7 import request, response

from app.agent_v2 import dialogue_v7, semantic_v7
from app.agent_v2.planner_v14 import PlannerTrace
from app.api.routes.internal_agent_v2 import dialogue_turn

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14, 16, 17, 18, 19, 20):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def query(message="Tăng cơ", **extra):
    return request(
        **(
            {
                "message": message,
                "context": "WORKOUT",
                "collecting": True,
                "durationDays": 7,
                "startDate": "2026-12-24",
                "missing": ["temporaryGoal", "equipment", "ASK_GOAL"],
                "memory": {"maxCalls": 2, "timeoutMs": 8000},
            }
            | extra
        )
    )


def candidate(quote="Tăng cơ", value="MUSCLE_GAIN", **changes):
    return response(
        **(
            {
                "intent": "CONTINUE",
                "tasks": [],
                "mealsAfterWorkout": False,
                "durationDays": None,
                "evidence": "Tăng cơ",
                "facts": [{"key": "temporaryGoal", "value": value, "quote": quote}],
            }
            | changes
        )
    )


@pytest.mark.parametrize(
    "msg,value",
    [("Tăng cơ", "MUSCLE_GAIN"), ("Giảm cân", "WEIGHT_LOSS"), ("Tang co", "MUSCLE_GAIN")],
)
def test_local_goal(msg, value):
    h = Response()
    d = asyncio.run(dialogue_turn(query(msg), h))
    assert h.headers["X-Agent-Revision"] == "20"
    assert h.headers["X-Edit-Model-Calls"] == "0"
    assert d.action == "CONTINUE" and d.scope == "WORKOUT"
    assert d.slots["temporaryGoal"] == value
    assert d.slots["dietaryPreferences"] == ["Tăng cơ" if value == "MUSCLE_GAIN" else "Giảm cân"]


@pytest.mark.parametrize("msg", ["Không tăng cơ", "Tăng cơ hay giảm cân?", "Tăng cơ và giảm mỡ"])
def test_no_assumption(msg):
    d, u = asyncio.run(dialogue_v7.dialogue(query(msg), usage=PlannerTrace()))
    assert d.action == "ASK" and not d.slots and not u.calls


@pytest.mark.parametrize(
    "bad,rule",
    [
        (candidate("tôi muốn tăng cơ"), "QUOTE_NOT_IN_CURRENT_MESSAGE"),
        (candidate(""), "QUOTE_EMPTY"),
        (candidate(value=""), "VALUE_EMPTY"),
        (candidate(value="X" * 101), "VALUE_TOO_LONG"),
        (candidate(value="bulk"), "VALUE_NOT_ALLOWED"),
        (candidate(value="WEIGHT_LOSS"), "VALUE_CONFLICTS_WITH_EVIDENCE"),
        (candidate(intent="EDIT"), "EDIT_WHILE_COLLECTING"),
        (candidate(facts=[]), "EXPECTED_GOAL_ONLY"),
    ],
)
def test_repair(provider, bad, rule):
    sent, pending = provider
    pending.extend([bad, candidate()])
    q = query()
    t = PlannerTrace()
    p = asyncio.run(semantic_v7.plan(q, q.memory, t))
    assert p.slots == {"temporaryGoal": "MUSCLE_GAIN"}
    assert t.mode == "INHERIT" and t.calls == 2 and t.stop_reason == "VALIDATED"
    assert len(t.failures) == 1
    assert sent[0]["messages"][1:] == sent[1]["messages"][1:]
    instruction = sent[1]["messages"][0]["content"]
    assert rule in instruction and "evidenceSpan" in instruction
    assert "tôi muốn tăng cơ" not in instruction


@pytest.mark.parametrize(
    "failure,reason",
    [
        (candidate("wrong again"), "REPEATED_FAILURE"),
        (httpx.ReadTimeout("deadline"), "TIMEOUT"),
        (candidate(value="bulk"), "ATTEMPT_LIMIT"),
    ],
)
def test_stop(provider, failure, reason):
    sent, pending = provider
    pending.extend([candidate("wrong"), failure])
    q = query()
    t = PlannerTrace()
    assert asyncio.run(semantic_v7.plan(q, q.memory, t)) is None
    assert len(sent) == 2 and t.mode == "REJECTED" and t.stop_reason == reason
    result = asyncio.run(dialogue_v7.recover({"query": q, "usage": t}))
    assert result["decision"].action == "ASK" and "tăng cơ" in result["decision"].reply
    assert not result["decision"].slots and not result["decision"].operations


def test_budget(provider):
    sent, pending = provider
    pending.append(candidate("wrong"))
    t = PlannerTrace()
    assert not asyncio.run(semantic_v7.plan(query(), {"maxCalls": 2, "timeoutMs": 1500}, t))
    assert len(sent) == 1 and t.stop_reason == "INSUFFICIENT_BUDGET"


def test_ready_draft():
    t = PlannerTrace(mode="REJECTED")
    q = query(collecting=False, missing=[])
    result = asyncio.run(dialogue_v7.recover({"query": q, "usage": t}))
    assert result["decision"].reply == dialogue_v7.CHECK


def test_no_evidence(provider):
    sent, pending = provider
    pending.append(candidate(quote="tùy", evidence="tùy"))
    d, trace = asyncio.run(dialogue_v7.dialogue(query("tùy"), usage=PlannerTrace()))
    assert len(sent) == 1 and trace.stop_reason == "INSUFFICIENT_EVIDENCE"
    assert d.action == "ASK" and "tăng cơ" in d.reply
    assert not d.slots and trace.mode == "REJECTED"


@pytest.mark.parametrize("timeout", [True, False])
def test_graph_retry_without_fast_path(provider, timeout):
    sent, pending = provider
    pending.extend([candidate("wrong"), httpx.ReadTimeout("deadline") if timeout else candidate()])
    q = query("Tăng cơ là mục tiêu của tôi", pendingScope="BOTH")
    snapshot = q.model_dump()
    d, trace = asyncio.run(dialogue_v7.dialogue(q, usage=PlannerTrace()))
    assert len(sent) == 2 and trace.failures == ["UNGROUNDED_FACT"]
    assert q.model_dump() == snapshot
    if timeout:
        assert d.action == "ASK" and "tăng cơ" in d.reply and trace.mode == "REJECTED"
        assert "chỉnh" not in d.reply and not d.operations
    else:
        assert d.action == "CONTINUE" and d.scope == "BOTH"
        assert d.slots["temporaryGoal"] == "MUSCLE_GAIN"
        assert not d.startDate and not d.durationDays


def test_scope_and_meal_label():
    q = query(pendingScope="BOTH")
    d, t = asyncio.run(dialogue_v7.dialogue(q, usage=PlannerTrace()))
    assert d.scope == "BOTH" and not t.calls
    assert d.slots["dietaryPreferences"] == ["Tăng cơ"]


def test_missing_order_alone_does_not_trigger_goal_fast_path():
    q = query(missing=["temporaryGoal", "equipment", "ASK_WORKOUT"])
    result = dialogue_v7.authorize({"query": q, "usage": PlannerTrace()})
    assert result.get("source") != "verified_goal"


def test_schema_is_scoped_to_single_retry(provider):
    sent, pending = provider
    pending.extend([candidate("wrong"), candidate()])
    q = query()
    asyncio.run(semantic_v7.plan(q, q.memory, PlannerTrace()))
    before, after = [r["tools"][0]["function"]["parameters"] for r in sent]
    assert "EDIT" in before["properties"]["intent"]["enum"]
    assert "EDIT" not in after["properties"]["intent"]["enum"]
    assert after["$defs"]["_Fact"]["properties"]["quote"]["enum"] == [q.message]


def test_muscle_is_not_three_minutes():
    q = query("Tôi ưu tiên phát triển cơ bắp", pendingScope="BOTH")
    d, t = asyncio.run(dialogue_v7.dialogue(q, usage=PlannerTrace()))
    assert d.action == "CONTINUE" and d.slots["temporaryGoal"] == "MUSCLE_GAIN"
    assert "preferredSessionMinutes" not in d.slots and not t.calls


@pytest.mark.parametrize("text", ["30p", "30 phút", "30min"])
def test_duration_keeps_numeric_abbreviation(text):
    assert dialogue_v7.v6._calendar(query(text))["slots"]["preferredSessionMinutes"] == 30


def test_no_goal_evidence_even_after_bad_quote(provider):
    sent, pending = provider
    pending.append(candidate("invented", evidence="tùy"))
    d, t = asyncio.run(dialogue_v7.dialogue(query("tùy"), usage=PlannerTrace()))
    assert d.action == "ASK" and not d.slots
    assert t.stop_reason == "INSUFFICIENT_EVIDENCE" and len(sent) == 1
