import asyncio
import datetime as dt
from types import SimpleNamespace

import pytest

from app.agent_v2 import task_v34 as agent


def query(text, waiting=None):
    return SimpleNamespace(
        message=text,
        context="BOTH",
        today=dt.date(2026, 12, 25),
        startDate=dt.date(2026, 12, 25),
        durationDays=7,
        memory={
            "draftRevision": 7,
            "images": {"T5": "hít đất (push-up)"},
            "maxCalls": 2,
            "waitingExercise": waiting,
            "workoutDates": ["2026-12-26", "2026-12-27"],
        },
    )


def plan(action="ASK", items=None):
    return {"action": action, "items": items or [], "missing": "", "consent": "", "equipment": ""}


def check(q, p):
    return agent.check(q, agent.recall({"query": q})["data"], p)


def add(day=""):
    return plan("ADD", [{"source": "T5", "day": day, "text": "bài này"}])


@pytest.mark.parametrize("answer", ["thứ 7", "ngày 26", "26/12", "26/12/2026"])
def test_resume(answer):
    result = check(query("thêm bài này vào lịch"), add())
    waiting = result.slots["exerciseTask"]
    assert waiting["refs"] == ["T5"]
    action = check(query(answer, waiting), plan())
    assert action.operations[0].exercise == "V33:ADD:T5"
    assert str(action.operations[0].date) == "2026-12-26"


def test_expired_ref():
    task = check(query("thêm bài này"), add()).slots["exerciseTask"]
    q = query("ngày 26", task)
    q.memory["images"] = {}
    assert check(q, plan()).slots["exerciseTask"]["missing"] == "CLEAR"


@pytest.mark.parametrize("repair", [True, False])
def test_graph_repair(monkeypatch, repair):
    calls = []

    async def fake(state, **kwargs):
        calls.append(state.get("feedback"))
        state["usage"].calls += 1
        if len(calls) == 2 and repair:
            return {"proposal": add("thu 7")}
        return {"proposal": plan()}

    monkeypatch.setattr(agent.prior, "propose", fake)
    q = query("thêm bài này vào thứ 7 cho tôi")
    state = asyncio.run(agent.compiled.ainvoke({"query": q, "usage": SimpleNamespace(calls=0)}))
    assert len(calls) == 2 and calls[1]["code"] == "UNJUSTIFIED_CLARIFICATION"
    assert state["decision"].action == ("EDIT" if repair else "ASK")


def test_stop():
    q = query("thêm bài này")
    for i in range(3):
        q.memory["waitingExercise"] = check(q, add()).slots["exerciseTask"]
    assert q.memory["waitingExercise"]["missing"] == "CLEAR"


def test_cancel():
    q = query("thêm bài này")
    waiting = check(q, add()).slots["exerciseTask"]
    result = check(query("thôi hủy", waiting), plan("CANCEL"))
    assert result.slots["exerciseTask"]["missing"] == "CLEAR"


def test_two_images():
    q = query("Thêm bài này vào thứ 7")
    q.memory["images"]["T6"] = "squat"
    task = check(q, add("thu 7")).slots["exerciseTask"]
    assert task["date"] == "2026-12-26"
    q.memory["waitingExercise"] = task
    q.message = "ảnh đầu tiên"
    assert check(q, plan("RESUME")).operations[0].exercise == "V33:ADD:T5"
