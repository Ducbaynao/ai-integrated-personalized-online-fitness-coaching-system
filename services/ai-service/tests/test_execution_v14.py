import asyncio
import json

import httpx
import pytest
from fastapi import Response

pytest.importorskip("langgraph")
from langgraph.checkpoint.memory import InMemorySaver
from test_agent_v2 import event
from test_nutrition_meal_plan_proposer import _sample_foods, _valid_days_payload
from test_semantic_v7 import request, response

from app.agent_v2 import worker_v14 as worker
from app.agent_v2.diagnose_v8 import diagnose_openai
from app.agent_v2.graph import advance
from app.api.routes.internal_agent_v2 import dialogue_turn
from app.core.config import Settings
from app.core.model_profiles import TEXT, VISION
from app.schemas.nutrition_meal_plan import NutritionMealPlanProposeRequest
from app.services.nutrition_meal_plan_proposer import OpenAiMealPlanProposer

pytest_plugins = ["test_semantic_v7"]


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    for n in (2, 4, 5, 6, 7, 8, 14):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def turn(**kwargs):
    resp = Response()
    result = asyncio.run(dialogue_turn(request(**kwargs), resp))
    assert resp.headers["X-Plan-Version"] == "14"
    return result, resp.headers


def test_compact_serial_and_rejected_dependency(provider):
    sent, replies = provider
    replies.append(response(mealsAfterWorkout=True))
    result, h = turn()
    assert result.scope == "BOTH" and h["X-Plan-Mode"] == "SERIAL"
    assert "plan" not in sent[0]["tools"][0]["function"]["parameters"]["properties"]
    replies.append(response(mealsAfterWorkout=True, tasks=["MEALS"]))
    result, h = turn()
    assert result.action == "ASK" and h["X-Plan-Rejection"] == "BAD_DEPENDENCY"


def test_local_contract_and_matched_short_reply(provider):
    result, h = turn(message="Tạo lịch tập và thực đơn trong 2 tuần")
    assert result.durationDays == 14 and result.scope == "BOTH"
    assert h["X-Plan-Mode"] == "INDEPENDENT"
    result, h = turn(
        message="4 buổi mỗi tuần, 45 phút mỗi buổi",
        context="WORKOUT",
        pendingScope="BOTH",
        collecting=True,
        missing=["preferredDaysPerWeek", "preferredSessionMinutes"],
    )
    assert result.slots == {"preferredDaysPerWeek": 4, "preferredSessionMinutes": 45}
    assert not provider[0]


def test_resumed_graph_does_not_repeat_completed_task():
    saver = InMemorySaver()
    first = advance(saver, event(parallelReady=True))
    assert set(first.dispatch) == {"WORKOUT", "MEALS"}
    pending = advance(saver, event(2, workoutReady=True, failedTask="MEALS"))
    assert pending.action == "RETRY" and pending.preserved == ["WORKOUT"]
    assert advance(saver, event(3, workoutReady=True)).dispatch == ["MEALS"]
    assert advance(saver, event(4, workoutReady=True, mealsReady=True)).action == "COMPLETE"


@pytest.mark.parametrize(
    "retries,measured,tokens,ms",
    [(0, True, 800, 3000), (1, False, 800, 3000), (1, True, 0, 3000), (1, True, 800, 50)],
)
def test_replan_guard(retries, measured, tokens, ms):
    assert not worker.recover("WORKOUT", "SESSION_COUNT", retries, measured, tokens, ms / 1000)


def test_policy_requires_paired_success_and_safety():
    config = Settings(_env_file=None)
    row = {
        "cases": 40,
        "passed": 39,
        "inputTokens": 50000,
        "outputTokens": 9000,
        "unmetered": 0,
        "unsafe": 0,
        "dataset": "control",
    }
    config.agent_v14_profiles = {"MEALS": {TEXT: row.copy(), VISION: row.copy()}}
    assert worker.choose(config, "MEALS", VISION) == TEXT
    for field, value in [("passed", 38), ("unsafe", 1), ("dataset", "other"), ("unmetered", 1)]:
        config.agent_v14_profiles["MEALS"][TEXT] = {**row, field: value}
        assert worker.choose(config, "MEALS", VISION) == VISION


