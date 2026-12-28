import asyncio
from types import SimpleNamespace

import pytest

from app.agent_v2 import task_v36 as agent


def request(message="có", session=False):
    day = "2026-12-27"
    return SimpleNamespace(
        message=message, context="BOTH", today=agent.dt.date(2026, 12, 25),
        startDate=agent.dt.date(2026, 12, 26), durationDays=7,
        memory={"draftRevision": 7, "workoutDates": ["2026-12-26", day], "maxCalls": 3,
                    "sessionStarts": {day: ["10:00", "17:00"]},
                    "waitingExercise": {"date": day, "attempts": 0, "refs": ["10:00"] if session else [],
                                         "missing": "SESSION_CONFIRM" if session else "REST_CONFIRM"}})


def run(monkeypatch, q, acts):
    monkeypatch.setenv("AI_AGENT_V35_ENABLED", "true")
    calls = []

    async def mock(state, **kwargs):
        calls.append(state.get("feedback"))
        state["usage"].calls += 1
        act = acts[len(calls)-1]
        return {"proposal": {"dialogueAct": "CONFIRM" if act == "BAD" else act, "scope": "WHOLE",
                                 "consent": "invented" if act == "BAD" else q.message}}

    monkeypatch.setattr(agent.base, "propose", mock)
    result = asyncio.run(agent.compiled.ainvoke({"query": q, "usage": SimpleNamespace(calls=0)}))
    return result["decision"], calls


@pytest.mark.parametrize("session", [True, False])
def test_confirm(monkeypatch, session):
    result, calls = run(monkeypatch, request(session=session), ["BAD", "CONFIRM"])
    assert calls[1]["reason"] and result.action == "EDIT"
    op, = result.operations
    assert op.kind == ("CANCEL_SESSION" if session else "SKIP_WORKOUT")
    assert str(op.date) == "2026-12-27"
    assert op.time == ("10:00" if session else None)


@pytest.mark.parametrize("message,act", [
    ("giữ nguyên thực đơn", "PARTIAL"), ("giữ nguyên thực đơn", "CONFIRM"), ("có nhưng đổi sang thứ bảy", "CONFIRM"),
    ("không", "CONFIRM"), ("có?", "CONFIRM"), ("khoan làm đã", "CONFIRM"), ("có nếu được", "CONFIRM"),
    ("lưu giáo án", "CONFIRM"), ("thứ bảy", "CONFIRM")])
def test_abstain(monkeypatch, message, act):
    q = request(message)
    result, calls = run(monkeypatch, q, [act, act])
    assert len(calls) <= 2 and result.action == "ASK" and not result.slots
    assert q.memory["waitingExercise"]["missing"] == "REST_CONFIRM"


def test_stale(monkeypatch):
    q = request()
    q.memory["workoutDates"].pop()
    result, calls = run(monkeypatch, q, [])
    assert not calls and result.slots["exerciseTask"]["missing"] == "CLEAR"


def test_decline(monkeypatch):
    result, _ = run(monkeypatch, request("thôi"), ["DECLINE"])
    assert result.action == "ASK" and result.slots["exerciseTask"]["missing"] == "CLEAR"


def test_change(monkeypatch):
    result, _ = run(monkeypatch, request("26/12/2026"), ["CHANGE_DATE"])
    assert result.action == "ASK" and result.slots["exerciseTask"]["date"] == "2026-12-26"


def test_routing(monkeypatch):
    for v in (33, 35, 36):
        monkeypatch.setenv(f"AI_AGENT_V{v}_ENABLED", "true")
    q = request()
    q.role, q.media, q.collecting = "STUDENT", "NONE", False
    assert agent.applies(q)
    q.memory["waitingExercise"] = None
    assert not agent.applies(q)
    q = request()
    q.role, q.media, q.collecting = "STUDENT", "NONE", False
    monkeypatch.delenv("AI_AGENT_V36_ENABLED")
    assert not agent.applies(q)


def test_timeout(monkeypatch):
    q = request()
    q.allowModel = True
    q.memory["timeoutMs"] = 1
    provider = agent.base.provider
    monkeypatch.setattr(provider, "settings", SimpleNamespace(
        qa_stop_outbound=False, f01_provider="openai", openai_api_url=provider.ENDPOINT,
        openai_api_key=SimpleNamespace(get_secret_value=lambda: "test")))

    async def stall(*args, **kwargs):
        await asyncio.sleep(1)

    monkeypatch.setattr(agent.base, "propose", stall)
    result = asyncio.run(agent.plan(q, SimpleNamespace(calls=0)))
    assert result.action == "ASK" and not result.slots
    assert q.memory["waitingExercise"]["date"] == "2026-12-27"
