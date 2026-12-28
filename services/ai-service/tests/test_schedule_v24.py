import pytest
from test_semantic_v7 import request

from app.agent_v2 import dialogue_v7 as d
from app.agent_v2 import semantic_v7 as sem


@pytest.mark.parametrize("intent,tasks", [
    ("CREATE", ["WORKOUT", "MEALS"]), ("ADD", ["MEALS"]), ("CONTINUE", ["WORKOUT"])
])
def test_pending_schedule(monkeypatch, intent, tasks):
    monkeypatch.setenv("AI_AGENT_V24_ENABLED", "true")
    q = request(message="lên cả thực đơn đi", context="WORKOUT", pendingScope="BOTH",
                collecting=True, durationDays=8, today="2026-12-24", startDate="2026-12-24",
                missing=["WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN"])
    memory = {"facts": {"temporaryGoal": "MUSCLE_GAIN"}, "lastQuestion": "old"}
    context = sem._context(q, memory)
    assert context["workingMemory"]["phase"] == "CHECK_WORKOUT_TIMES"
    assert "lastQuestion" not in context and "facts" not in context
    proposal = sem.Proposal(intent=intent, tasks=tasks, durationDays=8, startDate=str(q.startDate), evidence="lên")
    assert d.planning(q, proposal).action == "RETRY"
    assert d.planning(q, proposal.model_copy(update={"durationDays": 10})).action != "RETRY"
    monkeypatch.setenv("AI_AGENT_V24_ENABLED", "false")
    assert d.planning(q, proposal).action != "RETRY"


def test_v24_ready_workout_does_not_repeat_old_goal(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V24_ENABLED", "true")
    q = request(message="thì kiểm tra giờ đi", context="WORKOUT", pendingScope="BOTH",
                collecting=True, durationDays=8, today="2026-12-24", startDate="2026-12-24",
                missing=["ASK_ALLERGY"])
    memory = {"workoutDates":["2026-12-24"], "openTasks":["MEALS"],
              "recentTurns":["Tăng cơ"], "facts":{"temporaryGoal":"MUSCLE_GAIN"}}
    data = sem._context(q, memory)
    assert data["draft"]["workout"] == "VALIDATED"
    assert not {"recentTurns","facts"} & data.keys()
    assert not sem.meals_pending(q, dict(memory, openTasks=["WORKOUT","MEALS"]))
