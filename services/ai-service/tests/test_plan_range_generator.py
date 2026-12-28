import json
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app
from app.schemas.plan_range_generate import (
    ImageExerciseConstraint,
    PlanRangeBudgetInput,
    PlanRangeCandidateItem,
    PlanRangeGenerateRequest,
    RequestedPeriodInput,
)
from app.services.plan_range_generator import OpenAiPlanRangeGenerator, SimulatedPlanRangeGenerator


def test_invalid_daily_workout_retries_only_with_remaining_budget():
    req = PlanRangeGenerateRequest(
        requestedPeriod=RequestedPeriodInput(startDate="2026-12-28", endExclusive="2027-01-04",
                                             inclusiveEndDate="2027-01-03", totalDays=7),
        modelContext={"preferences": {"preferredDaysPerWeek": 7, "preferredSessionMinutes": 60}},
        candidates=_sample_candidates(),
        budget=PlanRangeBudgetInput(maxCompletionTokensBudget=1200, remainingRetries=1, remainingDeadlineMs=20000))
    dates = ["2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01","2027-01-02","2027-01-03"]

    def response(row):
        output = {"summary": "test", "start": "17:00", "calendar": {d: [row] for d in dates}}
        return httpx.Response(200, json={"usage": {"prompt_tokens": 150, "completion_tokens": 300},
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(output)}}]})

    with patch("app.services.plan_range_generator.httpx.Client") as client:
        post = client.return_value.__enter__.return_value.post
        post.side_effect = [response([1, 3, 12, 30, 60]), response([1, 3, 12, 0, 60])]
        settings = Settings(openai_api_key="sk-test", plan_range_max_retries=1)
        result = OpenAiPlanRangeGenerator(settings).generate(req)
        assert result.status == "GENERATED" and len(result.days) == 7
        assert result.usage.retryCount == 1 and result.usage.outputTokens == 600
        assert post.call_args_list[1].kwargs["json"]["max_completion_tokens"] == 900


def _sample_candidates() -> list[PlanRangeCandidateItem]:
    return [
        PlanRangeCandidateItem(
            candidateKey="cand-1",
            exerciseName="Goblet Squat",
            variationName="Dumbbell Goblet Squat",
            difficulty="BEGINNER",
            requiredEquipment=["DUMBBELL"],
            muscleGroups=["QUADS"],
            movementPattern="SQUAT",
        ),
        PlanRangeCandidateItem(
            candidateKey="cand-2",
            exerciseName="Push Up",
            variationName="Standard Push Up",
            difficulty="BEGINNER",
            requiredEquipment=["BODYWEIGHT"],
            muscleGroups=["CHEST"],
            movementPattern="PUSH",
        ),
    ]


def test_simulated_generator_covers_exact_ranges_feb_leap_31_and_year_rollover():
    gen = SimulatedPlanRangeGenerator()
    for start, end_excl, incl_end, total in [
        ("2026-12-09", "2026-12-16", "2026-12-15", 7),
        ("2026-12-10", "2026-12-20", "2026-12-19", 10),
        ("2026-12-10", "2026-12-25", "2026-12-24", 15),
        ("2026-12-28", "2027-01-28", "2027-01-27", 31),
        ("2028-02-01", "2028-03-01", "2028-02-29", 29),
    ]:
        req = PlanRangeGenerateRequest(
            requestedPeriod=RequestedPeriodInput(
                startDate=start, endExclusive=end_excl, inclusiveEndDate=incl_end, totalDays=total
            ),
            modelContext={"preferences": {"preferredDaysPerWeek": 4, "preferredSessionMinutes": 45}},
            candidates=_sample_candidates(),
            imageConstraints=[
                ImageExerciseConstraint(displayName="Goblet Squat", source="CATALOG", candidateKey="cand-1")
            ],
        )
        res = gen.generate(req)
        assert res.status == "GENERATED"
        assert res.providerSource == "SIMULATED"
        assert len(res.days) == total
        assert res.days[0].date == start
        assert res.days[-1].date == incl_end
        assert res.usage.providerAttempts == 0
        assert any(not d.isRestDay and len(d.exercises) > 0 for d in res.days)
        assert any(d.isRestDay and len(d.exercises) == 0 for d in res.days)
        for day in res.days:
            if day.isRestDay:
                assert day.exercises == []
            else:
                times = [ex.time for ex in day.exercises]
                assert all(t is not None and len(t) == 5 and t[2] == ":" for t in times)
                assert len(times) == len(set(times))


