"""Per-date workout validation and bounded selection from approved provider doses."""

import json
import logging
import os
from datetime import date
from itertools import combinations
from uuid import uuid4

from app.services import session_time
from app.services.workout_quality import ACCESSORIES, RESISTANCE, _reusable, can_optimize

LOG = logging.getLogger(__name__)
LIGHT = (ACCESSORIES - RESISTANCE) | {"LOCOMOTION", "MOBILITY"}
# 5/6 movements with transitions fit the existing 80–100% contract.
OPTIONS = {
    30: (5, ["3x10r/90", "3x12r/90", "3x15r/75", "3x30s/90", "3x40s/75", "3x45s/75"]),
    40: (6, ["3x10r/90", "3x12r/90", "3x15r/90", "3x30s/90", "3x40s/90", "3x45s/90"]),
    45: (6, ["3x10r/110", "3x12r/105", "3x15r/90", "3x30s/110", "3x40s/95", "3x45s/90"]),
}


def roles(days):
    # Only fixed active recovery dates can use the resistance exemption.
    result = set()
    streak = 0
    prev = None
    for day in sorted(days):
        current = date.fromisoformat(day)
        streak = streak + 1 if prev and (current - prev).days == 1 else 1
        if streak == 3:
            result.add(day)
            streak = 0
        prev = current
    return result


