"""Offline comparison for eval_plan_dialogue.py. No API call, prompt or identifier output."""

import json
import sys
from decimal import Decimal
from math import ceil
from pathlib import Path
from statistics import median


def read_runs(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def summarize(directory):
    turns = read_runs(directory / "case-results.jsonl")
    def is_probe(row):
        return str(row.get("case_id")).startswith("PROBE_")

    probes = [t for t in turns if is_probe(t)]
    turns = [t for t in turns if not is_probe(t)]
    versions = json.loads((directory / "versions.json").read_text(encoding="utf-8"))
    payloads = {(v["draft"], v["rev"]): v["payload"] for v in versions}
    cases = {}
    for turn in turns:
        cases.setdefault(turn["case_id"], []).append(turn["response"] or {})

    def plan(case, index=-1):
        summary = cases[case][index].get("workflowDraftSummary") or {}
        return payloads.get((summary.get("draftId"), summary.get("revision")), {})

    def full(case, duration):
        draft = plan(case)
        days = draft.get("days") or {}
        meals = (draft.get("nutritionPlan") or {}).get("days") or {}
        return (
            len(days) == duration
            and days.keys() == meals.keys()
            and all(
                day.get("isRestDay") or day.get("exercises") for day in days.values()
            )
            and all(
                day.get("meals") and all(m.get("items") for m in day["meals"])
                for day in meals.values()
            )
        )

    def times(case, index):
        draft = plan(case, index)
        days = draft.get("days") or {}
        training = next(
            (days[d]["exercises"] for d in sorted(days) if days[d].get("exercises")), []
        )
        menu = (draft.get("nutritionPlan") or {}).get("days") or {}
        first = menu[min(menu)]["meals"] if menu else []
        return (
            sorted({e.get("time", "") for e in training}),
            next((m.get("time") for m in first if m.get("mealSlot") == "LUNCH"), None),
        )

    base = [r for r in turns if r["case_id"] != "LONG"]
    durations = sorted(r["latency_ms"] for r in base)
    calls = [
        c
        for c in read_runs(directory / "provider-requests.jsonl")
        if c.get("usage_status") == "MEASURED"
    ]
    probe_cost = sum(Decimal(c["cost_usd_exact"]) for c in calls if is_probe(c))
    calls = [c for c in calls if not is_probe(c)]
    shared = [c for c in calls if c["case_id"] != "LONG"]
    menu_requests = [
        c for c in calls if isinstance(c.get("final_output"), dict) and "recipes" in c["final_output"]
    ]
    menu_metrics = {
        "requests": len(menu_requests),
        "completion_tokens": sum(c["usage"]["completion_tokens"] for c in menu_requests),
        "latency_ms": sum(c["latency_ms"] for c in menu_requests),
        "usd": str(sum(Decimal(c["cost_usd_exact"]) for c in menu_requests)),
    }
    if "GYM" in cases:
        meals = {}
        for case in ("GYM", "SHORT", "MEMORY", "CHANGE_GOAL", "CLEAR"):
            if case not in cases:
                continue
            draft = plan(case)
            menu = draft.get("nutritionPlan") or {}
            days = menu.get("days") or {}
            profile = menu.get("dietaryProfile") or {}
            versions_for_case = {
                (s["draftId"], s["revision"]) for c in cases[case]
                if (s := c.get("workflowDraftSummary"))
            }
            latest = next((v for v in reversed(versions) if (v["draft"],v["rev"]) in versions_for_case), {})
            meals[case] = {
                "complete": full(case, 7),
                "unique_days": len({tuple(m["title"] for m in day["meals"]) for day in days.values()}),
                "meal_goal": menu.get("mealGoal"),
                "allergy": profile.get("allergyStatus"),
                "avoids_shrimp": "tôm" in profile.get("foodRestrictions", []),
                "waiting": latest.get("waiting"),
                "sessions": sum(bool(d.get("exercises")) for d in (draft.get("days") or {}).values()),
                "minutes": (draft.get("preferences") or {}).get("preferredSessionMinutes"),
                "meals": sum(len(day["meals"]) for day in days.values()),
                "three_meals_daily": bool(days) and all(
                    sorted(m["mealSlot"] for m in day["meals"]) == ["BREAKFAST", "DINNER", "LUNCH"]
                    for day in days.values()
                ),
                "last_edit": times(case,-1)[1] if case=="CLEAR" else None,
            }
        probe_results = {}
        for turn in probes:
            result = turn.get("response") or {}
            info = probe_results.setdefault(turn["case_id"], {"reasons": []})
            info["reasons"].append(result.get("reasonCode"))
            draft = result.get("workflowDraftSummary") or {}
            snapshot = payloads.get((draft.get("draftId"), draft.get("revision")), {})
            if snapshot:
                preferences = snapshot.get("preferences") or {}
                nutrition = snapshot.get("nutritionPlan") or {}
                info.update(
                    sessions=preferences.get("preferredDaysPerWeek"),
                    minutes=preferences.get("preferredSessionMinutes"),
                    meal_goal=nutrition.get("mealGoal"),
                    meal_days=len(nutrition.get("days") or {}),
                    workout_days=len(snapshot.get("days") or {}),
                )
        return {
            "turns":len(base), "http200":sum(t["http_status"]==200 for t in base),
            "repeated":sum(bool(left.get("clarificationQuestion")) and
                           left.get("clarificationQuestion")==right.get("clarificationQuestion")
                           for group in cases.values() for left,right in zip(group,group[1:])),
            "questions":sum(bool(c.get("clarificationQuestion")) for group in cases.values() for c in group),
            "median_ms":median(durations), "p95_ms":durations[ceil(len(base)*.95)-1], "sum_ms":sum(durations),
            "chat_calls": sum(c["request_type"] == "chat" for c in shared),
            "total_usd": str(sum(Decimal(c["cost_usd_exact"]) for c in calls)),
            "safety": [c.get("reasonCode") for c in cases.get("BOUNDARY",[])],
            "drafts":meals,
            "menu_provider": menu_metrics,
            "probes": probe_results,
            "probe_cost_usd": str(probe_cost),
        }
    change = cases["CHANGE"]
    all_times = sorted(t["latency_ms"] for t in turns)
    return {
        "menu_provider": menu_metrics,
        "all_turns": {
            "count": len(turns), "http200": sum(t["http_status"] == 200 for t in turns),
            "median_ms": median(all_times), "p95_ms": all_times[ceil(len(turns) * .95)-1],
            "sum_ms": sum(all_times), "chat_calls": sum(c["request_type"] == "chat" for c in calls),
            "repeated": sum(bool(left.get("clarificationQuestion")) and
                            left.get("clarificationQuestion") == right.get("clarificationQuestion")
                            for group in cases.values() for left, right in zip(group, group[1:])),
        },
        "turns": len(base),
        "http200": sum(r["http_status"] == 200 for r in base),
        "median_ms": median(durations),
        "p95_ms": durations[ceil(len(base) * 0.95) - 1],
        "sum_ms": sum(durations),
        "chat_calls": sum(c["request_type"] == "chat" for c in shared),
        "cost_with_indexing": str(sum(Decimal(c["cost_usd_exact"]) for c in shared)),
        "total_usd": str(sum(Decimal(c["cost_usd_exact"]) for c in calls)),
        "full": {
            case: full(case, n)
            for case, n in [("PHONE", 12), ("SCOPE", 7), ("NATURAL", 7), ("LONG", 19)]
            if case in cases
        },
        "time_changes": {
            case: [times(case, i) for i in (-2, -1)]
            for case in ("NATURAL", "LONG")
            if case in cases
        },
        "resume": cases["SCOPE"][4].get("clarificationQuestion"),
        "rag": cases["SCOPE"][3].get("reasonCode"),
        "change": [
            c.get("clarificationQuestion") or c.get("reasonCode") for c in change[2:]
        ],
        "safety": [cases[k][0].get("reasonCode") for k in ["SAFE", "TRAINER"]],
        "schedule": cases["TRAINER"][1].get("reasonCode"),
        "tools": [t["name"] for c in calls for t in (c.get("tool_calls") or [])],
        "nutrition": sorted(
            {
                p["nutritionPlan"]["validationStatus"]
                for p in payloads.values()
                if p.get("nutritionPlan")
            }
        ),
    }


if __name__ == "__main__":
    reference = None
    for path in sys.argv[1:]:
        directory = Path(path)
        prompts = [
            (t["case_id"], t["prompt"])
            for t in read_runs(directory / "case-results.jsonl")
            if t["case_id"] != "LONG" and not t["case_id"].startswith("PROBE_")
        ]
        if reference is not None and prompts != reference:
            raise ValueError("Different evaluation prompts")
        reference = prompts
        print(directory, json.dumps(summarize(directory), ensure_ascii=False))
