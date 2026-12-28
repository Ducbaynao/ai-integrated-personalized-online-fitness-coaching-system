from datetime import date, timedelta

import pytest

from app.schemas.plan_range_generate import PlanRangeCandidateItem
from app.services.compact_plans import (
    expand_workout,
    training_dates,
    weekly_sessions,
    workout_format,
)
from app.services.workout_quality import optimize_calendar

PATTERNS = (
    "PUSH",
    "SQUAT",
    "HINGE",
    "LUNGE",
    "ISOLATION",
    "CORE_STABILITY",
    "CORE_STABILITY",
    "CARRY",
    "BALANCE",
    "ROTATION",
    "MOBILITY",
)
CANDIDATES = [
    PlanRangeCandidateItem(candidateKey=str(i), exerciseName=f"movement-{i}", movementPattern=p)
    for i, p in enumerate(PATTERNS)
]
CONTEXT = {
    "temporaryGoal": "MUSCLE_GAIN",
    "preferences": {
        "limitationsStatus": "NONE_REPORTED",
        "trainingExperienceLevel": "INTERMEDIATE",
    },
}


def session(*keys):
    return [{"key": str(k), "kind": "REPS", "count": 12, "sets": 4, "rest": 90} for k in keys]


@pytest.mark.parametrize("days,frequency", [(10, 7), (19, 3)])
def test_recombination_retains_real_calendar_volume_and_proposed_doses(days, frequency):
    dates = [(date(2026, 12, 20) + timedelta(days=i)).isoformat() for i in range(days)]
    sessions = training_dates(dates, {"preferences": {"preferredDaysPerWeek": frequency}})
    origins = weekly_sessions(dates, sessions)
    templates = [session(0, 1, 5, 7), session(2, 3, 6, 9), session(0, 4, 8, 5)]
    calendar = {d: templates[sessions.index(src) % 3] for d, src in origins.items()}
    optimized = optimize_calendar(calendar, CANDIDATES, 75, CONTEXT)
    result = expand_workout(
        {"summary": "Test", "calendar": optimized, "start": "17:00"},
        workout_format(sessions, CANDIDATES),
        75,
        dates,
        v2_candidates=CANDIDATES,
        muscle_gain=True,
    )
    active = [d for d in result["days"] if not d["isRestDay"]]
    assert [d["date"] for d in active] == sessions
    assert len({frozenset(e["candidateKey"] for e in d["exercises"]) for d in active}) > 3
    assert all(30 <= d["estimatedDurationMinutes"] <= 75 for d in active)
    assert any(d["estimatedDurationMinutes"] >= 45 for d in active)
    proposed = [row for template in templates for row in template]
    assert all(row in proposed for day in optimized.values() for row in day)
    assert all(len({e["key"] for e in day}) == len(day) for day in optimized.values())


def test_never_borrow_for_restricted_context_or_recovery():
    days = {"2026-12-01": session(0, 1, 2), "2026-12-03": session(3, 4, 6)}
    for overrides in (
        {"continuityState": "PROLONGED_INACTIVITY"},
        {"safetyFlags": ["REVIEW"]},
        {"preferences": {"limitations": ["example"]}},
        {"preferences": {}},
    ):
        assert optimize_calendar(days, CANDIDATES, 75, {**CONTEXT, **overrides}) == days


def test_small_pool_does_not_collapse_two_templates_into_one_circuit():
    a, b = session(0, 1, 5, 7), session(0, 2, 4, 6)
    calendar = {
        (date(2026, 12, 1) + timedelta(days=2 * i)).isoformat(): [
            {**row, "sets": 3, "rest": 60, "count": 10} for row in rows
        ]
        for i, rows in enumerate([a, b, a] * 3)
    }
    result = optimize_calendar(calendar, CANDIDATES, 45, CONTEXT)
    assert len({frozenset(row["key"] for row in rows) for rows in result.values()}) >= 3
    assert all(len(rows) >= 6 for rows in result.values())


def test_too_long_drops_one_accessory_and_never_invents_sets():
    day = "2026-12-20"
    rows = session(0, 1, 2, 3, 4, 5)
    result = optimize_calendar({day: rows}, CANDIDATES, 45, CONTEXT)[day]
    assert len(result) == 5
    assert all(row in rows for row in result)
    assert all(row in result for row in rows[:4])