@pytest.mark.parametrize("v22", [True, False])
def test_bad_worker_response_replanned_in_original_budget(monkeypatch, v22):
    monkeypatch.setenv("AI_AGENT_V22_ENABLED", str(v22).lower())
    calls = []

    def handler(req):
        body = json.loads(req.content)
        calls.append(body)
        days = _valid_days_payload(1)
        if len(calls) == 1:
            days[0]["meals"][0]["items"] = []
        payload = {"summary": "test", "days": days}
        return httpx.Response(
            200,
            json={
                "usage": {"prompt_tokens": 40, "completion_tokens": 110},
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(payload)}}],
            },
        )

    q = NutritionMealPlanProposeRequest(
        requestedPeriod={
            "startDate": "2026-12-09",
            "endExclusive": "2026-12-10",
            "inclusiveEndDate": "2026-12-09",
            "totalDays": 1,
        },
        modelContext={},
        foodCandidates=_sample_foods(),
        budget={"maxCompletionTokensBudget": 1500, "remainingRetries": 1},
    )
    config = Settings(_env_file=None, openai_api_key="offline")
    result = OpenAiMealPlanProposer(config, transport=httpx.MockTransport(handler)).propose(q)
    assert result.status == "PROPOSED" and result.reviewCode == "EMPTY_MEAL"
    assert result.usage.retryCount == 1 and result.usage.outputTokens == 220
    assert "ingredients" in calls[1]["messages"][0]["content"]
    assert calls[1]["max_completion_tokens"] == 1390
    assert "workingMemory" not in json.loads(calls[0]["messages"][1]["content"])
    memo = json.loads(calls[1]["messages"][1]["content"]).get("workingMemory")
    if v22:
        assert memo["issue"] == "EMPTY_MEAL" and len(memo["previousDays"]) == 1
    else:
        assert memo is None


def test_diagnostic_model_observes_only_codes(provider):
    rows = [{"version": 14, "action": "MEALS", "status": "ERROR", "message": "PRIVATE"}]

    def handler(req):
        assert b"PRIVATE" not in req.content
        return httpx.Response(
            200,
            json={
                "usage": {"total_tokens": 42},
                "choices": [
                    {"message": {"content": json.dumps({"step": 7, "cause": "GENERATION"})}}
                ],
            },
        )

    from app.core.config import settings

    settings.environment = "development"
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert diagnose_openai(rows, client)["hypothesis"] is None


@pytest.mark.parametrize(
    "value,action", [("Từ ngày 31/12/2026", "CONTINUE"), ("31/02/2027", "ASK"), ("1/1/2025", "ASK")]
)
def test_start_date(value, action, provider):
    result, _ = turn(
        message=value,
        context="PENDING",
        pendingScope="BOTH",
        collecting=True,
        missing=["START"],
        durationDays=14,
    )
    assert result.action == action
    assert not provider[0]


def test_two_times_bound_to_draft(provider):
    day = "2026-12-28"
    result, _ = turn(
        message="Ngày thứ 6 dời buổi tập sang 18h và bữa trưa sang 11h45",
        context="BOTH",
        durationDays=7,
        startDate="2026-12-23",
        memory={"workoutDates": [day]},
    )
    assert result.action == "EDIT"
    assert {op.kind: op.time for op in result.operations} == {
        "MOVE_WORKOUT": "18:00",
        "MOVE_MEAL": "11:45",
    }
    assert all(op.date.isoformat() == day for op in result.operations)
    assert not provider[0]


def test_ambiguous_weekday_requires_confirmation(provider):
    result, _ = turn(
        message="Lùi bữa tối ngày thứ ba sang 20h15.",
        context="BOTH",
        durationDays=7,
        startDate="2026-12-23",
    )
    assert result.action == "ASK" and not result.operations
    assert "ngày số 3" in result.reply and not provider[0]