def test_simulated_returns_insufficient_data_without_candidates():
    gen = SimulatedPlanRangeGenerator()
    req = PlanRangeGenerateRequest(
        requestedPeriod=RequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={},
        candidates=[],
        imageConstraints=[],
    )
    res = gen.generate(req)
    assert res.status == "INSUFFICIENT_DATA"
    assert res.days == []


def test_openai_generator_retries_429_counts_attempts_and_never_falls_back_on_error():
    s = Settings(openai_api_key="sk-test", plan_range_max_retries=1, plan_range_max_completion_tokens=2500)
    gen = OpenAiPlanRangeGenerator(s)
    req = PlanRangeGenerateRequest(
        requestedPeriod=RequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"preferences": {"preferredDaysPerWeek": 3}},
        candidates=_sample_candidates(),
        budget=PlanRangeBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=2500, remainingRetries=1, remainingDeadlineMs=10000),
    )

    resp_429 = MagicMock(status_code=429)
    valid_days = [
        {"date": f"2026-12-{9 + i:02d}", "isRestDay": i >= 3, "exercises": ([] if i >= 3 else [{"sequenceNumber": 1, "candidateKey": "cand-1", "sets": 3, "kind": "REPS", "count": 10, "restSeconds": 60}])}
        for i in range(7)
    ]
    resp_200 = MagicMock(status_code=200)
    resp_200.json.return_value = {
        "usage": {"prompt_tokens": 300, "completion_tokens": 500},
        "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"summary": "OK", "days": valid_days})}}],
    }

    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = [resp_429, resp_200]
        res = gen.generate(req)

    assert res.status == "GENERATED"
    assert res.providerSource == "OPENAI"
    assert res.usage.providerAttempts == 2
    assert res.usage.retryCount == 1
    assert res.usage.modelCalls == 1
    assert res.usage.tokensComplete is False  # attempt 1 (429) had no token usage
    assert res.usage.totalTokens is None

    # Truncated output -> PROVIDER_ERROR (no fake fallback)
    resp_trunc = MagicMock(status_code=200)
    resp_trunc.json.return_value = {
        "usage": {"prompt_tokens": 300, "completion_tokens": 2500},
        "choices": [{"finish_reason": "length", "message": {"content": "{}"}}],
    }
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = [resp_trunc]
        err_res = gen.generate(req)

    assert err_res.status == "PROVIDER_ERROR"
    assert err_res.errorCode == "WF_PROVIDER_OUTPUT_TRUNCATED"
    assert err_res.days == []

    # Timeout -> PROVIDER_ERROR
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = httpx.ReadTimeout("timeout")
        to_res = gen.generate(req)

    assert to_res.status == "PROVIDER_ERROR"
    assert to_res.errorCode == "WF_PROVIDER_TIMEOUT"
    assert to_res.usage.providerAttempts == 2


