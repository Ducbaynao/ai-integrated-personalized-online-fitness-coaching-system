"""WF-30 Reproducible Offline Benchmark (0 live calls, 0 domain writes).

Measures offline/mock latency distributions (p50/p95) and telemetry invariants.
Never extrapolate offline/mock p95 to live provider or production latency.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx
from pydantic import SecretStr

from app.core.config import Settings
from app.schemas.inbody_extract import InbodyExtractModelOutput, normalize_inbody_extraction
from app.schemas.nutrition_meal_plan import (
    NutritionMealPlanBudgetInput,
    NutritionMealPlanProposeRequest,
)
from app.schemas.plan_range_generate import PlanRangeGenerateRequest
from app.services.exercise_image_vision import LlmExerciseImageRecognizer
from app.services.nutrition_meal_plan_proposer import (
    OpenAiMealPlanProposer,
    SimulatedMealPlanProposer,
)
from app.services.plan_range_generator import SimulatedPlanRangeGenerator


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, round((pct / 100.0) * (len(sorted_vals) - 1))))
    return round(sorted_vals[idx], 3)


def _measure(fn: Callable[[], dict[str, Any]], warmup: int, iterations: int) -> dict[str, Any]:
    for _ in range(warmup):
        fn()
    latencies_ms: list[float] = []
    last_meta: dict[str, Any] = {}
    for _ in range(iterations):
        t0 = time.perf_counter()
        last_meta = fn()
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
    latencies_ms.sort()
    return {
        "warmup": warmup,
        "iterations": iterations,
        "concurrency": 1,
        "minMs": round(latencies_ms[0], 3),
        "p50Ms": _percentile(latencies_ms, 50.0),
        "p95Ms": _percentile(latencies_ms, 95.0),
        "maxMs": round(latencies_ms[-1], 3),
        "sampleMeta": last_meta,
    }


def run_wf30_offline_benchmark(warmup: int = 3, iterations: int = 20) -> dict[str, Any]:
    settings_obj = Settings(openai_api_key=SecretStr("sk-offline-bench"))
    sim_ex = LlmExerciseImageRecognizer(provider="simulated")
    sim_range = SimulatedPlanRangeGenerator()
    sim_meal = SimulatedMealPlanProposer()
    in_mem_cache: dict[str, dict[str, Any]] = {}

    def s1_code_only_parse() -> dict[str, Any]:
        norm = normalize_inbody_extraction(
            InbodyExtractModelOutput.model_validate(
                {
                    "status": "PARTIAL",
                    "measuredAtRaw": "2026-12-01 08:00",
                    "fields": {"weightKg": {"rawText": "70.5", "rawUnit": "kg"}},
                    "history": [],
                    "warnings": [],
                }
            )
        )
        return {"modelCalls": 0, "status": norm.status}

    def s2_cache_miss_then_hit() -> dict[str, Any]:
        key = "sha256-offline-demo"
        if key not in in_mem_cache:
            in_mem_cache[key] = sim_ex.predict_bytes(b"OFFLINE_IMG", content_type="image/jpeg")
            return {"cacheHit": False, "modelCalls": 0}
        return {"cacheHit": True, "modelCalls": 0}

    def s3_bounded_retry_mock() -> dict[str, Any]:
        attempts = 0

        def handler(_req: httpx.Request) -> httpx.Response:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                return httpx.Response(429, json={"error": "rate_limited"})
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "summary": "Offline retry ok",
                                        "days": [
                                            {
                                                "date": "2026-12-30",
                                                "dayType": "DEFAULT",
                                                "notes": None,
                                                "meals": [
                                                    {
                                                        "mealSlot": "LUNCH",
                                                        "title": "Lunch",
                                                        "items": [
                                                            {
                                                                "sequenceNumber": 1,
                                                                "catalogKey": "food-1",
                                                                "foodNameQuery": "Chicken",
                                                                "quantity": 200,
                                                                "basis": "GRAM",
                                                                "portionLabel": None,
                                                                "preparationState": "RAW",
                                                                "notes": None,
                                                            }
                                                        ],
                                                    }
                                                ],
                                            }
                                        ],
                                        "suggestions": [],
                                        "usedData": [],
                                        "missingData": [],
                                        "assumptions": [],
                                        "limitations": [],
                                    }
                                )
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
                },
            )

        retry_settings = Settings(
            openai_api_key=SecretStr("sk-offline-bench"),
            nutrition_meal_plan_max_completion_tokens=400,
            nutrition_meal_plan_max_retries=1,
            nutrition_meal_plan_base_backoff_seconds=0.0,
        )
        proposer = OpenAiMealPlanProposer(retry_settings, transport=httpx.MockTransport(handler))
        req = NutritionMealPlanProposeRequest(
            requestedPeriod={
                "startDate": "2026-12-30",
                "endExclusive": "2026-12-31",
                "inclusiveEndDate": "2026-12-30",
                "totalDays": 1,
            },
            modelContext={"coachingMode": "SELF_DIRECTED"},
            foodCandidates=[{"catalogKey": "food-1", "name": "Chicken", "portions": []}],
            budget=NutritionMealPlanBudgetInput(
                maxModelCalls=1, maxCompletionTokensBudget=1000, remainingRetries=1, remainingDeadlineMs=5000
            ),
        )
        resp = proposer.propose(req)
        return {"providerAttempts": resp.usage.providerAttempts, "retryCount": resp.usage.retryCount, "status": resp.status}

    def s4_cancel_and_timeout_guard() -> dict[str, Any]:
        cancel_ev = threading.Event()
        cancel_ev.set()
        proposer = OpenAiMealPlanProposer(settings_obj)
        req = NutritionMealPlanProposeRequest(
            requestedPeriod={
                "startDate": "2026-12-30",
                "endExclusive": "2026-12-31",
                "inclusiveEndDate": "2026-12-30",
                "totalDays": 1,
            },
            modelContext={"coachingMode": "SELF_DIRECTED"},
            foodCandidates=[{"catalogKey": "food-1", "name": "Chicken", "portions": []}],
            budget=NutritionMealPlanBudgetInput(
                maxModelCalls=1, maxCompletionTokensBudget=1000, remainingRetries=1, remainingDeadlineMs=5000
            ),
        )
        resp = proposer.propose(req, cancel_event=cancel_ev)
        return {"errorCode": resp.errorCode, "providerAttempts": resp.usage.providerAttempts}

    def s5_cross_month_31_day_range() -> dict[str, Any]:
        req = PlanRangeGenerateRequest(
            requestedPeriod={
                "startDate": "2026-12-20",
                "endExclusive": "2027-01-20",
                "inclusiveEndDate": "2027-01-19",
                "totalDays": 31,
            },
            modelContext={
                "coachingMode": "SELF_DIRECTED",
                "preferences": {"preferredDaysPerWeek": 4, "preferredSessionMinutes": 45},
                "continuity": {"state": "ACTIVE_REGULAR"},
            },
            candidates=[{"candidateKey": "cand-1", "exerciseName": "Squat"}],
        )
        resp = sim_range.generate(req)
        return {"daysCount": len(resp.days), "modelCalls": resp.usage.modelCalls}

    def s6_nutrition_l2_simulated_cross_month() -> dict[str, Any]:
        req = NutritionMealPlanProposeRequest(
            requestedPeriod={
                "startDate": "2026-12-30",
                "endExclusive": "2027-01-02",
                "inclusiveEndDate": "2027-01-01",
                "totalDays": 3,
            },
            modelContext={"coachingMode": "SELF_DIRECTED"},
            foodCandidates=[{"catalogKey": "food-1", "name": "Chicken breast, raw", "portions": []}],
        )
        resp = sim_meal.propose(req)
        return {"daysCount": len(resp.days), "modelCalls": resp.usage.modelCalls}

    return {
        "benchmarkScope": "OFFLINE_MOCK_ONLY",
        "liveProviderBaseline": "UNKNOWN",
        "domainWritesPerformed": 0,
        "environment": {
            "os": platform.platform(),
            "pythonVersion": platform.python_version(),
            "cpuCount": os.cpu_count(),
        },
        "scenarios": {
            "code_only_parse": _measure(s1_code_only_parse, warmup, iterations),
            "cache_miss_then_hit": _measure(s2_cache_miss_then_hit, warmup, iterations),
            "bounded_provider_retry_mock": _measure(s3_bounded_retry_mock, warmup, iterations),
            "cancel_before_dispatch_guard": _measure(s4_cancel_and_timeout_guard, warmup, iterations),
            "cross_month_31_day_range_sim": _measure(s5_cross_month_31_day_range, warmup, iterations),
            "nutrition_l2_cross_month_sim": _measure(s6_nutrition_l2_simulated_cross_month, warmup, iterations),
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="WF-30 Reproducible Offline Benchmark")
    parser.add_argument("--warmup", type=int, default=3)
    parser.add_argument("--iterations", type=int, default=20)
    args = parser.parse_args(argv)
    print(json.dumps(run_wf30_offline_benchmark(warmup=args.warmup, iterations=args.iterations), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
