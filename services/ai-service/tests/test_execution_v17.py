"""Regression tests for the compact planner, authorization and short worker formats."""

import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import Response
from test_semantic_v7 import request, response

from app.agent_v2 import planner_v17
from app.api.routes.internal_agent_v2 import dialogue_turn
from app.services.compact_plans import full_meal_format, unpack_full_meals
from app.services.training_v4 import decode_timed, timed_format

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14, 16, 17):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def turn(message, **kwargs):
    h = Response()
    result = asyncio.run(dialogue_turn(request(message=message, **kwargs), h))
    assert h.headers["X-Agent-Revision"] == "17"
    assert h.headers["X-Plan-Version"] == "14"
    return result


def test_small_schema_denies_editor_fields(provider):
    sent, replies = provider
    msg = "Giúp mình xếp lịch ăn 12 ngày."
    answer = response(
        evidence="ăn", tasks=["MEALS"], durationDays=12, mealsAfterWorkout=False, facts=[]
    )
    replies.append(answer)
    assert turn(msg).action == "ASK"
    fn = answer["choices"][0]["message"]["tool_calls"][0]["function"]
    body = json.loads(fn["arguments"])
    for key in ("operations", "swap"):
        assert key not in sent[0]["tools"][0]["function"]["parameters"]["properties"]
        del body[key]
    fn["arguments"] = json.dumps(body)
    replies.append(answer)
    assert turn(msg).scope == "MEALS"


@pytest.mark.parametrize(
    "message",
    [
        "Không muốn dời bữa tối ngày 24/12/2026 đến 20h.",
        "Dời giờ tập buổi thứ 2 thành 9h rồi xóa buổi cuối.",
        "Nếu chuyển giờ tập buổi thứ 2 sang 9h thì sao?",
        "Đổi giờ tập buổi thứ 2 thành 26h.",
    ],
)
def test_partial_move_disallowed(message):
    assert not planner_v17.normalize_edit(
        request(message=message, context="BOTH", durationDays=7, startDate="2026-12-23")
    )


@pytest.mark.parametrize(
    "msg,day,clock",
    [
        ("Lùi bữa trưa ngày 25/12/2026 đến 13:10 giúp mình", 25, "13:10"),
        ("Đổi giờ tập buổi thứ 2 thành 9h00.", 27, "09:00"),
        ("Đặt lại bữa tối ngày 28/12 lúc 20:30.", 28, "20:30"),
    ],
)
def test_clock_resolution(msg, day, clock, provider):
    d = turn(
        msg,
        context="BOTH",
        durationDays=7,
        startDate="2026-12-23",
        memory={"workoutDates": ["2026-12-23", "2026-12-27"]},
    )
    assert not provider[0] and d.action == "EDIT"
    assert d.operations[0].date.day == day and d.operations[0].time == clock


def test_constraints_and_permissions(provider):
    d = turn("Vì dị ứng cá nên cần bạn soạn cho mình menu 8 ngày.")
    assert d.slots["allergies"] == ["cá", "fish"]
    d = turn("Soạn lịch tập 5 ngày và lưu ý đau vai nhé.")
    assert d.slots["limitations"] == ["đau vai"]
    assert turn("Lưu vào kho").action == "ASK"
    assert turn("Đau vai, lập lịch tập 5 ngày", role="TRAINER").action != "CREATE"
    assert not provider[0]


def test_long_session_bound():
    candidates = [SimpleNamespace(candidateKey=str(i)) for i in range(6)]
    fmt = timed_format(["2027-02-01"], candidates, 40)
    entries = [f"{i}:4x8r/60" for i in range(1, 7)]
    raw = {"start": "12:00", "summary": "test", "calendar": {"2027-02-01": entries}}
    decoded, _, _ = decode_timed(raw, fmt, candidates)
    assert len(decoded["calendar"]["2027-02-01"]) == 6
    entries.pop()
    with pytest.raises(ValueError):
        decode_timed(raw, fmt, candidates)


def test_compact_ingredient_order_and_unknowns():
    fmt = full_meal_format(short=True)
    meal = {
        "title": "test",
        "s": "100|130|Cơm",
        "p": "80|?|Đậu",
        "v": "50|20|Rau",
        "f": "10|900|Dầu",
    }
    recipes = {key: meal for key in fmt["schema"]["properties"]["recipes"]["properties"]}
    raw = {"summary": "test", "recipes": recipes}
    decoded = unpack_full_meals(raw, fmt)["recipes"]["LUNCH0"]["ingredients"]
    assert [item["food"] for item in decoded] == ["Cơm", "Đậu", "Rau", "Dầu"]
    assert decoded[1]["aiKcalPer100g"] is None
    del meal["s"]
    with pytest.raises(ValueError):
        unpack_full_meals(raw, fmt)


def test_duration_is_not_frequency():
    slots = {"preferredDaysPerWeek": 7, "preferredSessionMinutes": 40}
    q = request(message="Chỉ xếp lịch tập 7 ngày, mỗi buổi 40 phút.")
    planner_v17.refine_slots(q, "WORKOUT", slots, {"preferredSessionMinutes": 40})
    assert slots == {"preferredSessionMinutes": 40}
