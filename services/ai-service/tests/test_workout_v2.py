import pytest

from app.schemas.plan_range_generate import PlanRangeCandidateItem
from app.services.compact_plans import decode_sessions, expand_workout, workout_format

DAY = "2026-12-21"
POOL = [
    PlanRangeCandidateItem(candidateKey=str(i), exerciseName=name, movementPattern=pattern)
    for i, (name, pattern) in enumerate(
        [("Press", "PUSH"), ("Row", "PULL"), ("Squat", "SQUAT"), ("Ankle circles", "MOBILITY")], 1
    )
]


def plan(rows, *, minutes=75, enabled=True):
    raw = decode_sessions(
        {"summary": "Plan", "start": "17:00", "calendar": {DAY: rows}}, [DAY], POOL
    )
    return expand_workout(
        raw,
        workout_format([DAY], POOL),
        minutes,
        [DAY],
        v2_candidates=POOL if enabled else None,
        muscle_gain=True,
    )["days"][0]


def test_estimates_work_rest_transitions_without_filling_the_time_limit():
    rows = [[1, 4, 10, 0, 90], [2, 3, 10, 0, 60], [3, 3, 12, 0, 60]]
    day = plan(rows)
    assert day["estimatedDurationMinutes"] == 16
    assert [e["time"] for e in day["exercises"]] == ["17:00", "17:07", "17:12"]
    assert plan(rows, enabled=False)["estimatedDurationMinutes"] == 75
    with pytest.raises(ValueError, match="exceed"):
        plan(rows, minutes=15)


def test_only_mobility_is_unsuitable_for_muscle_gain():
    with pytest.raises(ValueError, match="resistance"):
        plan([[4, 3, 0, 60, 30]])


def test_invalid_volume_cannot_fake_duration():
    with pytest.raises(ValueError, match="volume"):
        plan([[1, 3, 201, 0, 30], [2, 2, 8, 0, 60]])


def test_second_week_uses_only_corresponding_workout_days():
    from datetime import date, timedelta

    from app.services.compact_plans import training_dates, weekly_sessions

    dates = [(date.fromisoformat(DAY) + timedelta(days=i)).isoformat() for i in range(19)]
    for count in (1, 3, 7):
        sessions = training_dates(dates, {"preferences": {"preferredDaysPerWeek": count}})
        origins = weekly_sessions(dates, sessions)
        assert list(origins) == sessions
        assert len(set(origins.values())) == count
        for actual, source in origins.items():
            assert source in sessions
            assert date.fromisoformat(source).weekday() == date.fromisoformat(actual).weekday()
    assert weekly_sessions(dates, [dates[-1]]) == {dates[-1]: dates[-1]}


def test_short_recovery_day_still_needs_valid_duration():
    with pytest.raises(ValueError, match="ten minutes"):
        plan([[i, 1, 5, 0, 0] for i in range(1, 5)])


def test_training_format_has_one_field_per_candidate_and_exactly_one_unit():
    from app.services.compact_plans import decode_training, session_format

    fmt = session_format([DAY], POOL)
    session = fmt["schema"]["properties"]["calendar"]["properties"][DAY]
    assert session["additionalProperties"] is False
    assert session["required"] == ["1", "2", "3", "4"]
    rows = {"1": "4x10r/90", "2": "-", "3": "3x12r/60", "4": "2x30s/45"}
    raw = {"calendar": {DAY: rows}, "summary": "test", "start": "17:00"}
    decoded = decode_training(raw, fmt, POOL)["calendar"][DAY]
    assert [x["key"] for x in decoded] == ["1", "3", "4"]
    assert decoded[0] == {"key": "1", "sets": 4, "count": 10, "kind": "REPS", "rest": 90}
    assert decoded[-1] == {"key": "4", "sets": 2, "count": 30, "kind": "DURATION", "rest": 45}
    for bad in ("3x10r30s/60", "3x0s/90", "3x10/60", "1:3x10r/60"):
        rows["1"] = bad
        with pytest.raises(ValueError):
            decode_training(raw, fmt, POOL)
    rows["5"] = "4x10r/90"
    with pytest.raises(ValueError, match="extra"):
        decode_training(raw, fmt, POOL)


def test_no_training_day_can_consist_only_of_skips():
    from app.services.compact_plans import decode_training, session_format

    fmt = session_format([DAY], POOL)
    raw = {
        "calendar": {DAY: {str(i): "-" for i in range(1, 5)}},
        "summary": "test",
        "start": "17:00",
    }
    with pytest.raises(ValueError, match="Missing training session"):
        decode_training(raw, fmt, POOL)


def test_time_budget_scales_without_overstating_actual_work():
    from app.services.compact_plans import workout_guidance

    assert "11-15 minutes" in workout_guidance(15, POOL)
    assert "33-45 minutes" in workout_guidance(45, POOL)
    assert "56-75 minutes" in workout_guidance(75, POOL)


def test_budgeted_repair_only_requests_failed_days_and_preserves_valid_work(monkeypatch):
    import json
    from unittest.mock import patch

    import httpx

    from app.core.config import Settings
    from app.schemas.plan_range_generate import PlanRangeGenerateRequest
    from app.services.plan_range_generator import OpenAiPlanRangeGenerator

    monkeypatch.setenv("AI_AGENT_V2_ENABLED", "true")
    request = PlanRangeGenerateRequest(
        requestedPeriod={
            "startDate": DAY,
            "endExclusive": "2026-12-24",
            "inclusiveEndDate": "2026-12-23",
            "totalDays": 3,
        },
        modelContext={"preferences": {"preferredDaysPerWeek": 7, "preferredSessionMinutes": 45}},
        candidates=POOL,
        budget={
            "maxCompletionTokensBudget": 1200,
            "remainingRetries": 1,
            "remainingDeadlineMs": 20000,
        },
    )
    valid = {"1": "3x10r/60", "2": "3x10r/60", "3": "3x10r/60", "4": "-"}
    short = {"1": "2x8r/30", "2": "-", "3": "-", "4": "-"}
    damaged = "2026-12-22"

    def response(calendar, summary):
        raw = {"summary": summary, "start": "17:00", "calendar": calendar}
        return httpx.Response(
            200,
            json={
                "usage": {"prompt_tokens": 150, "completion_tokens": 300},
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(raw)}}],
            },
        )

    with patch("app.services.plan_range_generator.httpx.Client") as client:
        post = client.return_value.__enter__.return_value.post
        post.side_effect = [
            response({DAY: valid, damaged: short, "2026-12-23": valid}, "original"),
            response({damaged: {**valid, "1": "4x10r/60"}}, "partial"),
        ]
        result = OpenAiPlanRangeGenerator(
            Settings(openai_api_key="sk-test", plan_range_max_retries=1)
        ).generate(request)
        assert result.status == "GENERATED"
        assert result.summary == "original"
        assert result.usage.retryCount == 1 and result.usage.outputTokens == 600
        assert [d.exercises[0].sets for d in result.days] == [3, 4, 3]
        retry = post.call_args_list[1].kwargs["json"]
        schema = retry["response_format"]["json_schema"]["schema"]["properties"]
        assert schema["calendar"]["required"] == [damaged]
        assert schema["start"]["enum"] == ["17:00"]
        assert retry["max_completion_tokens"] == 900
