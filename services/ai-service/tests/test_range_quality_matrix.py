"""Offline endpoint-adapter evaluations. No model credentials, network, or sample scoring by an LLM."""

import json
from datetime import date, timedelta
from unittest.mock import patch

import httpx
import pytest

from app.core.config import Settings
from app.schemas.plan_range_generate import PlanRangeGenerateRequest
from app.services.compact_plans import check_menu, use_rotation
from app.services.plan_range_generator import OpenAiPlanRangeGenerator

START = date(2026, 12, 21)  # Monday
PATTERNS = ("PUSH", "PULL", "SQUAT", "HINGE", "LUNGE", "CORE_STABILITY", "ISOLATION", "MOBILITY")


@pytest.fixture
def generator(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V2_ENABLED", "true")
    return OpenAiPlanRangeGenerator(Settings(openai_api_key="offline", plan_range_max_retries=1))


def request(days=10, frequency=7, minutes=75):
    return PlanRangeGenerateRequest(
        requestedPeriod={
            "startDate": START.isoformat(),
            "endExclusive": (START + timedelta(days=days)).isoformat(),
            "inclusiveEndDate": (START + timedelta(days=days - 1)).isoformat(),
            "totalDays": days,
        },
        modelContext={
            "temporaryGoal": "MUSCLE_GAIN",
            "preferredTime": "16:30",
            "preferences": {
                "preferredDaysPerWeek": frequency,
                "preferredSessionMinutes": minutes,
                "trainingExperienceLevel": "INTERMEDIATE",
                "limitationsStatus": "NONE_REPORTED",
            },
        },
        candidates=[
            {
                "candidateKey": f"c{i}",
                "exerciseName": f"Exercise {i}",
                "movementPattern": pattern,
                "requiredEquipment": ["BODYWEIGHT"],
            }
            for i, pattern in enumerate(PATTERNS)
        ],
        budget={
            "remainingRetries": 1,
            "maxCompletionTokensBudget": 1200,
            "remainingDeadlineMs": 20000,
        },
    )


def response(content, tokens=300):
    return httpx.Response(
        200,
        json={
            "usage": {"prompt_tokens": 80, "completion_tokens": tokens},
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(content)}}],
        },
    )


def provider(body, *, damage=None):
    schema = body["response_format"]["json_schema"]["schema"]["properties"]
    payload = json.loads(body["messages"][1]["content"])
    minutes = payload["modelContext"]["preferences"]["preferredSessionMinutes"]
    count, dose = {30: (4, "3x12r/90"), 45: (5, "4x10r/90"), 75: (6, "4x12r/90")}[minutes]
    assert {c["index"] for c in payload["candidates"]} == set(range(1, 9))
    assert "budget" not in payload
    calendar = {}
    for i, day in enumerate(schema["calendar"]["required"]):
        keys = {(j + i) % 7 for j in range(count)}
        calendar[day] = {str(k + 1): dose if k in keys else "-" for k in range(8)}
    if damage:
        day = list(calendar)[1]
        calendar[day] = {str(k + 1): damage if k < 3 else "-" for k in range(8)}
    return response({"calendar": calendar, "start": "16:30", "summary": "Xen kẽ trọng tâm"})


