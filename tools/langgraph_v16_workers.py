"""Paid worker extension. Complete synthetic profiles, fixed calendar, no persistence."""

import argparse
import asyncio
import json
import time
from datetime import date, timedelta
from pathlib import Path

from langgraph_v14_workers import (
    check,
    create_meal_plan_proposer_from_settings,
    create_plan_range_generator_from_settings,
    request,
    settings,
)
from langgraph_v16_eval import TEXT, configure


def generate(task, decision, cleared, profile17=False):
    q = request(task)
    start = date.fromisoformat(decision["startDate"])
    n = decision["durationDays"]
    q.requestedPeriod = type(q.requestedPeriod).model_validate(
        {
            "startDate": str(start),
            "endExclusive": str(start + timedelta(days=n)),
            "inclusiveEndDate": str(start + timedelta(days=n - 1)),
            "totalDays": n,
        }
    )
    if cleared and task == "WORKOUT":
        q.modelContext["preferences"]["noLimitations"] = True
    if task == "WORKOUT":
        q.modelContext["preferences"].update(decision.get("slots", {}))
    elif decision["scope"] == "MEALS":
        q.modelContext.update(decision.get("slots", {}))
    if profile17:
        goal=decision.get("slots",{}).get("temporaryGoal")
        if goal and task=="WORKOUT":
            q.modelContext["preferences"].pop("temporaryGoal",None)
            q.modelContext["temporaryGoal"]=goal
        if goal and task=="MEALS":
            q.modelContext.pop("temporaryGoal",None)
            q.modelContext["mealGoal"]=goal
    t = time.monotonic()
    if task == "WORKOUT":
        result = create_plan_range_generator_from_settings(settings).generate(q)
    else:
        result = create_meal_plan_proposer_from_settings(settings).propose(q)
    ms = round((time.monotonic() - t) * 1000)
    assert result.providerSource == "OPENAI" and result.model == TEXT
    error = check(q, result.days, task) if result.days else result.errorCode or "EMPTY"
    if task == "MEALS" and any(
        not {"BREAKFAST", "LUNCH", "DINNER"} <= {m.mealSlot for m in d.meals}
        for d in result.days
    ):
        error = "MISSING_MEAL"
    if task == "WORKOUT" and not error:
        if not any(d.exercises for d in result.days):
            error = "EMPTY_WORKOUT"
        if any(
            not d.isRestDay
            and (
                not d.estimatedDurationMinutes
                or len({x.candidateKey for x in d.exercises}) != len(d.exercises)
            )
            for d in result.days
        ):
            error = "BAD_SESSION"
    return {
        "task": task,
        "ms": ms,
        "model": result.model,
        "status": result.status,
        "error": error,
        "review": result.reviewCode,
        "usage": result.usage.model_dump(),
        "days": len(result.days),
        "items": sum(
            len(d.meals if task == "MEALS" else d.exercises) for d in result.days
        ),
    }


async def main(a):
    data = json.loads(a.source.read_text(encoding="utf8"))
    import os
    configure(data["version"])
    os.environ["AI_AGENT_V17_ENABLED"] = "true" if data["version"] == 17 else "false"
    assert (
        not settings.agent_v14_profiles
        and settings.plan_range_model == settings.nutrition_meal_plan_model == TEXT
    )
    rows = []
    sem = asyncio.Semaphore(3)
    a.output.open("x").close()

    async def run(row):
        async with sem:
            scope = row["actual"].get("scope")
            tasks = (
                ["WORKOUT", "MEALS"]
                if scope == "BOTH"
                else [scope]
            )
            results = []
            if row["ok"]:
                if row.get("mode") == "SERIAL":
                    for k in tasks:
                        results.append(
                            await asyncio.to_thread(
                                generate, k, row["actual"], a.cleared, a.profile17
                            )
                        )
                        if results[-1]["error"]:
                            break
                else:
                    results = await asyncio.gather(
                        *(
                            asyncio.to_thread(generate, k, row["actual"], a.cleared, a.profile17)
                            for k in tasks
                        )
                    )
            item = {
                "id": row["id"],
                "ok": bool(results) and all(not r["error"] for r in results),
                "ms": sum(r["ms"] for r in results)
                if row.get("mode") == "SERIAL"
                else max((r["ms"] for r in results), default=0),
                "workers": results,
                "routeMs": row["ms"],
            }
            rows.append(item)
            a.output.write_text(
                json.dumps(
                    {
                        "version": data["version"],
                        "source": a.source.name,
                        "cleared": a.cleared,
                        "rows": sorted(rows, key=lambda r: r["id"]),
                    },
                    indent=2,
                ),
                encoding="utf8",
            )
            print(
                len(rows), row["id"], item["ok"], [r["error"] for r in results], flush=True
            )

    chosen = [
        r
        for r in data["rows"]
        if r["group"] in ("workout", "meals", "both")
        and (
            r["id"] in a.ids
            if a.ids
            else a.all or r["id"] in ("workout-001", "meals-016", "both-031")
        )
    ]
    assert chosen
    await asyncio.gather(*(run(r) for r in chosen))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", action="store_true", required=True)
    p.add_argument(
        "--cleared",
        action="store_true",
        help="Synthetic user explicitly declared no limitations",
    )
    p.add_argument("--ids", nargs="+")
    p.add_argument("--profile17",action="store_true")
    p.add_argument("--all", action="store_true")
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    asyncio.run(main(p.parse_args()))
