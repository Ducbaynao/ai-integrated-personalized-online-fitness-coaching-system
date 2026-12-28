import json
import threading
import time
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app
from app.schemas.nutrition_meal_plan import (
    FoodCandidateInput,
    FoodCandidatePortionInput,
    NutritionMealPlanBudgetInput,
    NutritionMealPlanProposeRequest,
    NutritionRequestedPeriodInput,
)
from app.services.nutrition_meal_plan_proposer import (
    OpenAiMealPlanProposer,
    SimulatedMealPlanProposer,
)


def _sample_foods() -> list[FoodCandidateInput]:
    return [
        FoodCandidateInput(
            catalogKey="food-1",
            name="Chicken breast, raw",
            portions=[FoodCandidatePortionInput(label="100g", gramsPerServing=100.0)],
        ),
        FoodCandidateInput(
            catalogKey="food-2",
            name="Brown rice, cooked",
            portions=[FoodCandidatePortionInput(label="1 cup", gramsPerServing=195.0)],
        ),
        FoodCandidateInput(
            catalogKey="food-3",
            name="Broccoli, raw",
            portions=[],
        ),
    ]


def _valid_days_payload(num_days: int = 7) -> list[dict]:
    return [
        {
            "date": f"2026-12-{9 + i:02d}",
            "dayType": "DEFAULT",
            "notes": None,
            "meals": [
                {
                    "mealSlot": "LUNCH",
                    "title": "Bữa trưa",
                    "items": [
                        {
                            "sequenceNumber": 1,
                            "catalogKey": "food-1",
                            "foodNameQuery": "Chicken breast, raw",
                            "quantity": 150,
                            "basis": "GRAM",
                            "portionLabel": None,
                            "preparationState": "RAW",
                            "notes": None,
                        }
                    ],
                }
            ],
        }
        for i in range(num_days)
    ]


def test_combined_period_includes_meals_even_on_rest_days():
    for length in (7, 28):
        req = NutritionMealPlanProposeRequest(
            requestedPeriod=NutritionRequestedPeriodInput(
                startDate="2026-12-01", endExclusive=f"2026-12-{length+1:02d}",
                inclusiveEndDate=f"2026-12-{length:02d}", totalDays=length,
            ),
            modelContext={"coachingMode": "SELF_DIRECTED", "restDays": ["2026-12-03"]},
            foodCandidates=[],
        )
        result = SimulatedMealPlanProposer().propose(req)
        assert len(result.days) == length
        assert all(day.meals for day in result.days)
        assert result.usage.providerAttempts == 0


def test_simulated_meal_plan_covers_cross_month_31_days_and_requires_candidates():
    proposer = SimulatedMealPlanProposer()
    req = NutritionMealPlanProposeRequest(
        requestedPeriod=NutritionRequestedPeriodInput(
            startDate="2026-12-28", endExclusive="2027-01-28", inclusiveEndDate="2027-01-27", totalDays=31
        ),
        modelContext={"coachingMode": "SELF_DIRECTED"},
        foodCandidates=_sample_foods(),
    )
    res = proposer.propose(req)
    assert res.status == "PROPOSED"
    assert res.providerSource == "SIMULATED"
    assert len(res.days) == 31
    assert res.days[0].date == "2026-12-28"
    assert res.days[-1].date == "2027-01-27"
    assert res.usage.providerAttempts == 0
    assert res.usage.tokensComplete is False
    assert res.usage.totalTokens is None

    empty_res = proposer.propose(req.model_copy(update={"foodCandidates": []}))
    assert empty_res.status == "PROPOSED"
    assert len(empty_res.days) == 31
    assert all(item.catalogKey is None for day in empty_res.days for meal in day.meals for item in meal.items)
    assert empty_res.usage.tokensComplete is False