def test_internal_plan_range_endpoint_requires_key_and_returns_generated(monkeypatch):
    # Unit/API tests must never inherit a paid provider from local developer config.
    from app.core.config import settings
    monkeypatch.setattr(settings, "plan_range_provider", "simulated")
    client = TestClient(app)
    payload = {
        "requestedPeriod": {"startDate": "2026-12-09", "endExclusive": "2026-12-16", "inclusiveEndDate": "2026-12-15", "totalDays": 7},
        "modelContext": {"preferences": {"preferredDaysPerWeek": 3}},
        "candidates": [c.model_dump() for c in _sample_candidates()],
    }
    unauth = client.post("/internal/v1/workflows/plan-range/generate", json=payload)
    assert unauth.status_code == 401

    ok = client.post(
        "/internal/v1/workflows/plan-range/generate",
        headers={"X-Internal-Service-Key": "dev-ai-internal-key-change-me"},
        json=payload,
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "GENERATED"
    assert len(ok.json()["days"]) == 7


def _valid_openai_payload_json() -> str:
    valid_days = [
        {
            "date": f"2026-12-{9 + i:02d}",
            "isRestDay": i >= 3,
            "focus": "Rest" if i >= 3 else "Strength",
            "estimatedDurationMinutes": None if i >= 3 else 45,
            "notes": None,
            "exercises": (
                []
                if i >= 3
                else [
                    {
                        "sequenceNumber": 1,
                        "candidateKey": "cand-1",
                        "customDisplayName": None,
                        "sets": 3,
                        "kind": "REPS",
                        "count": 10,
                        "restSeconds": 60,
                        "load": "RPE 7",
                        "notes": None,
                    }
                ]
            ),
        }
        for i in range(7)
    ]
    return json.dumps(
        {
            "summary": "7-day plan",
            "days": valid_days,
            "reasoning": ["Matched equipment"],
            "usedData": ["period"],
            "missingData": [],
            "assumptions": ["RPE based"],
            "limitations": [],
        }
    )


def _assert_strict_json_schema(schema_node: dict) -> None:
    if schema_node.get("type") == "object":
        assert schema_node.get("additionalProperties") is False
        props = schema_node.get("properties", {})
        assert set(schema_node.get("required", [])) == set(props.keys())
        for child in props.values():
            _assert_strict_json_schema(child)
    elif schema_node.get("type") == "array" and isinstance(schema_node.get("items"), dict):
        _assert_strict_json_schema(schema_node["items"])


def test_openai_token_cap_uses_min_and_rejects_insufficient_budget():
    # 1) Request token budget < config -> max_completion_tokens == request budget
    s1 = Settings(openai_api_key="sk-test", plan_range_max_retries=0, plan_range_max_completion_tokens=2500)
    req1 = PlanRangeGenerateRequest(
        requestedPeriod=RequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"preferences": {"preferredDaysPerWeek": 3}},
        candidates=_sample_candidates(),
        budget=PlanRangeBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=600, remainingRetries=0, remainingDeadlineMs=10000),
    )
    resp_ok = MagicMock(status_code=200)
    resp_ok.json.return_value = {
        "usage": {"prompt_tokens": 120, "completion_tokens": 280},
        "choices": [{"finish_reason": "stop", "message": {"content": _valid_openai_payload_json()}}],
    }
    captured_bodies: list[dict] = []
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        def _capture_post(url, headers=None, json=None):
            captured_bodies.append(json)
            return resp_ok
        client_inst.post.side_effect = _capture_post
        res1 = OpenAiPlanRangeGenerator(s1).generate(req1)

    assert res1.status == "GENERATED"
    assert len(captured_bodies) == 1
    assert captured_bodies[0]["max_completion_tokens"] == 600
    assert captured_bodies[0]["response_format"]["type"] == "json_schema"
    js_wrapper = captured_bodies[0]["response_format"]["json_schema"]
    assert js_wrapper["strict"] is True
    _assert_strict_json_schema(js_wrapper["schema"])
    exercise_schema = js_wrapper["schema"]["properties"]["days"]["items"]["properties"]["exercises"]["items"]
    assert "time" in exercise_schema["required"]
    assert exercise_schema["properties"]["time"]["type"] == "string"

    # 2) Config cap < request -> max_completion_tokens == config cap
    s2 = Settings(openai_api_key="sk-test", plan_range_max_retries=0, plan_range_max_completion_tokens=800)
    req2 = req1.model_copy(update={"budget": PlanRangeBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=2500, remainingRetries=0, remainingDeadlineMs=10000)})
    captured_bodies.clear()
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = lambda url, headers=None, json=None: (captured_bodies.append(json) or resp_ok)
        res2 = OpenAiPlanRangeGenerator(s2).generate(req2)
    assert res2.status == "GENERATED"
    assert captured_bodies[0]["max_completion_tokens"] == 800

    # 3) Insufficient budget (< 200) -> WF_INSUFFICIENT_TOKEN_BUDGET with 0 HTTP attempts
    req3 = req1.model_copy(update={"budget": PlanRangeBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=100, remainingRetries=1, remainingDeadlineMs=10000)})
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        res3 = OpenAiPlanRangeGenerator(s1).generate(req3)
        mock_client_cls.assert_not_called()
    assert res3.status == "PROVIDER_ERROR"
    assert res3.errorCode == "WF_INSUFFICIENT_TOKEN_BUDGET"
    assert res3.usage.providerAttempts == 0
    assert res3.usage.modelCalls == 0