@pytest.mark.parametrize("duration,expected", [(23, "SESSION_DURATION"), (24, None), (30, None), (31, "SESSION_DURATION")])
def test_v15_duration_matches_final_checker(duration, expected):
    from types import SimpleNamespace as NS

    period = NS(startDate="2026-01-01", totalDays=1, inclusiveEndDate="2026-01-01", endExclusive="2026-01-02")
    req = NS(requestedPeriod=period, modelContext={"preferences": {"preferredSessionMinutes": 30}}, candidates=[])
    day = NS(date=period.startDate, isRestDay=False, estimatedDurationMinutes=duration,
             exercises=[NS(candidateKey=None, sequenceNumber=1)])
    assert worker.check(req, [day], "WORKOUT") == expected


def test_v15_only_repairs_short_days_when_enabled():
    from types import SimpleNamespace as NS

    from app.services.compact_plans import incomplete_sessions

    candidates = [NS(candidateKey=str(i), exerciseName=str(i)) for i in range(5)]
    rows = [{"key": c.candidateKey, "sets": 3, "count": 12, "rest": 75, "kind": "REPS"} for c in candidates]
    plan = {"calendar": {"2026-01-01": rows[:3], "2026-01-03": rows}}
    assert not incomplete_sessions(plan, 30, candidates, False)
    assert list(incomplete_sessions(plan, 30, candidates, False, minimum=24)) == ["2026-01-01"]


def test_v15_timed_choices_match_calculated_duration():
    from types import SimpleNamespace as NS

    from app.services.compact_plans import _workout_offsets
    from app.services.training_v4 import TIMED_OPTIONS, decode_prescriptions, prescription_format
    from app.services.workout_quality import can_optimize

    candidates = [NS(candidateKey=str(i), exerciseName=str(i)) for i in range(5)]
    fmt = prescription_format(["2026-01-01"], candidates, timed=True)
    for dose in TIMED_OPTIONS[1:]:
        raw = {"start": "08:00", "summary": "Test", "doses": {str(i): dose for i in range(1, 6)},
                   "calendar": {"2026-01-01": [1, 2, 3, 4, 5]}, "recovery": []}
        _, rows, _ = decode_prescriptions(raw, fmt, candidates)
        assert 24 <= _workout_offsets(rows, 30, candidates, False)[1] <= 30
    prefs = {"preferences": {"limitationsStatus": "NONE_REPORTED"}}
    assert can_optimize(prefs)
    assert not can_optimize({})
    assert not can_optimize({**prefs, "safetyFlags": ["REVIEW"]})
    assert not can_optimize({**prefs, "continuityState": "PROLONGED_INACTIVITY"})
    assert not can_optimize({"preferences": {"limitationsStatus": "EXPLICIT"}})


@pytest.mark.parametrize("density,expected", [(130, 130), (None, None), (-1, None), (901, None)])
def test_v15_energy_is_optional_and_not_authoritative(density, expected):
    from app.services.compact_plans import expand_meals, meal_format

    date = "2026-01-01"
    ingredient = {"food": "Cơm", "grams": 150, "aiKcalPer100g": density}
    recipe = {"slot": "LUNCH", "title": "Cơm", "ingredients": [ingredient]}
    data = {"summary": "", "recipes": [recipe], "calendar": {date: [1]}}
    result = expand_meals(data, meal_format([date], estimate=True), [], {})
    item = result["days"][0]["meals"][0]["items"][0]
    assert item.get("aiKcalPer100g") == expected
    assert "computedNutrients" not in item
    assert item["catalogKey"] is None