def test_openai_meal_plan_proposer_enforces_token_cap_strict_schema_and_fail_closed():
    # Per-attempt config cap = 350, total request budget = 700 -> allows 2 attempts of 350 without exceeding 700
    s = Settings(
        openai_api_key="sk-test",
        nutrition_meal_plan_max_retries=1,
        nutrition_meal_plan_max_completion_tokens=350,
    )
    proposer = OpenAiMealPlanProposer(s)
    req = NutritionMealPlanProposeRequest(
        requestedPeriod=NutritionRequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"coachingMode": "SELF_DIRECTED"},
        foodCandidates=_sample_foods(),
        budget=NutritionMealPlanBudgetInput(
            maxModelCalls=1, maxCompletionTokensBudget=700, remainingRetries=1, remainingDeadlineMs=10000
        ),
    )

    # Insufficient token budget (< 200) -> 0 calls
    low_req = req.model_copy(update={"budget": NutritionMealPlanBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=100)})
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        res_low = proposer.propose(low_req)
        mock_client_cls.assert_not_called()
    assert res_low.status == "PROVIDER_ERROR"
    assert res_low.errorCode == "WF_INSUFFICIENT_TOKEN_BUDGET"
    assert res_low.usage.tokensComplete is False

    # 429 (no usage -> reserves 350) -> 200 (remaining 350 >= 200) with strict schema
    resp_429 = MagicMock(status_code=429, headers={})
    resp_429.json.side_effect = ValueError("no json")
    resp_200 = MagicMock(status_code=200, headers={})
    resp_200.json.return_value = {
        "usage": {"prompt_tokens": 200, "completion_tokens": 300},
        "choices": [
            {
                "finish_reason": "stop",
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "7-day meal plan",
                            "days": _valid_days_payload(7),
                            "suggestions": ["Drink water"],
                            "usedData": ["period"],
                            "missingData": [],
                            "assumptions": [],
                            "limitations": [],
                        }
                    )
                },
            }
        ],
    }
    captured = []
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value

        def _side(url, headers=None, json=None, timeout=None):
            captured.append(json)
            return resp_429 if len(captured) == 1 else resp_200

        client_inst.post.side_effect = _side
        res = proposer.propose(req)

    assert res.status == "PROPOSED"
    assert res.usage.providerAttempts == 2
    assert res.usage.retryCount == 1
    assert res.usage.tokensComplete is False
    assert res.usage.inputTokens is None
    assert res.usage.outputTokens is None
    assert res.usage.totalTokens is None
    assert captured[0]["max_completion_tokens"] == 350
    assert captured[1]["max_completion_tokens"] == 350
    assert captured[0]["response_format"]["type"] == "json_schema"
    assert captured[0]["response_format"]["json_schema"]["strict"] is True

    # Timeout when config_cap=2500 and request_cap=700 -> Attempt 1 reserves all 700, so retry is STOPPED (no budget overrun!)
    proposer_full_cap = OpenAiMealPlanProposer(
        Settings(openai_api_key="sk-test", nutrition_meal_plan_max_retries=1, nutrition_meal_plan_max_completion_tokens=2500)
    )
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = httpx.ReadTimeout("timeout")
        to_res = proposer_full_cap.propose(req)
    assert to_res.status == "PROVIDER_ERROR"
    assert to_res.errorCode == "WF_PROVIDER_TIMEOUT"
    assert to_res.usage.providerAttempts == 1
    assert to_res.usage.retryCount == 0
    assert to_res.usage.tokensComplete is False