def test_openai_refusal_empty_partial_usage_and_extra_authority_keys_fail_closed():
    s = Settings(openai_api_key="sk-test", plan_range_max_retries=1, plan_range_max_completion_tokens=2500)
    gen = OpenAiPlanRangeGenerator(s)
    req = PlanRangeGenerateRequest(
        requestedPeriod=RequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={},
        candidates=_sample_candidates(),
        budget=PlanRangeBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=2500, remainingRetries=1, remainingDeadlineMs=10000),
    )

    for finish, expected in (("length", "WF_PROVIDER_OUTPUT_TRUNCATED"), ("stop", "WF_PROVIDER_INVALID_OUTPUT")):
        malformed = MagicMock(status_code=200)
        malformed.json.return_value = {
            "usage": {"prompt_tokens": 100, "completion_tokens": 20},
            "choices": [{"finish_reason": finish, "message": {"content": "{"}}],
        }
        with patch("app.services.plan_range_generator.httpx.Client") as client:
            client.return_value.__enter__.return_value.post.return_value = malformed
            failure = gen.generate(req)
        assert failure.status == "PROVIDER_ERROR"
        assert failure.errorCode == expected
        assert failure.days == []

    # Refusal -> PROVIDER_ERROR (WF_PROVIDER_REFUSAL), 0 fallback
    resp_refusal = MagicMock(status_code=200)
    resp_refusal.json.return_value = {
        "usage": {"prompt_tokens": 100, "completion_tokens": 20},
        "choices": [{"finish_reason": "stop", "message": {"refusal": "Cannot comply", "content": None}}],
    }
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.post.side_effect = [resp_refusal]
        res_ref = gen.generate(req)
    assert res_ref.status == "PROVIDER_ERROR"
    assert res_ref.errorCode == "WF_PROVIDER_REFUSAL"
    assert res_ref.days == []

    # Empty content -> PROVIDER_ERROR
    resp_empty = MagicMock(status_code=200)
    resp_empty.json.return_value = {
        "usage": {"prompt_tokens": 100, "completion_tokens": 0},
        "choices": [{"finish_reason": "stop", "message": {"content": "   "}}],
    }
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.post.side_effect = [resp_empty, resp_empty]
        res_empty = gen.generate(req)
    assert res_empty.status == "PROVIDER_ERROR"
    assert res_empty.errorCode == "WF_PROVIDER_EMPTY_RESPONSE"
    assert res_empty.usage.providerAttempts == 2

    # Extra authority key in model JSON -> WF_PROVIDER_INVALID_OUTPUT
    bad_obj = json.loads(_valid_openai_payload_json())
    bad_obj["accepted"] = True
    resp_extra = MagicMock(status_code=200)
    resp_extra.json.return_value = {
        "usage": {"prompt_tokens": 100, "completion_tokens": 200},
        "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(bad_obj)}}],
    }
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.post.side_effect = [resp_extra]
        res_extra = gen.generate(req)
    assert res_extra.status == "PROVIDER_ERROR"
    assert res_extra.errorCode == "WF_PROVIDER_INVALID_OUTPUT"

    # Partial usage (missing completion_tokens) -> tokensComplete=False, totalTokens=None
    resp_partial_usage = MagicMock(status_code=200)
    resp_partial_usage.json.return_value = {
        "usage": {"prompt_tokens": 250},
        "choices": [{"finish_reason": "stop", "message": {"content": _valid_openai_payload_json()}}],
    }
    with patch("app.services.plan_range_generator.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.post.side_effect = [resp_partial_usage]
        res_pu = gen.generate(req)
    assert res_pu.status == "GENERATED"
    assert res_pu.usage.tokensComplete is False
    assert res_pu.usage.inputTokens is None
    assert res_pu.usage.outputTokens is None
    assert res_pu.usage.totalTokens is None


def test_recurring_exclusions_keep_confirmed_frequency_or_request_another_schedule():
    from datetime import date

    for blocked in (["TUESDAY", "THURSDAY"], ["SATURDAY", "SUNDAY"], ["MONDAY"]):
        req = PlanRangeGenerateRequest(
            requestedPeriod=RequestedPeriodInput(
                startDate="2027-01-01", endExclusive="2027-01-08", inclusiveEndDate="2027-01-07", totalDays=7
            ),
            modelContext={"preferences": {"preferredDaysPerWeek": 3}, "unavailableWeekdays": blocked},
            candidates=_sample_candidates(),
        )
        res = SimulatedPlanRangeGenerator().generate(req)
        dates = [date.fromisoformat(d.date) for d in res.days if d.exercises]
        assert len(dates) == 3
        assert all(d.strftime("%A").upper() not in blocked for d in dates)
        req.modelContext["preferences"]["preferredDaysPerWeek"] = 7
        assert SimulatedPlanRangeGenerator().generate(req).status == "INSUFFICIENT_DATA"
