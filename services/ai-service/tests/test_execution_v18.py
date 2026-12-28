import asyncio

import pytest
from fastapi import Response
from test_semantic_v7 import request

from app.agent_v2 import memory_v18
from app.api.routes.internal_agent_v2 import dialogue_turn

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14, 16, 17, 18):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def turn(msg, **memory):
    h = Response()
    q = request(message=msg, context="BOTH", startDate="2026-12-23", durationDays=7, memory=memory)
    d = asyncio.run(dialogue_turn(q, h))
    assert h.headers["X-Agent-Revision"] == "18" and h.headers["X-Plan-Version"] == "14"
    return d


@pytest.mark.parametrize("slot", list(memory_v18.MEALS))
def test_same_slot(provider, slot):
    d = turn("Bữa đó đổi lại thành 12h45", referenceMealSlot=slot, referenceDate="2026-12-24")
    assert d.action == "EDIT" and len(d.operations) == 1
    op = d.operations[0]
    assert op.slot == slot and op.time == "12:45" and op.date.day == 24
    assert not provider[0]


@pytest.mark.parametrize(
    "ref",
    [
        {},
        {"referenceDate": "2026-12-24"},
        {"referenceMealSlot": "DINNER", "referenceDate": "2027-01-01"},
        {"referenceWorkout": True, "referenceDate": "2026-12-24"},
    ],
)
def test_missing_anchor(provider, ref):
    assert turn("Bua do doi lai thanh 20h45", **ref).action == "ASK"
    assert not provider[0]


def test_specific_meal(provider):
    d = turn("Chuyen bua toi hom do sang 20h15", referenceDate="2026-12-26", referenceWorkout=True)
    assert d.action == "EDIT" and d.operations[0].slot == "DINNER"
    assert not provider[0]


def test_goal():
    slots = {"dietaryPreferences": ["ít dầu"]}
    memory_v18.restore_goal("BOTH", slots, {"dietaryPreferences": ["Giảm cân"]})
    assert slots["dietaryPreferences"] == ["ít dầu", "Giảm cân"]


def test_complete_combined(provider):
    msg = "Tao lich tap va thuc don 7 ngay tu 08/02/2027, giam can, tap 3 buoi moi tuan, 30 phut moi buoi, tai nha khong dung dung cu, khong chan thuong va khong di ung thuc pham."
    h = Response()
    d = asyncio.run(dialogue_turn(request(message=msg), h))
    assert h.headers["X-Plan-Mode"] == "INDEPENDENT"
    assert not provider[0] and d.action == "CREATE" and d.scope == "BOTH"
    assert "Giảm cân" in d.slots["dietaryPreferences"]
    assert d.slots["preferredSessionMinutes"] == 30
    q = request(message=msg + " Nhưng đừng tạo.")
    assert not memory_v18.complete_combined(
        q, {"slots": d.slots, "durationDays": 7, "startDate": d.startDate}
    )


@pytest.mark.parametrize(
    "msg", ["Bữa đó cho mình dời sang 13:05 nhé", "Bua ay cho toi doi lai thanh 13h05"]
)
def test_polite_move(msg, provider):
    d = turn(msg, referenceDate="2026-12-26", referenceMealSlot="LUNCH")
    assert d.action == "EDIT" and d.operations[0].slot == "LUNCH"
    assert d.operations[0].time == "13:05" and not provider[0]


@pytest.mark.parametrize(
    "msg",
    ["Đừng đổi bữa đó sang 13:05", "Nếu đổi bữa đó sang 13:05 thì sao?", "Buổi đó đổi sang 13:05"],
)
def test_do_not_move(msg, provider):
    d = turn(msg, referenceDate="2026-12-26", referenceMealSlot="LUNCH")
    assert d.action != "EDIT"


@pytest.mark.parametrize(("minutes", "count"), [(30, 5), (40, 6)])
def test_time_budget(minutes, count):
    from types import SimpleNamespace

    from app.services.compact_plans import _workout_offsets
    from app.services.training_v4 import TARGET_OPTIONS, decode_timed, timed_format

    day = "2027-03-01"
    candidates = [SimpleNamespace(candidateKey=str(i), exerciseName=str(i)) for i in range(count)]
    fmt = timed_format([day], candidates, minutes)
    for option in TARGET_OPTIONS[minutes]:
        data = {
            "start": "09:00",
            "summary": "Tập",
            "calendar": {day: [f"{i + 1}:{option}" for i in range(count)]},
        }
        raw, _, _ = decode_timed(data, fmt, candidates)
        _, duration = _workout_offsets(raw["calendar"][day], minutes, candidates, False)
        assert duration == minutes


def test_empty_catalog_needs_estimates():
    from types import SimpleNamespace as Obj

    from app.agent_v2.worker_v14 import check

    req = Obj(
        foodCandidates=[],
        modelContext={"mealGoal": "MAINTENANCE"},
        requestedPeriod=Obj(
            startDate="2027-03-01",
            totalDays=1,
            inclusiveEndDate="2027-03-01",
            endExclusive="2027-03-02",
        ),
    )
    item = Obj(aiKcalPer100g=None, basis="GRAM", sequenceNumber=1, catalogKey=None)
    meal = Obj(mealSlot="DINNER", items=[item])
    day = Obj(date="2027-03-01", meals=[meal])
    assert check(req, [day], "MEALS") == "MISSING_ESTIMATE"
    item.aiKcalPer100g = 110
    assert check(req, [day], "MEALS") is None
    day.meals.append(meal)
    assert check(req, [day], "MEALS") == "AMBIGUOUS_MEAL"


def test_literal_food_notes():
    assert memory_v18.food_notes("Soạn menu, thích canh chua, chuộng bữa tối nhẹ.") == [
        "thích canh chua",
        "chuộng bữa tối nhẹ",
    ]
    for text in ["Không thích rau", "Thích món cá nhưng dị ứng", "thích món cá?", "thích rau 123"]:
        assert memory_v18.food_notes(text) == []


def test_menu_fact_keys():
    from app.agent_v2.semantic_v7 import _CompactPlan

    for scope in ("thực đơn", "lịch tập và thực đơn"):
        q = request(message=f"Soạn {scope} 10 ngày, mục tiêu giảm cân, không dị ứng.")
        schema = _CompactPlan.model_json_schema()
        memory_v18.focus_planner(q, {"messages": [{"content": ""}]}, schema)
        keys = schema["$defs"]["_Fact"]["properties"]["key"]["enum"]
        assert ("preferredTime" in keys) == (scope != "thực đơn")
        assert "foodRestrictions" in keys