def test_openai_retry_reserves_cap_on_unknown_usage_and_reconciles_when_usage_is_known():
    # Case 1: config_cap=500, request_cap=900 -> Attempt 1 times out (reserves 500, not 0!),
    # Attempt 2 is capped at 900 - 500 = 400 so worst-case 500 + 400 <= 900.
    s = Settings(
        openai_api_key="sk-test",
        nutrition_meal_plan_max_retries=1,
        nutrition_meal_plan_max_completion_tokens=500,
    )
    proposer = OpenAiMealPlanProposer(s)
    req_900 = NutritionMealPlanProposeRequest(
        requestedPeriod=NutritionRequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"coachingMode": "SELF_DIRECTED"},
        foodCandidates=_sample_foods(),
        budget=NutritionMealPlanBudgetInput(
            maxModelCalls=1, maxCompletionTokensBudget=900, remainingRetries=1, remainingDeadlineMs=10000
        ),
    )
    resp_ok = MagicMock(status_code=200, headers={})
    resp_ok.json.return_value = {
        "usage": {"prompt_tokens": 180, "completion_tokens": 250},
        "choices": [
            {
                "finish_reason": "stop",
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Recovered",
                            "days": _valid_days_payload(7),
                            "suggestions": [],
                            "usedData": [],
                            "missingData": [],
                            "assumptions": [],
                            "limitations": [],
                        }
                    )
                },
            }
        ],
    }
    sent_caps: list[int] = []
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value

        def _timeout_then_ok(url, headers=None, json=None, timeout=None):
            sent_caps.append(json["max_completion_tokens"])
            if len(sent_caps) == 1:
                raise httpx.ReadTimeout("first attempt timed out")
            return resp_ok

        client_inst.post.side_effect = _timeout_then_ok
        res_900 = proposer.propose(req_900)

    assert res_900.status == "PROPOSED"
    assert sent_caps == [500, 400]
    assert res_900.usage.providerAttempts == 2
    assert res_900.usage.retryCount == 1
    assert res_900.usage.tokensComplete is False
    assert res_900.usage.totalTokens is None

    # Case 2: config_cap=500, request_cap=650 -> Attempt 1 returns 200 empty content WITHOUT usage (reserves 500),
    # remaining = 150 < 200 -> retry halted (providerAttempts == 1).
    req_650 = req_900.model_copy(
        update={"budget": NutritionMealPlanBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=650, remainingRetries=2, remainingDeadlineMs=10000)}
    )
    resp_empty_no_usage = MagicMock(status_code=200, headers={})
    resp_empty_no_usage.json.return_value = {
        "choices": [{"finish_reason": "stop", "message": {"content": "   "}}],
    }
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = [resp_empty_no_usage, resp_ok]
        res_halted = proposer.propose(req_650)

    assert res_halted.status == "PROVIDER_ERROR"
    assert res_halted.errorCode == "WF_PROVIDER_EMPTY_RESPONSE"
    assert res_halted.usage.providerAttempts == 1
    assert res_halted.usage.retryCount == 0
    assert res_halted.usage.tokensComplete is False

    # Case 3: config_cap=500, request_cap=650 -> Attempt 1 returns 200 empty content WITH known usage (40 tokens),
    # reservation reconciles 500 -> 40, leaving 610 >= 200 -> Attempt 2 runs with cap 500 and tokensComplete=True!
    resp_empty_known_usage = MagicMock(status_code=200, headers={})
    resp_empty_known_usage.json.return_value = {
        "usage": {"prompt_tokens": 120, "completion_tokens": 40},
        "choices": [{"finish_reason": "stop", "message": {"content": ""}}],
    }
    sent_caps_known: list[int] = []
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value

        def _empty_known_then_ok(url, headers=None, json=None, timeout=None):
            sent_caps_known.append(json["max_completion_tokens"])
            return resp_empty_known_usage if len(sent_caps_known) == 1 else resp_ok

        client_inst.post.side_effect = _empty_known_then_ok
        res_reconciled = proposer.propose(req_650)

    assert res_reconciled.status == "PROPOSED"
    assert sent_caps_known == [500, 500]
    assert res_reconciled.usage.providerAttempts == 2
    assert res_reconciled.usage.retryCount == 1
    assert res_reconciled.usage.tokensComplete is True
    assert res_reconciled.usage.inputTokens == 300
    assert res_reconciled.usage.outputTokens == 290
    assert res_reconciled.usage.totalTokens == 590


