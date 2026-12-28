"""Bounded handoffs. Spring owns all facts. Never persist model or user text."""

import logging
import os

LOG = logging.getLogger(__name__)


def enabled():
    return os.getenv("AI_AGENT_V22_ENABLED", "").lower() == "true"


def handoff(state, action, tasks):
    e = state["event"]
    previous = state.get("working") or {}
    key = [e["revision"], e["scope"]]
    history = previous.get("steps", []) if previous.get("key") == key else []
    # Keep actions across Spring revisions of the same cycle. Never carry forward
    # old facts, missing slots, readiness or authorization.
    prior_key = previous.get("key")
    actions = (
        previous.get("actions", [])
        if (prior_key and prior_key[1] == e["scope"] and prior_key[0] <= e["revision"])
        else []
    )
    if not actions or actions[-1] != action:
        actions = [*actions, action][-6:]
    step = {
        "action": action,
        "tasks": dict(tasks),
        "missing": list(e["missing"]),
        "goalKnown": e["goalKnown"],
        "allergyKnown": e["allergyKnown"],
        "durationDays": e["durationDays"],
        "reason": e["reason"],
    }
    repeated = bool(history and history[-1] == step)
    steps = history if repeated else [*history, step][-6:]
    LOG.info("stage=V22_HANDOFF action=%s steps=%d repeated=%s", action, len(steps), repeated)
    return {
        "key": key,
        "actions": actions,
        "steps": steps,
        "ready": [k.upper() for k, v in tasks.items() if v == "READY"],
        "dispatch": [k.upper() for k, v in tasks.items() if v == "RUNNING"],
    }


def repair_memory(checker, expanded, failures, doses=()):
    from app.services.workout_quality import _reusable

    # Only a direct repair lacks a dose table. Do not resurrect explicit skips.
    if checker.safe:
        checker.retry_doses = {r["key"]: dict(r) for r in doses if _reusable(r)}
    indices = {key: i for i, key in enumerate(checker.by_key, 1)}
    failed = {}
    for day, issue in failures.items():
        # A weekly template may be valid on week one but fail on a later occurrence.
        actual = next(d for d in reversed(checker.last) if checker.origins[d] == day)
        rows = expanded[actual]
        failed[day] = {
            "sourceDate": actual,
            "previous": [
                [indices[r["key"]], r["sets"], r["count"], r["kind"], r["rest"]] for r in rows
            ],
            "remaining": issue,
            "strategy": "REBUILD_LIGHT"
            if issue["role"] == "recovery"
            else "REPLACE_WITH_RESISTANCE"
            if issue["missingResistance"]
            else "REFIT_DURATION",
        }
    LOG.warning(
        "stage=V22_REPAIR trace=%s failed=%d preserved=%d",
        checker.trace,
        len(failed),
        len(checker.protected),
    )
    return {
        "attempt": checker.attempt,
        "targetSeconds": [max(600, checker.minutes * 48), checker.minutes * 60],
        "availableDoseIndices": [indices[k] for k in checker.retry_doses],
        "lockedDates": sorted(d for d in checker.protected if d not in failures),
        "failedDates": failed,
    }


def planner_memory(data):
    """Compress only already filtered fields. Never infer a preference from old text."""
    known = sorted(data.get("facts", {}))
    return {
        "phase": "COLLECT" if data.get("collecting") else "EDIT_OR_QUERY",
        "knownFields": known,
        "openTasks": data.get("openTasks", [])[:2],
        "missing": data.get("missing", []) or [],
        "hasReference": bool(data.get("referenceDate")),
    }


def meal_memory(days, issue):
    """Only return counts and dates, no names, free text or raw patient context."""
    return {
        "task": "MEALS",
        "issue": issue,
        "previousDays": [
            {
                "date": d.date,
                "meals": len(d.meals),
                "items": sum(len(m.items) for m in d.meals),
                "uniqueSlots": len({m.mealSlot for m in d.meals}),
            }
            for d in days[:31]
        ],
        "preserve": "authoritativeDayTypes",
    }