class WorkoutCheck:
    def __init__(self, candidates, minutes, context, origins):
        self.trace = uuid4().hex
        self.origins = origins
        self.minutes = minutes
        self.by_key = {x.candidateKey: x for x in candidates}
        template_roles = roles(dict.fromkeys(origins.values()))
        self.light = {day for day, source in origins.items() if source in template_roles}
        self.gain = context.get("temporaryGoal") == "MUSCLE_GAIN"
        self.safe = can_optimize(context)
        self.phases = session_time.active(minutes,self.safe) and len(candidates)>=6
        self.short = (self.safe and 15<=minutes<25 and len(candidates)>=5
                      and session_time.enabled())
        self.last = {}
        self.protected = {}
        self.retry_doses = {}
        self.attempt = 0
        self.signature = None
        self.repeated = False

    def direct_retry(self, dates, candidates):
        """Bind each repaired exercise to a valid dose, eliminating skipped references."""
        if self.phases or self.short:
            return session_time.design(dates,candidates,self.minutes)
        if not self.safe or self.minutes not in OPTIONS:
            return None
        count, options = OPTIONS[self.minutes]
        if len(candidates) < count:
            return None
        from app.services.training_v4 import timed_format

        fmt = timed_format(dates, candidates, self.minutes)
        choices = [f"{i}:{dose}" for i in range(1, len(candidates) + 1) for dose in options]
        if os.getenv("AI_AGENT_V25_ENABLED") == "true":
            # Variants share an exercise name. The checker counts that name once.
            unique = {}
            for i, candidate in enumerate(candidates, 1):
                unique.setdefault(candidate.exerciseName, i)
            if len(unique) >= count:
                choices = [f"{i}:{dose}" for i in unique.values() for dose in options]
        # Bound non-light choices on repair only. Distinctness and doses are
        # still checked afterwards; do not manufacture new exercise references.
        light = [i for i,c in enumerate(candidates,1) if c.movementPattern in LIGHT]
        other = [i for i in range(1,len(candidates)+1) if i not in light]
        from copy import deepcopy
        fields = fmt["schema"]["properties"]["calendar"]["properties"]
        for day in fields:
            # timed_format initially shares its day schema across all dates.
            field = fields[day] = deepcopy(fields[day])
            field["minItems"] = field["maxItems"] = count
            field["items"]["enum"] = choices
            if day in self.light and os.getenv("AI_AGENT_V24_ENABLED") == "true":
                # Alternatives of the same exercise cannot fill two positions.
                by_name = {}
                for i in light + other:
                    by_name.setdefault(candidates[i-1].exerciseName, i)
                unique = list(by_name.values())
                allowed = [i for i in unique if i in light] + [i for i in unique if i in other][:count//2]
                if len(allowed) >= count:
                    field["items"]["enum"] = [f"{i}:{dose}" for i in allowed for dose in options]
                    if (self.attempt and os.getenv("AI_AGENT_V27_ENABLED") == "true"
                            and len(fields) == 1 and len(allowed) <= 16):
                        # Single recovery retry only. Each exercise name owns exactly one slot.
                        from app.services.compact_plans import _obj
                        LOG.info("stage=V27_RECOVERY trace=%s date=%s choices=%s required=%s",
                                 self.trace, day, len(allowed), count)
                        fields[day] = _obj(**{
                            str(i): {"type": "string", "enum": (["-"] if len(allowed)>count else []) + options}
                            for i in allowed
                        })
        return fmt

    def guide(self, fmt):
        props = fmt["schema"]["properties"]
        dates = list(props["calendar"]["properties"])
        easy = [d for d in dates if d in self.light]
        if self.safe and self.minutes in OPTIONS and "doses" in props:
            count, choices = OPTIONS[self.minutes]
            if len(self.by_key) >= count:
                for field in props["doses"]["properties"].values():
                    field["enum"] = ["-", *choices]
                for field in props["calendar"]["properties"].values():
                    field["minItems"] = count
                    field["maxItems"] = count
        light_ids = [i for i, c in enumerate(self.by_key.values(), 1) if c.movementPattern in LIGHT]
        strength_ids = [
            i for i, c in enumerate(self.by_key.values(), 1) if c.movementPattern in RESISTANCE
        ]
        distinct = ""
        if self.attempt and os.getenv("AI_AGENT_V25_ENABLED") == "true":
            distinct = (" For each repaired date pick the distinct exercise numbers FIRST, then assign one dose "
                        "per number. Check the numbers before the colon are all different even if doses differ. "
                        "Count a repeated movement only once when planning duration.")
        return (
            distinct + f" Non-resistance indices {light_ids}. Strength indices {strength_ids}."
            " Every scheduled session must fit 80-100% of the allotted time including transitions."
            " Use distinct indices with valid doses. Never add rest to fill time."
            f" Active recovery dates fixed by server: {json.dumps(easy)}."
            " On each recovery date include at least THREE different non-resistance indices from the list above."
            " Choose easy technique, stability and mobility, at most 3 sets per movement,"
            " at most 18 sets overall, at least half non-resistance. No heavy loading."
            " Other sessions: at most 20 sets. For muscle gain at 45+ minutes include two distinct resistance exercises."
            " If a safe plan is impossible do not fabricate exercises."
        )

    def check(self, day, rows):
        # Keep seconds exact until comparison, matching the offset computation.
        light = day in self.light
        floor = max(600, self.minutes * 48)
        ceiling = self.minutes * 60
        known = [self.by_key[r["key"]] for r in rows]
        strength = sum(x.movementPattern in RESISTANCE for x in known)
        required = 2 if self.gain and self.minutes >= 45 and not light else 0
        _, seconds = session_time.timeline(rows,self.phases)
        codes = []
        if not 1 <= len(rows) <= 8 or len({c.exerciseName for c in known}) != len(rows):
            codes.append("INVALID_SELECTION")
        if seconds < floor:
            codes.append("TOO_SHORT")
        if seconds > ceiling:
            codes.append("TOO_LONG")
        if strength < required:
            codes.append("MISSING_RESISTANCE")
        if sum(r["sets"] for r in rows) > (18 if light else 20):
            codes.append("SET_LIMIT")
        if light and (
            any(r["sets"] > 3 for r in rows)
            or sum(x.movementPattern in LIGHT for x in known) * 2 < len(rows)
        ):
            codes.append("RECOVERY_LOAD")
        if not codes:
            return None
        return {
            "codes": codes,
            "role": "recovery" if light else "main",
            "seconds": seconds,
            "missingSeconds": max(0, floor - seconds),
            "excessSeconds": max(0, seconds - ceiling),
            "missingResistance": max(0, required - strength),
        }

    def adjust(self, day, rows, pool, adjacent):
        if not self.safe:
            return rows
        if day in self.light and not any(
            self.by_key[r["key"]].movementPattern in LIGHT for r in pool
        ):
            return rows
        used = {r["key"] for r in rows}
        # Bounded search over non-adjacent, already prescribed movements.
        choices = [
            r
            for r in pool
            if r["key"] not in used
            and _reusable(r)
            and (r["key"] not in adjacent or self.by_key[r["key"]].movementPattern == "MOBILITY")
            and self.by_key[r["key"]].movementPattern in LIGHT | RESISTANCE
        ]
        choices.sort(
            key=lambda r: (
                (self.by_key[r["key"]].movementPattern in RESISTANCE) == (day in self.light)
            )
        )
        choices = choices[:10]
        trials = 0
        for changes in range(1, 9):
            for drop in range(min(changes, len(rows)) + 1):
                add = changes - drop
                if not 1 <= len(rows) - drop + add <= 8:
                    continue
                for remove in combinations(range(len(rows)), drop):
                    keep = [r for i, r in enumerate(rows) if i not in remove]
                    for extra in combinations(choices, add):
                        trials += 1
                        if trials > 1200:
                            return rows
                        trial = keep + list(extra)
                        if self.check(day, trial) is None:
                            return trial
        return rows

    def evaluate(self, calendar, doses):
        self.attempt += 1
        current = {**calendar, **self.protected}
        if not doses and self.safe:
            # Direct (index:dose) format has no weekly table. Reuse only a dose
            # explicitly present in the current calendar, preferring fewer sets.
            pool = self.retry_doses.copy()
            for items in current.values():
                for row in items:
                    key = row["key"]
                    if _reusable(row) and (key not in pool or row["sets"] < pool[key]["sets"]):
                        pool[key] = row
            doses = list(pool.values())
        errors = {}
        for day in sorted(current):
            if self.phases and day not in self.protected:
                current[day] = session_time.fit(current[day],self.minutes,day in self.light)
            rows = current[day]
            problem = self.check(day, rows)
            if problem:
                adjacent = {
                    r["key"]
                    for other, items in current.items()
                    if abs((date.fromisoformat(other) - date.fromisoformat(day)).days) == 1
                    for r in items
                }
                current[day] = self.adjust(day, rows, doses, adjacent)
                after = self.check(day, current[day])
                LOG.warning(
                    "stage=V21_DAY trace=%s attempt=%s date=%s before=%s after=%s",
                    self.trace,
                    self.attempt,
                    day,
                    json.dumps(problem),
                    json.dumps(after),
                )
                if after:
                    errors[day] = after
        # Never let an updated dose table or a repeated weekly template mutate a passing date.
        self.protected = {day: rows for day, rows in current.items() if day not in errors}
        self.last = errors
        signature = json.dumps(errors, sort_keys=True)
        self.repeated = bool(errors and signature == self.signature)
        self.signature = signature
        LOG.warning(
            "stage=V21_CHECK trace=%s attempt=%s main=%s recovery=%s failed=%s repeated=%s",
            self.trace,
            self.attempt,
            len(current) - len(self.light),
            len(self.light),
            len(errors),
            self.repeated,
        )
        return current, errors

    def failure(self):
        return "Workout validation failed: " + json.dumps(self.last, separators=(",", ":"))