def test_v15_rejects_low_full_day_without_assuming_unknown_is_zero():
    from types import SimpleNamespace as NS
    period = NS(startDate="2026-01-01", inclusiveEndDate="2026-01-01", endExclusive="2026-01-02", totalDays=1)
    req = NS(requestedPeriod=period, foodCandidates=[])
    meals = [NS(mealSlot=slot, items=[NS(quantity=100, aiKcalPer100g=200, catalogKey=None,
                                         basis="GRAM", sequenceNumber=1)])
             for slot in ("BREAKFAST", "LUNCH", "DINNER")]
    days = [NS(date=period.startDate, meals=meals)]
    assert worker.check(req, days, "MEALS") == "LOW_ESTIMATED_ENERGY"
    meals[0].items[0].aiKcalPer100g = None
    assert worker.check(req, days, "MEALS") is None
    meals[0].items[0].aiKcalPer100g = 200
    meals[0].items[0].quantity = 300
    assert worker.check(req, days, "MEALS") is None


def test_v15_estimated_rotation_materializes_all_components():
    from app.services.compact_plans import expand_rotation, full_meal_format, unpack_full_meals

    fmt = full_meal_format()
    recipes = {}
    for key in fmt["schema"]["properties"]["recipes"]["properties"]:
        recipes[key] = {"title": key}
        for role, g, kcal in (("staple", 160, 130), ("protein", 100, 165),
                              ("vegetableOrFruit", 150, 40), ("fatSource", 10, 884)):
            recipes[key][role] = f"{g}|{kcal}|{role}"
    result = unpack_full_meals({"summary": "Test", "recipes": recipes}, fmt)
    dates = [f"2026-01-0{n}" for n in range(1, 8)]
    days = expand_rotation(result, dates, [], {}, estimate=True, pair_varied=True)["days"]
    assert len(days) == 7
    assert all(len(d["meals"]) == 3 for d in days)
    assert all(len(m["items"]) == 4 for d in days for m in d["meals"])
    assert days[0]["meals"][0]["items"][0]["aiKcalPer100g"] == 130


def test_v15_compact_wire_and_citation_recovery(provider):
    sent, replies = provider
    replies.append(response(mealsAfterWorkout=False, evidence="Bua an toi chuyen van dong!",
                            durationDays="14", startDate="2026-12-27",
                            facts=[{"key": "preferredDaysPerWeek", "value": 3, "quote": "3 buổi"}]))
    result, _h = turn()
    assert result.scope == "BOTH" and result.durationDays == 14
    assert result.startDate == request().today and result.slots["preferredDaysPerWeek"] == 3
    assert len(sent) == 1


def test_v15_invalid_date_repair_category(provider):
    sent, replies = provider
    replies.extend([response(mealsAfterWorkout=False, startDate="2026-02-30"),
                    response(mealsAfterWorkout=False)])
    result, _h = turn(memory={"maxCalls": 2})
    assert result.scope == "BOTH" and len(sent) == 2
    assert "INVALID_DATE" in sent[1]["messages"][0]["content"]


def test_v15_timed_moves_cannot_lose_a_dose():
    from types import SimpleNamespace as NS

    from app.services.training_v4 import decode_timed, timed_format
    candidates = [NS(candidateKey=str(i)) for i in range(5)]
    day = "2027-01-01"
    fmt = timed_format([day], candidates)
    entries = [f"{i}:3x10r/75" for i in range(1, 6)]
    raw = {"start": "07:00", "summary": "Test", "calendar": {day: entries}}
    plan, _, _ = decode_timed(raw, fmt, candidates)
    assert len(plan["calendar"][day]) == 5
    with pytest.raises(ValueError, match="volume"):
        decode_timed({**raw, "calendar": {day: entries[:-1]}}, fmt, candidates)
    entries[-1] = entries[0]
    with pytest.raises(ValueError, match="repeated"):
        decode_timed(raw, fmt, candidates)


def test_v15_cited_enum_repair(provider):
    sent, replies = provider
    replies.append(response(mealsAfterWorkout=False, tasks=["WORKOUT"], durationDays=7,
                            evidence="lich tap", facts=[{"key": "equipment", "value": "NONE",
                                                         "quote": "khong dung dung cu"}]))
    result, _ = turn(message="Tao lich tap 7 ngay, khong dung dung cu")
    assert result.scope == "WORKOUT" and result.slots["bodyweightOnly"]
    assert len(sent) == 1
