import json

import pytest
from test_agent_v2 import EventConflict, InMemorySaver, advance, build_graph, digest, event
from test_workout_v21 import dates, generate, reply, request

from app.agent_v2.graph import decision


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (4, 5, 14, 21, 22):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def state(saver, key="thread"):
    return build_graph(saver).get_state({"configurable": {"thread_id": digest(key)}}).values


def test_replay_and_thread_isolation():
    saver = InMemorySaver()
    a = event(1, goalKnown=False)
    advance(saver, a)
    advance(saver, a)
    advance(saver, event(2, workoutReady=True, allergyKnown=False))
    advance(saver, event(3, threadId=digest("other")))
    m = state(saver)["working"]
    assert [s["action"] for s in m["steps"]] == ["ASK_GOAL", "ASK_ALLERGY"]
    assert m["ready"] == ["WORKOUT"]
    assert len(state(saver, "other")["working"]["steps"]) == 1
    assert digest("thread") not in json.dumps(m)
    advance(saver, event(4, revision=1))
    fresh = state(saver)["working"]
    assert fresh["actions"] == ["ASK_GOAL", "ASK_ALLERGY", "GENERATE_WORKOUT"]
    assert fresh["ready"] == []
    assert len(state(saver)["working"]["steps"]) == 1


def test_bound_and_stale_handoff():
    saver = InMemorySaver()
    for i in range(10):
        advance(saver, event(i, goalKnown=bool(i % 2)))
    latest = state(saver)
    assert len(latest["working"]["steps"]) == 6
    latest["working"]["steps"][-1]["action"] = "COMPLETE"
    with pytest.raises(EventConflict):
        decision(latest)


def test_workout_evidence_scoped_to_retry():
    req = request(7, 7)
    req.modelContext["safetyFlags"] = ["NO_LOCAL_CHANGES"]
    for _ in range(2):
        result, calls = generate(req, [lambda b: reply(b, True), lambda b: reply(b, False)])
        assert result.status == "GENERATED"
        first, second = [json.loads(c["messages"][1]["content"]) for c in calls]
        assert "workingMemory" not in first
        memo = second["workingMemory"]
        assert memo["lockedDates"] == dates[1:]
        assert list(memo["failedDates"]) == dates[:1]
        day = memo["failedDates"][dates[0]]
        assert day["strategy"] == "REPLACE_WITH_RESISTANCE"
        assert day["remaining"]["missingResistance"] == 1
        assert len(day["previous"]) == 6


def test_retained_dose_used_only_within_safe_attempt():
    from test_workout_v21 import make, rows

    from app.agent_v2.working_v22 import repair_memory

    for flags, success in [({}, True), ({"safetyFlags": ["PAIN"]}, False)]:
        c = make(**flags)
        day = dates[0]
        expanded, errors = c.evaluate({day: rows(1)}, rows(6))
        repair_memory(c, expanded, errors, rows(6))
        result, errors = c.evaluate({day: rows(1, 2, 3, 4, 5, 5)}, [])
        assert (not errors) == success
        if success:
            assert len({r["key"] for r in result[day]}) == 6
        else:
            assert not c.retry_doses


def test_scoped_summaries():
    from types import SimpleNamespace

    from app.agent_v2.working_v22 import meal_memory, planner_memory

    summary = planner_memory(
        {"collecting": True, "facts": {"equipment": "private"}, "recentTurns": ["private"]}
    )
    assert summary["phase"] == "COLLECT" and "private" not in json.dumps(summary)
    meal = SimpleNamespace(mealSlot="DINNER", items=["private"])
    m = meal_memory([SimpleNamespace(date=dates[0], meals=[meal, meal])], "AMBIGUOUS_MEAL")
    assert m["previousDays"][0]["uniqueSlots"] == 1
    assert "private" not in json.dumps(m)


def test_duplicate_step_and_scope_reset():
    saver = InMemorySaver()
    advance(saver, event(1))
    advance(saver, event(2))
    assert len(state(saver)["working"]["steps"]) == 1
    advance(saver, event(3, scope="MEALS"))
    memo = state(saver)["working"]
    assert len(memo["steps"]) == 1 and memo["dispatch"] == ["MEALS"]


def test_planner_uses_only_filtered_memory(monkeypatch):
    from test_semantic_v7 import request as dialogue

    from app.agent_v2.semantic_v7 import _context

    q = dialogue(context="WORKOUT", collecting=True)
    source = {
        "facts": {"private": "secret", "preferredDaysPerWeek": 3},
        "openTasks": ["WORKOUT", "invalid"],
    }
    summary = _context(q, source)["workingMemory"]
    assert summary["knownFields"] == ["preferredDaysPerWeek"]
    assert summary["openTasks"] == ["WORKOUT"]
    monkeypatch.setenv("AI_AGENT_V22_ENABLED", "false")
    assert "workingMemory" not in _context(q, source)
