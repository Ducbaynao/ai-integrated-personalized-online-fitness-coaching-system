import asyncio
import datetime as dt
import json
from types import SimpleNamespace

import pytest
from test_semantic_v7 import request, response

from app.agent_v2 import calendar_v23 as cal
from app.agent_v2 import dialogue_v7
from app.agent_v2.planner_v14 import PlannerTrace

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14, 16, 17, 18, 19, 20, 21, 22, 221, 23):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def query(text="Thứ 2 tôi bận rồi nghỉ tập nhé", days=7):
    return request(
        message=text,
        today="2026-12-24",
        startDate="2026-12-24",
        context="BOTH",
        durationDays=days,
        memory={"maxCalls": 2, "timeoutMs": 8000},
    )


def answer(day, evidence="Thứ 2"):
    return response(
        intent="EDIT",
        tasks=["WORKOUT"],
        evidence=evidence,
        facts=[],
        durationDays=None,
        mealsAfterWorkout=False,
        operations=[
            {
                "kind": "SKIP_WORKOUT",
                "date": day,
                "time": None,
                "slot": None,
                "ingredient": None,
                "percent": None,
            }
        ],
    )


@pytest.mark.parametrize(
    "bad,rule",
    [
        (answer("2026-12-26"), "WEEKDAY_DATE_MISMATCH"),
        (answer("2026-12-28", "Thứ"), "COPY_FULL_WEEKDAY"),
    ],
)
def test_repair(provider, bad, rule):
    sent, pending = provider
    pending.extend([bad, answer("2026-12-28")])
    d, t = asyncio.run(dialogue_v7.dialogue(query(), usage=PlannerTrace()))
    assert t.calls == 2 and d.action == "EDIT" and d.operations[0].date == dt.date(2026, 12, 28)
    assert rule in sent[1]["messages"][0]["content"]
    assert json.loads(sent[0]["messages"][1]["content"])["weekdaysByDate"]["2026-12-28"] == "MONDAY"
    assert sent[0]["tools"][0]["function"]["parameters"]["properties"]["evidence"]["enum"] == [
        "Thứ 2"
    ]


def test_repeat(provider):
    provider[1].extend([answer("2026-12-26")] * 2)
    d, t = asyncio.run(dialogue_v7.dialogue(query(), usage=PlannerTrace()))
    assert not d.operations and d.action == "ASK" and t.calls == 2


@pytest.mark.parametrize(
    "text,date,days,blocked",
    [
        ("Nghỉ thứ Hai", "2026-12-26", 7, True),
        ("Nghỉ T2", "2026-12-28", 7, False),
        ("Nghỉ Chủ nhật", "2026-12-27", 7, False),
        ("Bỏ buổi tập thứ hai", "2026-12-25", 7, False),
        ("Thứ 2 nghỉ", "2026-12-28", 14, True),
        ("Nghỉ thứ hai tuần sau", "2026-12-28", 14, False),
        ("Nghỉ thứ hai tuần này", "2026-12-28", 14, True),
    ],
)
def test_calendar(text, date, days, blocked):
    assert bool(cal.problem(query(text, days), [SimpleNamespace(date=date)])) == blocked


def test_conflicting_date():
    assert (
        cal.problem(query("Thứ hai 26/12 nghỉ"), [SimpleNamespace(date="2026-12-28")])
        == "CONFLICTING_DATE"
    )


def test_flags_off(monkeypatch):
    monkeypatch.delenv("AI_AGENT_V23_ENABLED")
    assert not cal.enabled(query())


def test_mixed_intent(provider):
    mixed = answer("2026-12-28")
    tool = mixed["choices"][0]["message"]["tool_calls"][0]["function"]
    tool["arguments"] = tool["arguments"].replace("EDIT", "RESCHEDULE")
    provider[1].extend([mixed, answer("2026-12-28")])
    d, t = asyncio.run(dialogue_v7.dialogue(query(), usage=PlannerTrace()))
    assert d.action == "EDIT" and t.calls == 2
    assert "OPERATIONS_REQUIRE_EDIT" in provider[0][1]["messages"][0]["content"]


@pytest.mark.parametrize(
    "kind,clause,allowed",
    [
        ("SKIP_WORKOUT", "giữ nguyên thực đơn", True),
        ("SKIP_WORKOUT", "giữ nguyên lịch tập", False),
        ("SKIP_MEALS", "giữ nguyên lịch tập", True),
        ("SKIP_MEALS", "giữ nguyên thực đơn", False),
    ],
)
def test_protected_component(kind, clause, allowed):
    from app.agent_v2 import edit_parser

    q = query("Thứ 2 " + ("nghỉ tập" if kind == "SKIP_WORKOUT" else "bỏ thực đơn") + ", " + clause)
    req = edit_parser.EditRequest(
        message=q.message, today=q.today, startDate=q.startDate, endExclusive="2026-12-31"
    )

    def check():
        return edit_parser.extract_v5(req, proposed=[{"kind": kind}])

    if allowed:
        assert check() is None
    else:
        with pytest.raises(edit_parser.Ambiguous):
            check()


def test_date_enum(provider):
    provider[1].append(answer("2026-12-28"))
    asyncio.run(dialogue_v7.dialogue(query(), usage=PlannerTrace()))
    schema = provider[0][0]["tools"][0]["function"]["parameters"]
    assert schema["$defs"]["_Operation"]["properties"]["date"]["enum"] == ["2026-12-28"]


def test_recurring_retry_preserves_intent():
    from app.agent_v2.reflection_v20 import constrain_retry

    schema = {"properties": {"operations": {"type": "array"}}}
    payload = {"tools": [{"function": {"parameters": schema}}]}
    feedback = {"rule": "OPERATIONS_REQUIRE_EDIT"}
    constrain_retry(query("Tôi bận thứ hai hàng tuần"), payload, feedback)
    assert schema["properties"]["operations"]["maxItems"] == 0
    assert "RESCHEDULE" in feedback["strategy"]


def test_negation_cannot_redirect_to_meals():
    q = query("Thứ 2 tôi không muốn nghỉ tập, giữ nguyên nhé")
    assert (
        cal.problem(q, [SimpleNamespace(kind="SKIP_MEALS", date="2026-12-28")])
        == "NEGATED_WORKOUT_SKIP"
    )


def test_fifth_session_is_not_thursday():
    q = query("Bỏ buổi tập thứ 5")
    q.memory["workoutDates"] = [
        "2026-12-24",
        "2026-12-25",
        "2026-12-27",
        "2026-12-28",
        "2026-12-30",
    ]
    assert cal.problem(q, [SimpleNamespace(date="2026-12-24")]) == "SESSION_ORDINAL_MISMATCH"
    assert cal.problem(q, [SimpleNamespace(date="2026-12-30")]) is None
