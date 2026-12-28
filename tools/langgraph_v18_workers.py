"""Synthetic live sample of the two workers, independent of planner scoring."""

import argparse
import json
import os
from pathlib import Path

from langgraph_v14_workers import (
    TEXT,
    check,
    create_meal_plan_proposer_from_settings,
    create_plan_range_generator_from_settings,
    request,
    settings,
)
from langgraph_v16_eval import configure


def run(name):
    configure(16)
    assert name.isidentifier()
    path = (
        Path(__file__).resolve().parents[1]
        / "docs/08-ai/v18/multiturn100"
        / (name + ".json")
    )
    path.open("x").close()
    rows = []
    for minutes in (30, 40, None):
        for version in (17, 18):
            os.environ.update(
                AI_AGENT_V17_ENABLED="true",
                AI_AGENT_V18_ENABLED=str(version == 18).lower(),
            )
            task = "WORKOUT" if minutes else "MEALS"
            q = request(task)
            if minutes:
                q.modelContext["preferences"].update(
                    noLimitations=True, preferredSessionMinutes=minutes
                )
                result = create_plan_range_generator_from_settings(settings).generate(q)
            else:
                result = create_meal_plan_proposer_from_settings(settings).propose(q)
            assert result.providerSource == "OPENAI" and result.model == TEXT
            error = (
                check(q, result.days, task)
                if result.days
                else result.errorCode or "EMPTY"
            )
            row = {
                "version": version,
                "task": task,
                "requested": minutes,
                "model": result.model,
                "error": error,
                "status": result.status,
                "review": result.reviewCode,
                "usage": result.usage.model_dump(),
            }
            if minutes:
                row["durations"] = [
                    d.estimatedDurationMinutes for d in result.days if d.exercises
                ]
            else:
                items = [i for d in result.days for m in d.meals for i in m.items]
                row.update(
                    meals=sum(len(d.meals) for d in result.days),
                    ingredients=len(items),
                    estimates=sum(
                        i.aiKcalPer100g is not None and i.basis == "GRAM" for i in items
                    ),
                )
            rows.append(row)
            path.write_text(json.dumps(rows, indent=2), encoding="utf8")
            print(
                version,
                task,
                error,
                row.get("durations"),
                row.get("estimates"),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", required=True, action="store_true")
    parser.add_argument("name")
    run(parser.parse_args().name)
