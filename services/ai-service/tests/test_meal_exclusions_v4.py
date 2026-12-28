import json
from unittest.mock import patch

import httpx
import pytest

from app.core.config import Settings
from app.schemas.nutrition_meal_plan import NutritionMealPlanProposeRequest, OpenAiMealPlanRawOutput
from app.services.meal_exclusions_v4 import enforce_exclusions
from app.services.nutrition_meal_plan_proposer import OpenAiMealPlanProposer


def plan(food):
    return {
        "summary": "Meal",
        "days": [
            {
                "date": "2026-12-21",
                "meals": [
                    {
                        "title": "Món ăn",
                        "mealSlot": "LUNCH",
                        "items": [{"sequenceNumber": 1, "foodNameQuery": food, "quantity": 100}],
                    }
                ],
            }
        ],
    }


@pytest.mark.parametrize(
    ("term", "food"),
    [
        ("lạc", "Bơ ĐẬU-PHỘNG"),
        ("peanut", "đậu phụng"),
        ("tôm", "tiger prawn"),
        ("hải sản", "shrimp"),
        ("vừng", "mè trắng"),
        ("dị ứng với đậu nành", "Soy milk"),
        ("lúa mì", "Wheat flour"),
        ("pork", "thịt lợn"),
        ("trứng", "fried eggs"),
        ("tôm, lạc", "peanuts"),
        ("hạnh nhân", "almonds"),
        ("đậu phụ", "tàu hũ"),
        ("mực", "squid"),
    ],
)
def test_terms_are_matched_against_ingredients_and_titles(term, food):
    ctx = {"dietaryProfile": {"allergies": [term]}}
    data = OpenAiMealPlanRawOutput.model_validate(plan(food))
    with pytest.raises(ValueError, match="Excluded"):
        enforce_exclusions(data, ctx, [])
    data.days[0].meals[0].items[0].foodNameQuery = "Cơm"
    enforce_exclusions(data, ctx, [])
    data.days[0].meals[0].title = food
    with pytest.raises(ValueError, match="Excluded"):
        enforce_exclusions(data, ctx, [])


@pytest.mark.parametrize("enabled", [True, False])
def test_noncompact_provider_allergy_validation_is_gated(monkeypatch, enabled):
    monkeypatch.setenv("AI_AGENT_V4_ENABLED", str(enabled))
    req = NutritionMealPlanProposeRequest(
        requestedPeriod={
            "startDate": "2026-12-21",
            "inclusiveEndDate": "2026-12-21",
            "endExclusive": "2026-12-22",
            "totalDays": 1,
        },
        modelContext={"dietaryProfile": {"allergies": ["lạc"]}},
        budget={"remainingRetries": 0, "maxCompletionTokensBudget": 900},
    )
    reply = httpx.Response(
        200,
        json={
            "usage": {"prompt_tokens": 30, "completion_tokens": 140},
            "choices": [
                {"finish_reason": "stop", "message": {"content": json.dumps(plan("Peanuts"))}}
            ],
        },
    )
    with patch("app.services.nutrition_meal_plan_proposer.httpx.Client") as client:
        client.return_value.__enter__.return_value.post.return_value = reply
        result = OpenAiMealPlanProposer(Settings(openai_api_key="offline")).propose(req)
    assert result.status == ("PROVIDER_ERROR" if enabled else "PROPOSED")
    assert result.usage.outputTokens == 140
    if enabled:
        assert result.days == []
