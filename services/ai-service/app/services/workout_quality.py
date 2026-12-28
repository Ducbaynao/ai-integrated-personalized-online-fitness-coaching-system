"""Bounded selection from provider-proposed doses. No generated loads, sets or rests."""

from collections import Counter
from datetime import date

from app.services.compact_plans import _workout_offsets

COMPOUNDS = {"PUSH", "PULL", "SQUAT", "LUNGE", "HINGE"}
RESISTANCE = COMPOUNDS | {"ISOLATION"}
ACCESSORIES = {"CORE_STABILITY", "ISOLATION", "CARRY", "ROTATION", "BALANCE"}


def _signature(rows):
    return frozenset(row["key"] for row in rows)


def _reusable(row):
    # Only ordinary work sets can be borrowed from another session.
    limit = 20 if row["kind"] == "REPS" else 60
    return 1 <= row["sets"] <= 4 and 1 <= row["count"] <= limit and 0 <= row["rest"] <= 120


def can_optimize(context):
    prefs = context.get("preferences") or {}
    return not (
        prefs.get("limitations")
        or not (
            prefs.get("limitationsStatus") == "NONE_REPORTED"
            or (prefs.get("limitationsStatus") is None and prefs.get("noLimitations") is True)
        )
        or context.get("safetyFlags")
        or context.get("continuityState") == "PROLONGED_INACTIVITY"
    )


def optimize_calendar(calendar, candidates, minutes, context, *, doses=(), recovery=(), minimum=None):
    """Keep the original when no compatible, validated improvement exists."""
    prefs = context.get("preferences") or {}
    if minutes < (30 if minimum else 40) or len(candidates) < 5 or not can_optimize(context):
        return calendar

    gain = context.get("temporaryGoal") == "MUSCLE_GAIN"
    patterns = {c.candidateKey: c.movementPattern for c in candidates}
    optional_drills = {"LOCOMOTION", "MOBILITY"} if doses else set()
    pool = {}
    for rows in (*calendar.values(), doses):
        for row in rows:
            key = row["key"]
            if (
                patterns[key] in RESISTANCE | ACCESSORIES | optional_drills
                and _reusable(row)
                and (key not in pool or row["sets"] < pool[key]["sets"])
            ):
                pool[key] = row

    def duration(rows):
        try:
            return _workout_offsets(rows, minutes, candidates, gain)[1]
        except ValueError:
            return None

    days = sorted(calendar)
    result = {}
    seen = set()
    usage = Counter()
    for i, day in enumerate(days):
        rows = list(calendar[day])
        if day in recovery:
            result[day] = rows
            seen.add(_signature(rows))
            usage.update(_signature(rows))
            continue
        previous = days[i - 1] if i else None
        following = days[i + 1] if i + 1 < len(days) else None
        adjacent = set()
        if previous and (date.fromisoformat(day) - date.fromisoformat(previous)).days == 1:
            adjacent.update(_signature(result[previous]))
        if following and (date.fromisoformat(following) - date.fromisoformat(day)).days == 1:
            adjacent.update(_signature(calendar[following]))

        # A long session may exceed the available window by one movement.
        # Prefer retaining compound work and the largest valid part of the prescription.
        try:
            elapsed = _workout_offsets(rows, minutes, candidates, gain)[1]
        except ValueError as error:
            if str(error) == "Include resistance exercises for muscle gain" and len(rows) < 8:
                additions = []
                for key, dose in pool.items():
                    if (
                        key in adjacent
                        or key in _signature(rows)
                        or patterns[key] not in RESISTANCE
                    ):
                        continue
                    if sum(row["sets"] for row in rows) + dose["sets"] > 20:
                        continue
                    if duration(rows + [dose]):
                        additions.append((usage[key], key))
                if additions:
                    rows.append(pool[min(additions)[1]])
            elif str(error) != "Exercise and rest exceed allotted time":
                result[day] = rows
                continue
            elapsed = duration(rows)
        if elapsed is None:
            options = []
            for j, row in enumerate(rows):
                subset = rows[:j] + rows[j + 1 :]
                length = duration(subset)
                if length:
                    options.append((patterns[row["key"]] not in COMPOUNDS, length, j, subset))
            if options:
                _, elapsed, _, rows = max(options)

        regular = any(row["sets"] >= 3 and patterns[row["key"]] in RESISTANCE for row in rows)
        if doses and not regular and len(rows) >= 3:
            regular = sum(row["sets"] >= 3 for row in rows) >= 2
        target = minimum or min(56, minutes * 3 // 4)
        set_limit = (
            26 if prefs.get("trainingExperienceLevel") in ("INTERMEDIATE", "ADVANCED") else 20
        )
        while regular and elapsed and elapsed < target and len(rows) < 8:
            used = _signature(rows)
            used_patterns = {patterns[k] for k in used}
            additions = []
            for key, dose in pool.items():
                if key in used or key in adjacent:
                    continue
                # One optional movement at most when other compatible choices are exhausted.
                if patterns[key] in optional_drills and (
                    elapsed >= target * 0.4 or used_patterns & optional_drills
                ):
                    continue
                # Do not converge different templates into the same full-catalog circuit.
                if used | {key} in seen and used not in seen and elapsed >= minutes * 0.55:
                    continue
                if patterns[key] in used_patterns and (
                    patterns[key] != "CORE_STABILITY"
                    or sum(patterns[k] == "CORE_STABILITY" for k in used) >= 2
                ):
                    continue
                if patterns[key] in COMPOUNDS and len(used_patterns & COMPOUNDS) >= 3:
                    continue
                if sum(row["sets"] for row in rows) + dose["sets"] > set_limit:
                    continue
                length = duration(rows + [dose])
                if length:
                    additions.append(
                        (
                            patterns[key] in optional_drills,
                            used | {key} in seen,
                            patterns[key] in used_patterns,
                            usage[key],
                            abs(target - length),
                            key,
                            length,
                        )
                    )
            if not additions:
                break
            *_, key, elapsed = min(additions)
            rows.append(pool[key])

        # No increases on easy days. Vary a repeated accessory by exchanging, not stacking.
        if elapsed and _signature(rows) in seen:
            alternatives = []
            for j, row in enumerate(rows):
                pattern = patterns[row["key"]]
                if pattern not in ACCESSORIES:
                    continue
                for key, dose in pool.items():
                    if (
                        key in adjacent
                        or key in _signature(rows)
                        or patterns[key] not in ACCESSORIES
                    ):
                        continue
                    if dose["sets"] > row["sets"]:
                        continue
                    trial = rows[:j] + [dose] + rows[j + 1 :]
                    length = duration(trial)
                    if length and (not minimum or length >= minimum) and abs(length - elapsed) <= 2 and _signature(trial) not in seen:
                        alternatives.append(
                            (
                                patterns[key] != pattern,
                                usage[key],
                                abs(length - elapsed),
                                j,
                                key,
                                trial,
                            )
                        )
            if alternatives:
                rows = min(alternatives)[-1]
                elapsed = duration(rows)

        rows.sort(
            key=lambda row: (
                0
                if patterns[row["key"]] == "MOBILITY"
                else 1
                if patterns[row["key"]] in COMPOUNDS
                else 2
            )
        )
        result[day] = rows
        seen.add(_signature(rows))
        usage.update(_signature(rows))
    return result
