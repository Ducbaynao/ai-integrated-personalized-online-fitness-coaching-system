"""Offline audit of the frozen benchmark, no provider access or environment required."""

import hashlib
import json
from collections import Counter
from dataclasses import asdict
from pathlib import Path
from statistics import median

from langgraph_v16_cases import cases, judge

OUT = Path(__file__).resolve().parents[1] / "docs/08-ai/v16"


def read(name):
    return json.loads((OUT / f"{name}.json").read_text(encoding="utf8"))


def save(name, value):
    (OUT / f"{name}.json").write_text(
        json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
    )


def audit(c, decision):
    errors = list(judge(c, decision))
    slots = decision.get("slots") or {}
    group = c.key.split("-")[0]
    if group in {"workout", "meals", "both", "safety", "missing"}:
        allowed = dict(c.expected.get("slots", {}))
        if "tại nhà" in c.body["message"]:
            allowed["trainingLocation"] = "HOME"
        if "tập gym" in c.body["message"]:
            allowed["trainingLocation"] = "GYM"
        if "không dụng cụ" in c.body["message"]:
            allowed.update(bodyweightOnly=True, allowBodyweight=True)
        if not all(slots.get(k) == v for k, v in allowed.items()):
            errors.append("missingOrWrongFact")
        for k, v in slots.items():
            if k in allowed or not v:
                continue
            if k == "foodRestrictions" and set(v) <= set(allowed.get("allergies", [])):
                continue
            errors.append("extra:" + k)
    return errors


def evaluate(name, manifest, digest):
    data = read(name)
    rows = {r["id"]: r for r in data["rows"]}
    assert len(data["rows"]) == len(rows) == len(manifest) == 100
    assert data["sha256"] == digest and set(rows) == set(manifest)
    strict = {}
    groups = Counter()
    for key, c in manifest.items():
        r = rows[key]
        assert r["ok"] == (not judge(c, r["actual"]))
        assert r["calls"] <= 2 and (not c.fault or r["injected"])
        assert r.get("providerModel") in ("gpt-4o-mini-2024-07-18", None)
        errors = audit(c, r["actual"])
        if errors:
            strict[key] = errors
        else:
            groups[r["group"]] += 1
    regular = [r for r in rows.values() if not r["fault"]]
    true_calls = [r for r in regular if r["calls"]]
    inp = sum(r["routeInput"] for r in rows.values())
    out = sum(r["routeOutput"] for r in rows.values())
    return {
        "original": data["summary"],
        "strictPassed": 100 - len(strict),
        "strictErrors": strict,
        "strictByGroup": groups,
        "normalPassed": sum(r["id"] not in strict for r in regular),
        "firstAttemptIncludingLocal": sum(
            r["id"] not in strict and r["calls"] <= 1 for r in regular
        ),
        "modelRoutedNormal": len(true_calls),
        "firstAttemptModelOnly": sum(
            r["id"] not in strict and r["calls"] == 1 for r in true_calls
        ),
        "local": sum(not r["calls"] for r in rows.values()),
        "routeInput": inp,
        "routeOutput": out,
        "estimatedRouteUSD": round((inp * 0.15 + out * 0.60) / 1e6, 5),
        "missingReplies": [k for k, r in rows.items() if not r["replies"]],
        "recovery": {k: r["actual"]["action"] for k, r in rows.items() if r["fault"]},
    }


def worker(name):
    rows = read(name)["rows"]
    assert len(rows) == len({r["id"] for r in rows}) == 45
    workers = [w for r in rows for w in r["workers"]]
    times = [
        r["routeMs"] + r["ms"] for r in rows if r["id"].startswith("both-") and r["ok"]
    ]
    return {
        "passed": sum(r["ok"] for r in rows),
        "errors": {
            r["id"]: [w["error"] for w in r["workers"] if w["error"]] or ["ROUTE"]
            for r in rows
            if not r["ok"]
        },
        "attempts": sum(w["usage"]["providerAttempts"] for w in workers),
        "unknownUsage": sum(not w["usage"]["tokensComplete"] for w in workers),
        "modelTasks": len(workers),
        "successfulBoth": len(times),
        "medianCombinedEstimateMs": median(times),
        "passingByGroup": Counter(r["id"].split("-")[0] for r in rows if r["ok"]),
    }


def main():
    suite = cases()
    body = [asdict(c) for c in suite]
    digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
    save("manifest", body)
    results = {
        n: evaluate(n, {c.key: c for c in suite}, digest)
        for n in ("baseline7", "baseline14", "baseline15", "v16-initial", "v16-final")
    }
    for phase in ("initial", "final"):
        name = "v16-" + phase
        if (OUT / ("workers16-" + phase + ".json")).is_file() and len(
            read("workers16-" + phase)["rows"]
        ) == 45:
            results[name]["workerExtension"] = worker("workers16-" + phase)
    save("comparison", results)
    save(
        "v16-evaluation",
        {
            "sha256": digest,
            "initial": results["v16-initial"],
            "final": results["v16-final"],
        },
    )
    for k, v in results.items():
        print(
            k,
            v["strictPassed"],
            v["normalPassed"],
            v["firstAttemptIncludingLocal"],
            v["modelRoutedNormal"],
            v["firstAttemptModelOnly"],
            v["estimatedRouteUSD"],
            v["strictByGroup"],
            v.get("workerExtension", {}),
        )


if __name__ == "__main__":
    main()
