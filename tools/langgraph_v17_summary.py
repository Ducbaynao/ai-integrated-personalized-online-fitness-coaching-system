"""Reproduce the V17 aggregate and export an Excel-readable table from saved measurements."""

import csv
import json
from statistics import median

from langgraph_v17_report import ROOT, read, score

RUNS = ["v16-control", "v17-first", "v17-retest", "v17-final"]


def workers(rows):
    selected = [w for r in rows for w in r["workers"]]
    costs = [w["usage"] for w in selected]
    valid = [r for r in rows if r["ok"]]
    both = [r["routeMs"] + r["ms"] for r in valid if len(r["workers"]) == 2]
    inp = sum(c["inputTokens"] or 0 for c in costs)
    out = sum(c["outputTokens"] or 0 for c in costs)
    return {
        "cases": len(rows),
        "passed": len(valid),
        "tasks": len(selected),
        "attempts": sum(c["providerAttempts"] for c in costs),
        "unknown": sum(not c["tokensComplete"] for c in costs),
        "input": inp,
        "output": out,
        "workerUSD": round((0.15 * inp + 0.60 * out) / 1e6, 6),
        "combinedPassed": len(both),
        "medianCombinedMs": median(both) if both else None,
        "medianMealMs": median(
            [w["ms"] for w in selected if w["task"] == "MEALS"] or [0]
        ),
        "failures": {
            r["id"]: [w["error"] for w in r["workers"] if w["error"]] or ["ROUTE"]
            for r in rows
            if not r["ok"]
        },
    }


def main():
    summary = {}
    matrix = {}
    raw = {}
    for name in RUNS:
        summary[name] = score(name)
        rows = read(name + "-scored.json")["rows"]
        matrix[name] = {r["id"]: r for r in rows}
        if name == "v17-retest":
            continue
        data = read(name + "-workers.json")
        assert data["source"] == name + "-scored.json" and data["cleared"]
        raw[name] = {r["id"]: r for r in data["rows"]}
        assert len(raw[name]) == len(data["rows"]) == 45
        summary[name]["workers"] = workers(data["rows"])
    before, after = RUNS[0], RUNS[-1]
    common = sorted(
        k for k in raw[before] if raw[before][k]["ok"] and raw[after][k]["ok"]
    )
    paired = {}
    for name in (before, after):
        paired[name] = workers([raw[name][k] for k in common])
        route = [matrix[name][k] for k in common]
        paired[name]["routePlusWorkerUSD"] = round(
            paired[name]["workerUSD"]
            + sum(0.15 * r["routeInput"] + 0.6 * r["routeOutput"] for r in route) / 1e6,
            6,
        )
    summary["matchedSuccessfulPlans"] = paired
    for name in (before, after):
        print(name, summary[name])
    print("paired", paired)
    for filename, content in (
        ("comparison", summary),
        ("v17-evaluation", {k: summary[k] for k in RUNS[1:]}),
    ):
        (ROOT / (filename + ".json")).write_text(
            json.dumps(content, indent=2, ensure_ascii=False), encoding="utf8"
        )
    with (ROOT / "results.csv").open("w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f)
        out.writerow(
            ["id", "group", "message"]
            + [
                name + "_" + key
                for name in RUNS
                for key in ("ok", "ms", "calls", "errors", "worker")
            ]
        )
        for item in read("inputs.json"):
            k = item["id"]
            values = [k, matrix[before][k]["group"], item["body"]["message"]]
            for name in RUNS:
                r = matrix[name][k]
                values.extend(
                    [
                        r["ok"],
                        r["ms"],
                        r["calls"],
                        "|".join(r["errors"]),
                        raw.get(name, {}).get(k, {}).get("ok", ""),
                    ]
                )
            out.writerow(values)


if __name__ == "__main__":
    main()
