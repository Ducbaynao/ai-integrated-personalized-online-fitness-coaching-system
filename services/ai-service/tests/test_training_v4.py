"""Provider boundary and quality checks with synthetic answers only."""

import json
from datetime import date, timedelta
from unittest.mock import patch

import httpx
import pytest

from app.core.config import Settings
from app.schemas.plan_range_generate import PlanRangeGenerateRequest
from app.services.plan_range_generator import OpenAiPlanRangeGenerator

START = date(2026, 12, 21)
PATTERNS = (
    "PUSH",
    "SQUAT",
    "LUNGE",
    "HINGE",
    "ISOLATION",
    "CORE_STABILITY",
    "CORE_STABILITY",
    "CORE_STABILITY",
    "MOBILITY",
    "LOCOMOTION",
    "SQUAT",
)


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V4_ENABLED", "true")
    monkeypatch.delenv("AI_AGENT_V2_ENABLED", raising=False)


def request(days=19, frequency=3, minutes=45):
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
                "limitationsStatus": "NONE_REPORTED",
                "trainingExperienceLevel": "INTERMEDIATE",
            },
        },
        candidates=[
            {
                "candidateKey": str(i),
                "exerciseName": f"Movement {i}",
                "movementPattern": pattern,
                "requiredEquipment": ["BODYWEIGHT"],
            }
            for i, pattern in enumerate(PATTERNS, 1)
        ],
        budget={
            "maxCompletionTokensBudget": 1250,
            "remainingRetries": 1,
            "remainingDeadlineMs": 25000,
        },
    )


def response(plan, tokens=250):
    return httpx.Response(
        200,
        json={
            "usage": {"prompt_tokens": 120, "completion_tokens": tokens},
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(plan)}}],
        },
    )


def template(body):
    fmt = body["response_format"]["json_schema"]
    assert fmt["name"] == "weekly_prescriptions"
    dates = fmt["schema"]["properties"]["calendar"]["required"]
    doses = {str(i): "4x12r/90" if i <= 5 else "3x40s/60" for i in range(1, len(PATTERNS) + 1)}
    doses["9"] = "-"
    return {
        "summary": "Lịch đề xuất",
        "start": "16:30",
        "doses": doses,
        "calendar": {d: [1, 2, 6] if i % 2 == 0 else [3, 4, 7] for i, d in enumerate(dates)},
        "recovery": [],
    }


def generate(req, replies):
    settings = Settings(
        openai_api_key="offline", plan_range_max_retries=1, plan_range_max_completion_tokens=1250
    )
    calls = []
    with patch("app.services.plan_range_generator.httpx.Client") as client:

        def post(*args, **kwargs):
            body = kwargs["json"]
            calls.append(body)
            return replies[len(calls) - 1](body)

        client.return_value.__enter__.return_value.post.side_effect = post
        result = OpenAiPlanRangeGenerator(settings).generate(req)
    return result, calls


@pytest.mark.parametrize(("days", "frequency", "minutes"), [(10, 7, 75), (19, 3, 45), (31, 4, 60)])
def test_reuse_real_doses_for_variety_inside_budget(days, frequency, minutes):
    req = request(days, frequency, minutes)
    result, calls = generate(req, [lambda body: response(template(body))])
    assert result.status == "GENERATED" and len(calls) == 1
    original = template(calls[0])
    assert len(original["calendar"]) == frequency
    assert calls[0]["max_completion_tokens"] == 1250
    assert result.usage.tokensComplete and result.usage.outputTokens == 250
    active = [day for day in result.days if not day.isRestDay]
    assert len(result.days) == days and len(active) >= frequency
    assert len({frozenset(e.candidateKey for e in day.exercises) for day in active}) > 2
    for day in active:
        elapsed = 60 * (len(day.exercises) - 1)
        for e in day.exercises:
            unit = "r" if e.kind == "REPS" else "s"
            assert f"{e.sets}x{e.count}{unit}/{e.restSeconds}" == original["doses"][e.candidateKey]
            elapsed += e.sets * e.count * (3 if unit == "r" else 1) + (e.sets - 1) * e.restSeconds
        assert day.estimatedDurationMinutes == (elapsed + 59) // 60 <= minutes
        assert day.estimatedDurationMinutes >= 25


