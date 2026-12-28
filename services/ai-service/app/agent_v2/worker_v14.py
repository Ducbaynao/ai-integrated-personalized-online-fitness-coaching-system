"""Checks use authorized request fields and typed worker output. No prompts in logs."""

import logging
import os
from datetime import date, timedelta
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from app.core.model_profiles import PROFILES, TEXT, VISION


def enabled(settings):
    return (
        os.getenv("AI_AGENT_V14_ENABLED", "").lower() == "true"
        and settings.environment != "qa"
        and not settings.semantic_qa_approved
    )


def choose(settings, task, default):
    """Minimize estimated spend per passing case among qualified models on matched samples."""
    if not enabled(settings) or default not in (TEXT, VISION):
        return default
    metrics = settings.agent_v14_profiles.get(task, {})
    valid = {}
    for model, row in metrics.items():
        if model not in (TEXT, VISION) or not isinstance(row, dict):
            continue
        n, ok, inp, out = [row.get(k) for k in ("cases", "passed", "inputTokens", "outputTokens")]
        if (
            not all(type(x) is int and 0 < x <= 10**10 for x in (n, ok, inp, out))
            or n < 30
            or ok > n
            or row.get("unmetered") != 0
            or row.get("unsafe") != 0
            or not isinstance(row.get("dataset"), str)
            or not row["dataset"]
        ):
            continue
        p = PROFILES[model]
        valid[model] = (row["dataset"], n, ok, (inp * p.input_price + out * p.output_price) / ok)
    if default not in valid:
        return default
    dataset, n, ok, _ = valid[default]
    options = [m for m, s in valid.items() if s[:2] == (dataset, n) and s[2] >= max(ok, n * 0.95)]
    return min(options, key=lambda m: valid[m][3], default=default)


def check(request, days, task):
    period = request.requestedPeriod
    start = date.fromisoformat(period.startDate)
    dates = [(start + timedelta(days=i)).isoformat() for i in range(period.totalDays)]
    if (
        dates[-1] != period.inclusiveEndDate
        or (start + timedelta(days=len(dates))).isoformat() != period.endExclusive
    ):
        return "INVALID_PERIOD"
    if sorted(d.date for d in days) != dates:
        return "DATE_COVERAGE"
    if task == "MEALS":
        foods = {c.catalogKey for c in request.foodCandidates}
        estimates = (
            os.getenv("AI_AGENT_V18_ENABLED", "").lower() == "true"
            and os.getenv("AI_AGENT_V17_ENABLED", "").lower() == "true"
            and not foods and request.modelContext.get("mealGoal") and 1 <= len(days) <= 31
        )
        for day in days:
            if not day.meals or any(not m.items for m in day.meals):
                return "EMPTY_MEAL"
            if estimates:
                slots = [m.mealSlot for m in day.meals]
                if len(slots) != len(set(slots)):
                    return "AMBIGUOUS_MEAL"
                if any(i.basis != "GRAM" or i.aiKcalPer100g is None
                       for meal in day.meals for i in meal.items):
                    return "MISSING_ESTIMATE"
            for meal in day.meals:
                if any(i.catalogKey is not None and i.catalogKey not in foods for i in meal.items):
                    return "UNKNOWN_FOOD"
                if len({i.sequenceNumber for i in meal.items}) != len(meal.items):
                    return "DUPLICATE_ITEM"
            # NIDDK Body Weight Planner low-intake warning, not a personal target.
            if {"BREAKFAST", "LUNCH", "DINNER"} <= {m.mealSlot for m in day.meals}:
                items = [item for meal in day.meals for item in meal.items]
                if (
                    all(i.basis == "GRAM" and i.aiKcalPer100g is not None for i in items)
                    and sum(i.quantity * i.aiKcalPer100g for i in items) < 1000 * 100
                ):
                    return "LOW_ESTIMATED_ENERGY"
        return None
    candidates = {c.candidateKey for c in request.candidates}
    prefs = request.modelContext.get("preferences") or {}
    count = prefs.get("preferredDaysPerWeek")
    maximum = prefs.get("preferredSessionMinutes")
    rows = sorted(days, key=lambda d: d.date)
    for day in rows:
        if day.isRestDay == bool(day.exercises):
            return "DAY_CONTENT"
        if day.isRestDay:
            continue
        if (
            type(maximum) is int
            and day.estimatedDurationMinutes is not None
            and not 4 * maximum <= 5 * day.estimatedDurationMinutes <= 5 * maximum
        ):
            return "SESSION_DURATION"
        if any(
            e.candidateKey is not None and e.candidateKey not in candidates for e in day.exercises
        ):
            return "UNKNOWN_EXERCISE"
        if len({e.sequenceNumber for e in day.exercises}) != len(day.exercises):
            return "DUPLICATE_ITEM"
    if type(count) is int and any(
        sum(not d.isRestDay for d in rows[i : i + 7]) != count for i in range(0, len(rows) - 6, 7)
    ):
        return "SESSION_COUNT"
    return None


REPAIRS = {
    "AMBIGUOUS_MEAL": "Return at most one meal per slot per day.",
    "MISSING_ESTIMATE": "Use grams and provide a per-100g energy estimate for each ingredient.",
    "DATE_COVERAGE": "Return every requested date exactly once.",
    "LOW_ESTIMATED_ENERGY": "Rebuild the full-day menu with substantial balanced meals. "
    "Do not inflate calorie estimates. Include real portions of grains, protein, vegetables and fats.",
    "EMPTY_MEAL": "Each day needs meals and each meal needs ingredients.",
    "UNKNOWN_FOOD": "Use supplied catalog keys only, or null for free text.",
    "DUPLICATE_ITEM": "Number items uniquely within each meal or session.",
    "DAY_CONTENT": "Rest days must be empty. Populate every training day.",
    "UNKNOWN_EXERCISE": "Use only supplied exercise candidates.",
    "SESSION_DURATION": "Target 80-100% of preferredSessionMinutes without padding rest or compromising safety.",
    "SESSION_COUNT": "Respect training frequency per rolling seven days.",
    "INVALID_STRUCTURE": "Rebuild the response following the supplied schema.",
}


class State(TypedDict):
    task: str
    reason: str
    retries: int
    measured: bool
    remaining: int
    milliseconds: int
    instruction: str


def diagnose(state):
    can_retry = (
        state["reason"] in REPAIRS
        and state["measured"]
        and state["retries"] > 0
        and state["remaining"] >= 200
        and state["milliseconds"] >= 1500
    )
    return {"instruction": REPAIRS[state["reason"]] if can_retry else ""}


def replan(state):
    return {
        "instruction": " Correct only the failed "
        + state["task"]
        + " output. "
        + state["instruction"]
    }


def build():
    graph = StateGraph(State)
    graph.add_node("diagnose", diagnose)
    graph.add_node("replan", replan)
    graph.add_edge(START, "diagnose")
    graph.add_conditional_edges("diagnose", lambda s: "replan" if s["instruction"] else END)
    graph.add_edge("replan", END)
    return graph.compile()


_recovery = build()


def recover(task, reason, retries, measured, remaining, seconds):
    # Only codes and counters enter the graph. The original worker owns the shared deadline.
    with tracing_context(enabled=False):
        result = _recovery.invoke(
            {
                "task": task,
                "reason": reason,
                "retries": retries,
                "measured": measured,
                "remaining": remaining,
                "milliseconds": int(seconds * 1000),
            }
        )
    logging.getLogger("uvicorn.error").info(
        "stage=V14_REVIEW task=%s reason=%s retry=%s", task, reason, bool(result["instruction"])
    )
    return result["instruction"]
