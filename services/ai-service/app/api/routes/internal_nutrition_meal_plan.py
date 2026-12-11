from __future__ import annotations

import asyncio
import threading
import time
from typing import Any

from fastapi import APIRouter, Depends, Request

from app.core.config import settings
from app.core.security import verify_internal_service_key
from app.schemas.nutrition_meal_plan import (
    NutritionMealPlanProposeRequest,
    NutritionMealPlanProposeResponse,
    NutritionMealPlanUsageMetrics,
)
from app.services.nutrition_meal_plan_proposer import (
    MealPlanProposer,
    SimulatedMealPlanProposer,
    create_meal_plan_proposer_from_settings,
)

router = APIRouter(
    prefix="/internal/v1/workflows/nutrition-meal-plan",
    tags=["internal-workflows"],
    dependencies=[Depends(verify_internal_service_key)],
)


@router.post("/propose", response_model=NutritionMealPlanProposeResponse)
async def propose_nutrition_meal_plan(
    http_request: Request,
    request: NutritionMealPlanProposeRequest,
) -> NutritionMealPlanProposeResponse:
    clock = getattr(http_request.app.state, "meal_plan_clock_fn", None) or time.monotonic
    t0 = clock()
    deadline_s = (request.budget.remainingDeadlineMs / 1000.0) if request.budget.remainingDeadlineMs > 0 else 0.0
    deadline_monotonic = t0 + deadline_s

    proposer: MealPlanProposer | None = getattr(http_request.app.state, "meal_plan_proposer", None)
    if proposer is None:
        proposer = create_meal_plan_proposer_from_settings(settings, clock_fn=clock)

    if deadline_s <= 0.0:
        source = "SIMULATED" if isinstance(proposer, SimulatedMealPlanProposer) else "OPENAI"
        return NutritionMealPlanProposeResponse(
            status="PROVIDER_ERROR",
            providerSource=source,
            model=settings.nutrition_meal_plan_model if source == "OPENAI" else "simulated-meal-plan-v1",
            days=[],
            summary="Operation deadline already elapsed.",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Total deadline elapsed before meal plan execution.",
            usage=NutritionMealPlanUsageMetrics(modelCalls=0, providerAttempts=0, retryCount=0, tokensComplete=False),
        )

    cancel_event = threading.Event()
    attempt_state: dict[str, Any] = {
        "attempts": 0,
        "retries": 0,
        "input_tokens": None,
        "output_tokens": None,
        "total_tokens": None,
        "tokens_complete": False,
        "lock": threading.Lock(),
    }

    def _run_propose() -> NutritionMealPlanProposeResponse:
        return proposer.propose(
            request,
            deadline_monotonic=deadline_monotonic,
            cancel_event=cancel_event,
            attempt_state=attempt_state,
        )

    remaining = deadline_monotonic - clock()
    if remaining <= 0.0:
        return NutritionMealPlanProposeResponse(
            status="PROVIDER_ERROR",
            providerSource="SIMULATED" if isinstance(proposer, SimulatedMealPlanProposer) else "OPENAI",
            model=settings.nutrition_meal_plan_model,
            days=[],
            summary="Operation deadline already elapsed.",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Total deadline elapsed before dispatching meal plan worker.",
            usage=NutritionMealPlanUsageMetrics(modelCalls=0, providerAttempts=0, retryCount=0, tokensComplete=False),
        )

    try:
        result = await asyncio.wait_for(asyncio.to_thread(_run_propose), timeout=remaining)
    except asyncio.CancelledError:
        # Signal worker thread to halt any pending retry/backoff and discard late output;
        # note: an OS socket read already mid-flight inside synchronous httpx.Client.post
        # only unblocks when its phase read timeout fires or upstream responds.
        cancel_event.set()
        raise
    except TimeoutError:
        cancel_event.set()
        with attempt_state["lock"]:
            attempts_sent = int(attempt_state.get("attempts", 0))
            retries_sent = int(attempt_state.get("retries", 0))
        return NutritionMealPlanProposeResponse(
            status="PROVIDER_ERROR",
            providerSource="SIMULATED" if isinstance(proposer, SimulatedMealPlanProposer) else "OPENAI",
            model=settings.nutrition_meal_plan_model,
            days=[],
            summary="Meal plan proposal timed out at total operation deadline.",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Total operation deadline exceeded while waiting for provider; late worker output will be discarded.",
            usage=NutritionMealPlanUsageMetrics(
                modelCalls=1 if attempts_sent > 0 else 0,
                providerAttempts=attempts_sent,
                retryCount=retries_sent,
                inputTokens=None,
                outputTokens=None,
                totalTokens=None,
                tokensComplete=False,
            ),
        )

    if result.status == "PROPOSED" and (deadline_monotonic - clock()) <= 0.0:
        return NutritionMealPlanProposeResponse(
            status="PROVIDER_ERROR",
            providerSource=result.providerSource,
            model=result.model,
            promptVersion=result.promptVersion,
            days=[],
            summary="Meal plan proposal finished after total operation deadline.",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Provider response completed after total operation deadline; late result discarded.",
            usage=result.usage,
        )
    return result
