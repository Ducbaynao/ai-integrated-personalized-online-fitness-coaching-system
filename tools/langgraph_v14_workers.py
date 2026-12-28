"""Bounded paired worker evaluation on one synthetic seven-day brief."""

import argparse
import json
import os
import time
from pathlib import Path

from langgraph_v14_compare import TEXT, guard, settings

from app.agent_v2.worker_v14 import check
from app.schemas.nutrition_meal_plan import NutritionMealPlanProposeRequest
from app.schemas.plan_range_generate import PlanRangeGenerateRequest
from app.services.nutrition_meal_plan_proposer import create_meal_plan_proposer_from_settings
from app.services.plan_range_generator import create_plan_range_generator_from_settings


def request(task):
    period = {
        "startDate": "2026-12-28",
        "endExclusive": "2027-01-04",
        "inclusiveEndDate": "2027-01-03",
        "totalDays": 7,
    }
    budget = {
        "maxModelCalls": 1,
        "remainingRetries": 1,
        "remainingDeadlineMs": 30000,
        "maxCompletionTokensBudget": 2500,
    }
    if task == "MEALS":
        return NutritionMealPlanProposeRequest(
            requestedPeriod=period,
            budget=budget,
            modelContext={
                "mealGoal": "MAINTENANCE",
                "dietaryProfile": {"noAllergiesReported": True},
            },
        )
    candidates = [
        {"candidateKey": f"c{i}", "exerciseName": name, "requiredEquipment": ["BODYWEIGHT"]}
        for i, name in enumerate(
            [
                "Squat",
                "Push Up",
                "Glute Bridge",
                "Dead Bug",
                "Reverse Lunge",
                "Bird Dog",
                "Side Plank",
                "Calf Raise",
                "Wall Sit",
            ],
            1,
        )
    ]
    return PlanRangeGenerateRequest(
        requestedPeriod=period,
        budget=budget,
        candidates=candidates,
        modelContext={
            "preferences": {"preferredDaysPerWeek": 3, "preferredSessionMinutes": 30},
            "temporaryGoal": "GENERAL_FITNESS",
            "preferredTime": "17:00",
        },
    )


def run(output):
    guard()
    if (
        settings.agent_v14_profiles
        or settings.plan_range_model != TEXT
        or settings.nutrition_meal_plan_model != TEXT
    ):
        raise SystemExit("Expecting identical worker models")
    rows = []
    for task, versions in [("WORKOUT", (7, 14)), ("MEALS", (14, 7))]:
        for version in versions:
            os.environ.update(
                {
                    f"AI_AGENT_V{n}_ENABLED": "true" if n <= version else "false"
                    for n in (2, 4, 5, 6, 7, 8, 14)
                }
            )
            q = request(task)
            start = time.monotonic()
            if task == "WORKOUT":
                result = create_plan_range_generator_from_settings(settings).generate(q)
            else:
                result = create_meal_plan_proposer_from_settings(settings).propose(q)
            ms = round((time.monotonic() - start) * 1000)
            if result.providerSource != "OPENAI":
                raise SystemExit("Unexpected provider")
            error = check(q, result.days, task) if result.days else result.errorCode
            rows.append(
                {
                    "task": task,
                    "version": version,
                    "status": result.status,
                    "model": result.model,
                    "ms": ms,
                    "days": len(result.days),
                    "nonempty": sum(
                        bool(getattr(d, "exercises", None) or getattr(d, "meals", None))
                        for d in result.days
                    ),
                    "reviewCode": result.reviewCode,
                    "error": error,
                    "usage": result.usage.model_dump(),
                }
            )
            output.write_text(json.dumps(rows, indent=2), encoding="utf-8")
            print(task, version, result.status, ms, error, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new output file")
    run(args.output)
