"""Offline replay checks for the two Expo Go runs. Run after exporting their revisions."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "docs/08-ai/v18"


def check(run, start):
    rows = json.loads((ROOT / f"{run}.json").read_text())
    chain = rows[start : start + 7]
    base, move, dinner, repeat, undo, show, ask = chain
    day = "2027-02-10"
    assert len(base["workouts"]) == 3 and sum(map(len, base["meals"].values())) == 21
    assert all(r["nonTimeDigest"] == base["nonTimeDigest"] for r in chain[:5])
    assert move["meals"] == base["meals"]

    def offsets(times):
        return [int(t[:2]) * 60 + int(t[3:]) for t in times]

    before = offsets(base["workouts"][day][1])
    assert offsets(move["workouts"][day][1]) == [t - before[0] + 1050 for t in before]
    assert all(
        move["workouts"][k] == v for k, v in base["workouts"].items() if k != day
    )
    for row, clock in [(dinner, "20:15"), (repeat, "20:45")]:
        assert row["workouts"] == move["workouts"]
        assert row["meals"] == {
            **base["meals"],
            day: {**base["meals"][day], "DINNER": clock},
        }
    assert undo["daysDigest"] == dinner["daysDigest"]
    assert show["revision"] is None and show["result"] == "PROPOSAL_DRAFT"
    assert ask["revision"] is None and ask["result"] == "CLARIFICATION_REQUIRED"
    return {
        "turns": start + 7,
        "createMs": sum(r["ms"] for r in rows[: start + 1]),
        "editMs": sum(r["ms"] for r in chain[1:4]),
        "totalMs": sum(r["ms"] for r in rows[: start + 7]),
        "tokens": sum(
            (r["input"] or 0) + (r["output"] or 0) for r in rows[: start + 7]
        ),
    }


if __name__ == "__main__":
    print("V17", check("998c8bdf-8fed-43de-8d7e-410ab38a911b", 1))
    print("V18", check("08d267a6-6e88-4c8d-8b7f-d339c3642714", 0))
