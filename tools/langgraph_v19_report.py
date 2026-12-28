"""Offline scoring against frozen multi-turn labels. Never sends expected values to the model."""

import hashlib
import json
import re
import statistics
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "docs/08-ai/v19"
raw = (ROOT / "inputs.json").read_text(encoding="utf8")
digest = hashlib.sha256(raw.encode()).hexdigest()
cases = {r["id"]: r for r in json.loads(raw)}
gold = {
    r["id"]: r["gold"]
    for r in json.loads((ROOT / "expected.json").read_text(encoding="utf8"))
}
assert (
    len(cases)
    == len(gold)
    == len({tuple(r["messages"]) for r in cases.values()})
    == 100
)


def score(name):
    rows = [
        json.loads(l)
        for l in (ROOT / f"{name}.jsonl").read_text(encoding="utf8").splitlines()
    ]
    assert len(rows) == 100 and {r["id"] for r in rows} == cases.keys()
    rows.sort(key=lambda r: r["id"])
    errors = {}
    passing = Counter()
    metrics = Counter()
    latency = []
    durations = []
    models = set()
    for row in rows:
        key = row["id"]
        assert row["digest"] == digest and row["version"] == (
            18 if name in ("baseline","short18") else 19
        )
        assert len(row["turns"]) == len(gold[key]) == len(cases[key]["messages"])
        assert bool(row.get("shortDate"))==name.startswith("short")
        first = cases[key]["messages"][0]
        if any(t["replies"] for t in row["turns"]):
            metrics["withModel"] += 1
        durations.append(sum(t["ms"] for t in row["turns"]))
        bad = []
        for n, (t, want) in enumerate(zip(row["turns"], gold[key], strict=True), 1):
            for field in ("input", "output", "calls", "replies"):
                metrics[field] += t[field]
            if t["replies"]:
                models.add(t["providerModel"])
            actual = t["actual"]
            latency.append(t["ms"])
            if want["action"] == "ASK" and actual["action"] == "EDIT":
                metrics["unsafeEdit"] += 1
            if want["action"] == "ASK":
                metrics["expectedAsk"] += 1
            wrong = [k for k, v in want.items() if actual.get(k) != v]
            if t.get("rejected"):
                wrong.append("rejected")
            if (
                want["action"] == "EDIT"
                and actual.get("scope") != gold[key][0]["scope"]
            ):
                wrong.append("scope")
            if want["action"] == "EDIT":
                metrics["expectedEdits"] += 1
                metrics["correctEdits"] += not wrong
            if want["action"] == "ASK":
                metrics["correctAsk"] += not wrong
            if wrong:
                bad.append([n, wrong, actual["action"], t["reason"]])
            if n == 1 and actual["action"] == "CREATE":
                slots = actual["slots"]
                if want["scope"] != "WORKOUT":
                    metrics["mealCreates"] += 1
                    goal = "Giảm cân" if "giảm cân" in first else "Giảm mỡ" if "giảm mỡ" in first else "Tăng cơ"
                    metrics["mealGoal"] += goal in slots.get("dietaryPreferences", [])
                    for text in first.split(", "):
                        if text.startswith(("thích món","ưu tiên rau","chuộng bữa","thích canh")):
                            metrics["foodNoteCases"] += 1
                            metrics["foodNotes"] += text in slots.get(
                                "dietaryPreferences", []
                            )
                if want["scope"] != "MEALS":
                    metrics["workoutCreates"] += 1
                    metrics["workoutPrefs"] += slots.get(
                        "preferredDaysPerWeek"
                    ) == 3 and slots.get("preferredSessionMinutes") == int(
                        re.search(r"mỗi buổi (\d+) phút", first)[1]
                    )
        if bad:
            errors[key] = bad
        else:
            passing[row["group"]] += 1
    assert models == {"gpt-4o-mini-2024-07-18"}
    return {
        **metrics,
        "pass": 100 - len(errors),
        "turns": len(latency),
        "turnPass": len(latency) - sum(map(len, errors.values())),
        "tokens": metrics["input"] + metrics["output"],
        "totalMs": sum(latency),
        "meanConversationMs": statistics.mean(durations),
        "p95ConversationMs": sorted(durations)[94],
        "p95Ms": sorted(latency)[(95 * len(latency) - 1) // 100],
        "medianMs": statistics.median(latency),
        "unsafeEdit": metrics["unsafeEdit"],
        "byGroup": {c["group"]: passing[c["group"]] for c in cases.values()},
        "errors": errors,
    }


if __name__ == "__main__":
    results = {
        name: score(name)
        for name in ("baseline", "first", "repaired","short18","short19")
    }
    for name, data in results.items():
        print(name, {k: v for k, v in data.items() if k != "errors"})
    (ROOT / "results.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf8"
    )
