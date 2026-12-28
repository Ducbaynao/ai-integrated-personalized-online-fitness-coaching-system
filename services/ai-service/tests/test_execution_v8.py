"""Exercise the full internal turn handler with an offline provider."""

import asyncio
from copy import deepcopy

import pytest
from fastapi import Response

pytest.importorskip("langgraph")
from test_semantic_v7 import request, response

from app.api.routes.internal_agent_v2 import dialogue_turn

pytest_plugins = ["test_semantic_v7"]

PLAN = [
    {"worker": "WORKOUT", "dependsOn": [], "quote": "vận động"},
    {"worker": "MEALS", "dependsOn": [], "quote": "bữa ăn"},
]


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V7_ENABLED", "true")
    monkeypatch.setenv("AI_AGENT_V8_ENABLED", "true")


def turn(**kwargs):
    resp = Response()
    result = asyncio.run(dialogue_turn(request(**kwargs), resp))
    return result, resp.headers


@pytest.mark.parametrize("serial", [True, False])
def test_dispatch(provider, serial):
    sent, replies = provider
    plan = deepcopy(PLAN)
    if serial:
        plan[1]["dependsOn"] = ["WORKOUT"]
    replies.append(response(plan=plan))
    result, h = turn()
    assert (result.action, result.scope) == ("CREATE", "BOTH")
    assert h["x-plan-mode"] == ("SERIAL" if serial else "INDEPENDENT")
    assert h["x-edit-model-calls"] == "1"
    assert "plan" in sent[0]["tools"][0]["function"]["parameters"]["required"]


def test_replans_once_with_feedback(provider):
    sent, replies = provider
    bad = deepcopy(PLAN)
    bad[0]["dependsOn"] = ["MEALS"]
    replies.extend([response(plan=bad), response(plan=PLAN)])
    result, h = turn(memory={"maxCalls": 2})
    assert result.scope == "BOTH"
    assert h["x-plan-rejection"] == "BAD_DEPENDENCY"
    assert "BAD_DEPENDENCY" in sent[1]["messages"][0]["content"]
    assert h["x-edit-output-tokens"] == "134"


@pytest.mark.parametrize(
    "bad,reason",
    [
        (PLAN[:1], "TASK_MISMATCH"),
        ([PLAN[0], PLAN[0]], "DUPLICATE_WORKER"),
        ([PLAN[0], dict(PLAN[1], quote="sai")], "QUOTE_MISMATCH"),
        ([PLAN[0], dict(PLAN[1], worker="APPLY")], "SCHEMA"),
    ],
)
def test_never_dispatch_invalid_plan(provider, bad, reason):
    sent, replies = provider
    replies.append(response(plan=bad))
    decision, h = turn()
    assert decision.action == "ASK"
    assert h["x-plan-rejection"] == reason
    assert h["x-plan-mode"] == "REJECTED"
    assert len(sent) == 1


@pytest.mark.parametrize(
    "days,tasks,reason",
    [
        (7, ["WORKOUT"], "MISSING_WORKER"),
        (8, ["WORKOUT", "MEALS"], "DURATION_MISMATCH"),
    ],
)
def test_against_original(provider, days, tasks, reason):
    _, replies = provider
    msg = "Lên lịch tập và thực đơn 7 ngày"
    plan = [dict(step, quote=msg) for step in PLAN if step["worker"] in tasks]
    replies.append(response(plan=plan, tasks=tasks, evidence=msg, durationDays=days, facts=[]))
    decision, h = turn(message=msg)
    assert decision.action == "ASK"
    assert h["x-plan-rejection"] == reason


def test_v7_is_unchanged(provider, monkeypatch):
    sent, replies = provider
    monkeypatch.delenv("AI_AGENT_V8_ENABLED")
    replies.append(response())
    decision, h = turn()
    assert decision.scope == "BOTH"
    assert "x-plan-mode" not in h
    assert "plan" not in sent[0]["tools"][0]["function"]["parameters"]["properties"]


def test_local_diagnosis_filters_input_and_rejects_invented_steps():
    import httpx

    from app.agent_v2.diagnose_v8 import diagnose

    calls = []

    def handler(req):
        calls.append(req)
        assert b"PRIVATE" not in req.content
        return httpx.Response(200, json={"response": '{"step":99,"cause":"PLANNING"}'})

    row = {
        "version": 8,
        "action": "WORKOUT_CHECK",
        "status": "FAIL",
        "stopReason": "SESSION_COUNT",
        "message": "PRIVATE",
    }
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert diagnose([row], client, "local")["issues"] == [1]
        assert not calls
        other = dict(row, action="MEALS_CHECK", stopReason="PRIVATE")
        result = diagnose([row, other], client, "local")
        assert result["hypothesis"] is None
        assert len(calls) == 1


def test_wrong_worker_valid_schema(provider):
    _, replies = provider
    msg = "Lên thực đơn 7 ngày"
    replies.append(
        response(
            plan=[dict(PLAN[0], quote=msg)],
            tasks=["WORKOUT"],
            evidence=msg,
            facts=[],
            durationDays=7,
        )
    )
    decision, h = turn(message=msg)
    assert decision.action == "ASK"
    assert h["x-plan-rejection"] == "WRONG_WORKER"


def test_effective_contract_catches_mismatch_after_planner(monkeypatch):
    from app.agent_v2 import semantic_v7

    async def malformed(q, memory, usage):
        return semantic_v7.Proposal(intent="CREATE", tasks=["MEALS"], evidence=q.message)

    monkeypatch.setattr(semantic_v7, "plan", malformed)
    result, headers = turn(message="Tạo lịch tập 7 ngày")
    assert result.action == "ASK"
    assert headers["x-plan-rejection"] == "SCOPE_CHANGE"


@pytest.mark.parametrize(
    "domain,worker",
    [
        ("lịch tập", "WORKOUT"),
        ("thực đơn", "MEALS"),
        ("giáo án", "WORKOUT"),
        ("lịch ăn", "MEALS"),
    ],
)
@pytest.mark.parametrize("duration,days", [("7 ngày", 7), ("2 tuần", 14)])
@pytest.mark.parametrize("correct", [True, False])
def test_matched_v7_v8_fault_injection(
    provider, monkeypatch, domain, worker, duration, days, correct
):
    """Same mocked classification, differing only by V8 typed plan. Never calls an API."""
    _, replies = provider
    msg = f"Tạo cho tôi {domain} trong {duration}"
    selected = worker if correct else ("MEALS" if worker == "WORKOUT" else "WORKOUT")
    base = {"tasks": [selected], "evidence": msg, "facts": [], "durationDays": days}
    replies.extend(
        [
            response(**base),
            response(**base, plan=[{"worker": selected, "dependsOn": [], "quote": domain}]),
        ]
    )
    monkeypatch.setenv("AI_AGENT_V8_ENABLED", "false")
    legacy, _ = turn(message=msg)
    monkeypatch.setenv("AI_AGENT_V8_ENABLED", "true")
    updated, _ = turn(message=msg)
    assert legacy.action == "CREATE" and legacy.scope == selected
    if correct:
        assert updated == legacy
    else:
        assert updated.action == "ASK"