@pytest.mark.parametrize("rule", ["recovery", "limitations", "inactivity", "flags"])
def test_no_automatic_volume_increase_on_protected_days(rule):
    req = request()
    if rule == "flags":
        req.modelContext["safetyFlags"] = ["REVIEW"]
    if rule == "limitations":
        req.modelContext["preferences"]["limitations"] = ["example"]
    if rule == "inactivity":
        req.modelContext["continuityState"] = "PROLONGED_INACTIVITY"

    def reply(body):
        plan = template(body)
        if rule == "recovery":
            plan["recovery"] = [START.isoformat()]
        return response(plan)

    result, _ = generate(req, [reply])
    assert result.status == "GENERATED"
    for day in result.days[::7]:
        assert [e.candidateKey for e in day.exercises] == ["1", "2", "6"]


@pytest.mark.parametrize(
    "usage",
    [
        {},
        {"prompt_tokens": 100, "completion_tokens": False},
        {"completion_tokens": -1},
        {"prompt_tokens": 100},
    ],
)
def test_unknown_charge_cannot_fund_retry(usage):
    result, calls = generate(request(), [lambda _: httpx.Response(503, json={"usage": usage})])
    assert result.status == "PROVIDER_ERROR" and len(calls) == 1
    assert not result.usage.tokensComplete and result.usage.outputTokens is None


def test_measured_error_debits_budget_before_retry():
    result, calls = generate(
        request(),
        [
            lambda _: httpx.Response(
                503, json={"usage": {"prompt_tokens": 100, "completion_tokens": 400}}
            ),
            lambda body: response(template(body)),
        ],
    )
    assert result.status == "GENERATED" and calls[1]["max_completion_tokens"] == 850
    assert result.usage.retryCount == 1 and result.usage.outputTokens == 650


def test_invalid_index_uses_one_bounded_legacy_repair():
    def invalid(body):
        plan = template(body)
        plan["calendar"][START.isoformat()] = [9]
        return response(plan)

    def fallback(body):
        fmt = body["response_format"]["json_schema"]
        assert fmt["name"] == "training_sessions"
        dates = fmt["schema"]["properties"]["calendar"]["required"]
        rows = {str(i): "3x12r/90" if i <= 4 else "-" for i in range(1, len(PATTERNS) + 1)}
        return response(
            {"summary": "fallback", "start": "16:30", "calendar": {d: rows for d in dates}}
        )

    result, calls = generate(request(), [invalid, fallback])
    assert result.status == "GENERATED" and len(calls) == 2
    assert calls[1]["max_completion_tokens"] == 1000 and result.usage.outputTokens == 500


def test_rejected_plan_keeps_measured_usage_and_no_partial_days():
    req = request()
    req.budget.remainingRetries = 0
    result, calls = generate(req, [lambda _: response({"calendar": {}})])
    assert result.status == "PROVIDER_ERROR" and result.days == [] and len(calls) == 1
    assert result.usage.tokensComplete and result.usage.outputTokens == 250


def test_12_days_skipped_or_repeated_references_do_not_force_another_call():
    def reply(body):
        plan = template(body)
        plan["calendar"][START.isoformat()] = [1, 2, 6, 6, 9]
        return response(plan)

    result, calls = generate(request(12, 7, 75), [reply])
    assert result.status == "GENERATED" and len(calls) == 1
    assert len(result.days) == 12
    for day in result.days:
        ids = [row.candidateKey for row in day.exercises]
        assert len(ids) == len(set(ids)) and "9" not in ids
        assert day.estimatedDurationMinutes <= 75


def test_v5_repair_limits_count_and_preserves_other_days(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V5_ENABLED", "true")
    req = request(12, 7, 75)
    req.modelContext["safetyFlags"] = ["REVIEW"]
    first = START.isoformat()

    def invalid(body):
        plan = template(body)
        plan["calendar"][first] = [6]
        return response(plan)

    def repaired(body):
        fmt = body["response_format"]["json_schema"]
        days = fmt["schema"]["properties"]["calendar"]["properties"]
        assert list(days) == [first]
        assert days[first]["maxItems"] == 8
        plan = template(body)
        plan["doses"]["3"] = "3x10r/60"
        return response(plan)

    result, calls = generate(req, [invalid, repaired])
    assert len(calls) == 2 and result.status == "GENERATED"
    assert result.usage.outputTokens == 500
    assert result.days[1].exercises[0].candidateKey == "3"
    assert result.days[1].exercises[0].sets == 4