def test_late_provider_response_after_total_deadline_and_cancel_are_never_accepted():
    # 1. Per-phase httpx did NOT timeout (returned 200 valid JSON), but wall-clock advanced past total deadline!
    fake_now = [100.0]
    s = Settings(openai_api_key="sk-test", nutrition_meal_plan_max_retries=1, nutrition_meal_plan_max_completion_tokens=1000)
    proposer = OpenAiMealPlanProposer(s, clock_fn=lambda: fake_now[0])
    req = NutritionMealPlanProposeRequest(
        requestedPeriod=NutritionRequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"coachingMode": "SELF_DIRECTED"},
        foodCandidates=_sample_foods(),
        budget=NutritionMealPlanBudgetInput(
            maxModelCalls=1, maxCompletionTokensBudget=1000, remainingRetries=1, remainingDeadlineMs=2000
        ),
    )
    resp_ok = MagicMock(status_code=200, headers={})
    resp_ok.json.return_value = {
        "usage": {"prompt_tokens": 110, "completion_tokens": 240},
        "choices": [
            {
                "finish_reason": "stop",
                "message": {
                    "content": json.dumps(
                        {
                            "summary": "Late plan",
                            "days": _valid_days_payload(7),
                            "suggestions": [],
                            "usedData": [],
                            "missingData": [],
                            "assumptions": [],
                            "limitations": [],
                        }
                    )
                },
            }
        ],
    }
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value

        def _slow_multi_phase_ok(url, headers=None, json=None, timeout=None):
            # Simulate connect (1.2s) + write (0.5s) + chunked read (1.0s) = 2.7s > 2.0s total deadline without per-phase timeout
            fake_now[0] += 2.7
            return resp_ok

        client_inst.post.side_effect = _slow_multi_phase_ok
        late_res = proposer.propose(req)

    assert late_res.status == "PROVIDER_ERROR"
    assert late_res.errorCode == "WF_PROVIDER_TIMEOUT"
    assert late_res.days == []
    assert late_res.usage.providerAttempts == 1
    assert late_res.usage.tokensComplete is True
    assert late_res.usage.inputTokens == 110
    assert late_res.usage.outputTokens == 240
    assert late_res.usage.totalTokens == 350

    # 2. FastAPI endpoint wall-clock asyncio.wait_for cutoff when worker thread blocks past remainingDeadlineMs
    class SlowWorkerProposer:
        def __init__(self) -> None:
            self.calls = 0
            self.saw_cancel_after_wake = False

        def propose(self, request, *, deadline_monotonic=None, cancel_event=None, attempt_state=None):
            self.calls += 1
            if attempt_state is not None:
                with attempt_state["lock"]:
                    attempt_state["attempts"] = 1
            time.sleep(0.18)
            if cancel_event is not None and cancel_event.is_set():
                self.saw_cancel_after_wake = True
            return SimulatedMealPlanProposer().propose(request)

    slow_worker = SlowWorkerProposer()
    app.state.meal_plan_proposer = slow_worker
    try:
        client = TestClient(app)
        resp = client.post(
            "/internal/v1/workflows/nutrition-meal-plan/propose",
            headers={"X-Internal-Service-Key": "dev-ai-internal-key-change-me"},
            json={
                "requestedPeriod": {
                    "startDate": "2026-12-09",
                    "endExclusive": "2026-12-16",
                    "inclusiveEndDate": "2026-12-15",
                    "totalDays": 7,
                },
                "modelContext": {"coachingMode": "SELF_DIRECTED"},
                "foodCandidates": [c.model_dump() for c in _sample_foods()],
                "budget": {
                    "maxModelCalls": 1,
                    "maxCompletionTokensBudget": 1000,
                    "remainingRetries": 1,
                    "remainingDeadlineMs": 50,
                },
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "PROVIDER_ERROR"
        assert body["errorCode"] == "WF_PROVIDER_TIMEOUT"
        assert body["days"] == []
        assert body["usage"]["providerAttempts"] == 1
        assert body["usage"]["tokensComplete"] is False
        time.sleep(0.20)
        assert slow_worker.saw_cancel_after_wake is True
        assert slow_worker.calls == 1
    finally:
        delattr(app.state, "meal_plan_proposer")

    # 3. Pre-set cancel_event stops retry during backoff immediately
    cancel_ev = threading.Event()
    s_backoff = Settings(
        openai_api_key="sk-test",
        nutrition_meal_plan_max_retries=1,
        nutrition_meal_plan_max_completion_tokens=400,
        nutrition_meal_plan_base_backoff_seconds=0.5,
    )
    proposer_cancel = OpenAiMealPlanProposer(
        s_backoff,
        sleep_fn=lambda d: cancel_ev.set(),
    )
    req_cancel = req.model_copy(
        update={"budget": NutritionMealPlanBudgetInput(maxModelCalls=1, maxCompletionTokensBudget=1000, remainingRetries=1, remainingDeadlineMs=10000)}
    )
    resp_503 = MagicMock(status_code=503, headers={})
    resp_503.json.side_effect = ValueError("no json")
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as mock_client_cls:
        client_inst = mock_client_cls.return_value.__enter__.return_value
        client_inst.post.side_effect = [resp_503, resp_ok]
        cancelled_res = proposer_cancel.propose(req_cancel, cancel_event=cancel_ev)
    assert cancelled_res.status == "PROVIDER_ERROR"
    assert cancelled_res.errorCode == "WF_OPERATION_CANCELLED"
    assert cancelled_res.usage.providerAttempts == 1
    assert cancelled_res.usage.retryCount == 0


def test_internal_nutrition_meal_plan_endpoint_requires_key(monkeypatch):
    # Local/dev may use a live provider; this contract test must remain offline.
    from app.core.config import settings
    monkeypatch.setattr(settings, "nutrition_meal_plan_provider", "simulated")
    client = TestClient(app)
    payload = {
        "requestedPeriod": {"startDate": "2026-12-09", "endExclusive": "2026-12-16", "inclusiveEndDate": "2026-12-15", "totalDays": 7},
        "modelContext": {"coachingMode": "SELF_DIRECTED"},
        "foodCandidates": [c.model_dump() for c in _sample_foods()],
    }
    assert client.post("/internal/v1/workflows/nutrition-meal-plan/propose", json=payload).status_code == 401
    ok = client.post(
        "/internal/v1/workflows/nutrition-meal-plan/propose",
        headers={"X-Internal-Service-Key": "dev-ai-internal-key-change-me"},
        json=payload,
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "PROPOSED"
    assert len(ok.json()["days"]) == 7

def test_bad_portion_retries_with_explicit_fields_within_budget():
    from app.services.compact_plans import rotation_format

    proposer = OpenAiMealPlanProposer(Settings(
        openai_api_key="sk-test", nutrition_meal_plan_max_retries=1, nutrition_meal_plan_max_completion_tokens=700
    ))
    req = NutritionMealPlanProposeRequest(
        requestedPeriod=NutritionRequestedPeriodInput(
            startDate="2026-12-09", endExclusive="2026-12-16", inclusiveEndDate="2026-12-15", totalDays=7
        ),
        modelContext={"coachingMode": "SELF_DIRECTED", "mealGoal": "Giữ cân"},
        foodCandidates=[],
        budget=NutritionMealPlanBudgetInput(
            maxModelCalls=1, maxCompletionTokensBudget=1400, remainingRetries=1, remainingDeadlineMs=10000
        ),
    )

    def answer(item):
        fields = rotation_format()["schema"]["properties"]["recipes"]["properties"]
        content = {"summary": "Test", "recipes": {key: {"title": key, "ingredients": [item]} for key in fields}}
        response = MagicMock(status_code=200, headers={})
        response.json.return_value = {
            "usage": {"prompt_tokens": 200, "completion_tokens": 300},
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(content)}}],
        }
        return response

    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as client:
        post = client.return_value.__enter__.return_value.post
        post.side_effect = [answer("100g?"), answer({"food": "Cơm", "grams": 100})]
        result = proposer.propose(req)
        assert post.call_count == 2
        assert "grams|food" in post.call_args_list[0].kwargs["json"]["messages"][0]["content"]
        assert "grams|food" not in post.call_args_list[1].kwargs["json"]["messages"][0]["content"]
    assert result.status == "PROPOSED"
    assert result.usage.providerAttempts == 2
    assert result.usage.outputTokens == 600