@pytest.mark.parametrize("days", [7, 10, 14, 19])
@pytest.mark.parametrize("frequency", [1, 3, 7])
@pytest.mark.parametrize("minutes", [30, 45, 75])
def test_real_duration_and_partial_week_coverage(generator, days, frequency, minutes):
    req = request(days, frequency, minutes)
    with patch("app.services.plan_range_generator.httpx.Client") as client:
        post = client.return_value.__enter__.return_value.post
        post.side_effect = lambda *args, **kwargs: provider(kwargs["json"])
        result = generator.generate(req)
    assert result.status == "GENERATED"
    assert post.call_count == 1
    assert [d.date for d in result.days] == [
        (START + timedelta(days=i)).isoformat() for i in range(days)
    ]
    for i in range(0, days, 7):
        week = result.days[i : i + 7]
        expected = result.days[: len(week)]
        assert [d.isRestDay for d in week] == [d.isRestDay for d in expected]
        if len(week) == 7:
            assert sum(not d.isRestDay for d in week) == frequency
    for day in result.days:
        if day.isRestDay:
            assert day.exercises == [] and day.estimatedDurationMinutes is None
            continue
        assert day.exercises[0].time == "16:30"
        assert len({e.candidateKey for e in day.exercises}) == len(day.exercises)
        assert [e.time for e in day.exercises] == sorted({e.time for e in day.exercises})
        seconds = sum(e.sets * e.count * 3 + (e.sets - 1) * e.restSeconds for e in day.exercises)
        seconds += (len(day.exercises) - 1) * 60
        assert day.estimatedDurationMinutes == (seconds + 59) // 60
        assert minutes * 0.6 <= day.estimatedDurationMinutes <= minutes


@pytest.mark.parametrize("fault", ["1x5r/0", "9x150s/600", "3x201r/30", "3x10r/601"])
def test_only_damaged_weekday_repaired_and_propagated(generator, fault):
    req = request()
    with patch("app.services.plan_range_generator.httpx.Client") as client:
        post = client.return_value.__enter__.return_value.post
        calls = []

        def reply(*args, **kwargs):
            calls.append(kwargs["json"])
            return provider(calls[-1], damage=fault if len(calls) == 1 else None)

        post.side_effect = reply
        result = generator.generate(req)
    assert result.status == "GENERATED"
    assert len(calls) == 2 and calls[1]["max_completion_tokens"] == 900
    assert result.usage.outputTokens == 600 and result.usage.retryCount == 1
    assert calls[1]["response_format"]["json_schema"]["schema"]["properties"]["calendar"][
        "required"
    ] == ["2026-12-22"]
    assert all(result.days[i].estimatedDurationMinutes >= 45 for i in (1, 8))


@pytest.mark.parametrize(
    ("restriction", "ingredient"),
    [
        ("tôm", "Tôm sú"),
        ("bò", "Thịt bò"),
        ("đậu phộng", "Bơ đậu phộng"),
        ("cá", "Cá hồi"),
        ("milk", "oat milk"),
        ("shrimp", "dried shrimp"),
    ],
)
def test_revised_restriction_blocks_previously_valid_dish(restriction, ingredient):
    plan = {"days": [{"meals": [{"title": "Món", "items": [{"foodNameQuery": ingredient}]}]}]}
    assert check_menu(plan, {}) == plan
    revised = {"dietaryProfile": {"foodRestrictions": [restriction]}}
    with pytest.raises(ValueError, match="Excluded ingredient"):
        check_menu(plan, revised)


@pytest.mark.parametrize(
    "change", ["bữa sáng", "ngày 8", "ngày tập", "thứ hai", "không lặp", "dinner"]
)
def test_slot_specific_revision_disables_recipe_repair(change):
    days = list(range(19))
    assert use_rotation(days, {})
    assert not use_rotation(days, {"dietaryProfile": {"dietaryPreferences": [change]}})


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("maxModelCalls", 0, "WF_BUDGET_EXCEEDED"),
        ("maxCompletionTokensBudget", 199, "WF_INSUFFICIENT_TOKEN_BUDGET"),
        ("remainingDeadlineMs", 0, "WF_PROVIDER_TIMEOUT"),
    ],
)
def test_no_dispatch_without_budget(generator, field, value, code):
    req = request()
    setattr(req.budget, field, value)
    with patch("app.services.plan_range_generator.httpx.Client") as client:
        result = generator.generate(req)
        client.assert_not_called()
    assert result.status == "PROVIDER_ERROR" and result.errorCode == code
    assert result.days == [] and result.usage.providerAttempts == 0
