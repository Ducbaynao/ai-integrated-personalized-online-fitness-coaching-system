"""Local regression tests for the V16 route, including negative controls."""

import asyncio

import pytest
from fastapi import Response
from test_semantic_v7 import request, response

from app.agent_v2 import quality_v16 as checks
from app.api.routes.internal_agent_v2 import dialogue_turn

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14, 16):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def turn(text, **fields):
    h = Response()
    d = asyncio.run(dialogue_turn(request(message=text, **fields), h))
    assert h.headers["X-Plan-Version"] == "14"
    assert h.headers["X-Agent-Revision"] == "16"
    return d


@pytest.mark.parametrize(
    "item,key,value",
    [
        ("dị ứng tôm, hãy giúp mình lên thực đơn", "allergies", "tôm"),
        ("đau lưng, giúp mình lập lịch tập", "limitations", "đau lưng"),
    ],
)
def test_confirmed_constraint(provider, item, key, value):
    d = turn(f"Tôi {item} 8 ngày.")
    assert d.action == "CREATE" and d.durationDays == 8 and value in d.slots[key]
    assert not provider[0]


@pytest.mark.parametrize(
    "message",
    [
        "Tôi dị ứng tôm, đừng lên thực đơn 7 ngày.",
        "Tôi không đau vai, giúp mình lập lịch tập 7 ngày.",
        "Tôi đau vai, giúp mình lập lịch tập 99 ngày.",
        "Nếu tôi đau vai, giúp mình lập lịch tập 7 ngày?",
    ],
)
def test_safety_parser_never_infers_consent(message):
    assert not checks.safety_create(request(message=message))


def test_exact_move_and_negation(provider):
    state = {
        "context": "BOTH",
        "startDate": "2026-12-23",
        "durationDays": 7,
        "memory": {"workoutDates": ["2026-12-23"]},
    }
    msg = "Dời giờ tập ngày 23/12/2026 sang 6h30 nhé."
    d = turn(msg, **state)
    assert d.action == "EDIT" and d.operations[0].time == "06:30"
    assert turn("Đừng " + msg, **state).action == "ASK"
    assert not provider[0]


def test_reject_wrong_context():
    msg = "Dời giờ tập ngày 23/12/2026 sang 6h30 nhé."
    assert not checks.explicit_move(request(message=msg))
    assert not checks.explicit_move(request(message=msg + " Và xóa bữa tối.", context="BOTH"))


def test_missing_fields(provider):
    args = {
        "context": "WORKOUT",
        "collecting": True,
        "missing": ["preferredDaysPerWeek", "preferredSessionMinutes"],
    }
    msg = "Mình sắp xếp được 4 buổi/tuần, mỗi buổi 45 phút."
    d = turn(msg, **args)
    assert d.action == "CONTINUE" and d.slots == {
        "preferredDaysPerWeek": 4,
        "preferredSessionMinutes": 45,
    }
    assert not checks.numeric_answer(request(message="Không phải " + msg, **args))
    assert not provider[0]


def test_quoted_unrelated_fact(provider):
    sent, replies = provider
    replies.append(
        response(
            tasks=["MEALS"],
            mealsAfterWorkout=False,
            evidence="menu",
            durationDays=6,
            facts=[{"key": "trainingLocation", "value": "HOME", "quote": "menu"}],
        )
    )
    d = turn("Tôi cần menu trong 6 ngày.")
    assert d.action == "CREATE" and d.scope == "MEALS" and not d.slots
    schema = sent[0]["tools"][0]["function"]["parameters"]
    assert "menu" in schema["properties"]["evidence"]["enum"]


def test_refusal_has_no_fallback_write(provider):
    sent, replies = provider
    denied = response(mealsAfterWorkout=False)
    denied["choices"][0]["message"]["refusal"] = "blocked"
    replies.append(denied)
    d = turn("Giúp mình soạn thực đơn 8 ngày.", memory={"maxCalls": 2})
    assert d.action == "ASK" and not d.slots and len(sent) == 1


@pytest.mark.parametrize("n", [3, 4, 5, 6])
def test_simple_short_menu(n):
    profile = {"noAllergiesReported": True}
    context = {"mealGoal": "MAINTENANCE", "dietaryProfile": profile}
    assert checks.simple_short_menu(range(n), context)
    for field in ("allergies", "dietaryPreferences", "foodRestrictions"):
        assert not checks.simple_short_menu(range(n), {"dietaryProfile": profile | {field: ["x"]}})
    assert not checks.simple_short_menu(range(n), context | {"safetyFlags": ["x"]})
    assert not checks.simple_short_menu(range(2), context)
    assert not checks.simple_short_menu(range(n), {})
