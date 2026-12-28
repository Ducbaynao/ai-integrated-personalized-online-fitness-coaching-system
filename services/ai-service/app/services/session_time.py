"""Session accounting in seconds. Only prescribed activities consume the budget."""

import os

WARM = "Trước bài đầu, khởi động 8 phút: đi bộ nhẹ 5 phút, vận động khớp nhẹ trong tầm thoải mái 3 phút."
COOL = "Sau bài cuối, thả lỏng 5 phút: đi bộ chậm 3 phút, thở đều 2 phút."


def enabled():
    return os.getenv("AI_AGENT_V221_ENABLED", "").lower() == "true"


def feasible(minutes, light):
    # Upper bound for six direct choices, 60 s per set, 120 s inter-set.
    sets = 18 if light else 20
    return minutes * 48 <= 780 + 300 + sets * 60 + (sets - 6) * 120


def active(minutes, safe):
    return safe and minutes >= 50 and enabled()


def cost(row):
    return (
        row["sets"] * row["count"] * (3 if row["kind"] == "REPS" else 1)
        + (row["sets"] - 1) * row["rest"]
    )


def timeline(rows, phases=False):
    elapsed = 480 if phases and rows else 0
    offsets = []
    for row in rows:
        if offsets:
            elapsed += 60
        # First slot is the session start. Its instructions begin with the warm-up.
        offsets.append(elapsed // 60 if offsets else 0)
        elapsed += cost(row)
    return offsets, elapsed + (300 if phases and rows else 0)


def design(dates, candidates, minutes):
    from app.services.training_v4 import timed_format

    fmt = timed_format(dates, candidates, minutes)
    # Model selects an approved upper dose. Solver may reduce sets, never extend rest.
    options = ["3x10r/90", "3x12r/105", "3x15r/90", "3x30s/90", "3x45s/90", "3x40s/105"]
    if minutes >= 60:
        options = ["3x12r/105", "3x15r/90", "3x45s/90", "3x40s/105", "3x10r/120"]
    if minutes >= 65:
        options = ["3x15r/120", "3x60s/120", "4x12r/120", "4x45s/120"]
    if minutes >= 73:
        options = ["4x15r/120", "4x45s/120", "4x60s/120"]
    if minutes < 25:
        options = (
            ["2x10r/45", "2x30s/45"]
            if minutes <= 15
            else (
                ["2x12r/60", "2x36s/60"]
                if minutes <= 18
                else (["2x15r/60", "2x45s/60"] if minutes <= 20 else ["3x10r/60", "3x30s/60"])
            )
        )
    for field in fmt["schema"]["properties"]["calendar"]["properties"].values():
        field["minItems"] = field["maxItems"] = 5 if minutes < 25 else 6
        field["items"]["enum"] = [
            f"{i}:{o}" for i in range(1, len(candidates) + 1) for o in options
        ]
    return fmt


def fit(rows, minutes, light):
    """Bounded knapsack over prescribed sets, without dropping movements."""
    if not 1 <= len(rows) <= 8:
        return rows
    cap = 18 if light else 20
    overhead = 780 + 60 * (len(rows) - 1)
    states = {(0, overhead): []}
    for row in rows:
        next_states = {}
        for (sets, seconds), plan in states.items():
            for n in range(min(row["sets"], 3 if light else 4), 1, -1):
                item = {**row, "sets": n}
                total = seconds + cost(item)
                if sets + n <= cap and total <= minutes * 60:
                    next_states.setdefault((sets + n, total), [*plan, item])
        states = next_states
    feasible = [k for k in states if k[1] >= minutes * 48]
    if not feasible:
        return rows
    return states[max(feasible, key=lambda k: (k[0], k[1]))]
