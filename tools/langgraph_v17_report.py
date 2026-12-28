"""Offline scoring of frozen runs. No requests or model credentials."""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
from statistics import median

from langgraph_v7_eval import Case, compare

ROOT = Path(__file__).resolve().parents[1] / "docs/08-ai/v17"


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf8"))


def sha(name):
    return hashlib.sha256((ROOT / name).read_text(encoding="utf8").encode()).hexdigest()


def grade(row, spec, label):
    expected = label["expected"]
    c = Case(row["id"], spec["body"], expected, spec["fault"])
    d = row["actual"]
    errors = compare(c, d)
    if c.fault and not row["injected"]:
        errors.append("fault not exercised")
    if d["action"] == "ASK" and not d.get("reply"):
        errors.append("empty reply")
    if d["action"] == "ASK":
        return errors
    if c.fault in ("timeout", "refusal") and d["action"] != "BLOCK":
        errors.append("did not stop")
    allowed = expected.get("slots", {})
    for key, v in d.get("slots", {}).items():
        if key in allowed or v == []:
            continue
        if key == "allowBodyweight" and allowed.get("bodyweightOnly") and v is True:
            continue
        if key == "foodRestrictions" and set(v) <= set(allowed.get("allergies", [])):
            continue
        errors.append("extra:" + key)
    if d.get("swap") or (d.get("operations") and "operations" not in expected):
        errors.append("unexpected edit")
    return errors


def stats(rows):
    lat = sorted(r["ms"] for r in rows)
    inp = sum(r["routeInput"] for r in rows)
    out = sum(r["routeOutput"] for r in rows)
    fault = [r for r in rows if r["fault"]]
    normal = [r for r in rows if not r["fault"]]
    return {
        "cases": len(rows),
        "passed": sum(r["ok"] for r in rows),
        "normal": len(normal),
        "firstPass": sum(r["ok"] and r["calls"] <= 1 for r in normal),
        "normalPassed": sum(r["ok"] for r in normal),
        "faultRecovered": sum(
            r["ok"] and r["actual"]["action"] == "CREATE" for r in fault
        ),
        "stopped": sum(r["ok"] and r["actual"]["action"] == "ASK" for r in fault),
        "local": sum(not r["calls"] for r in rows),
        "modelCalls": sum(r["calls"] for r in rows),
        "probes": sum(r.get("probeCalls", 0) for r in rows),
        "realCases": sum(bool(r["replies"]) for r in rows),
        "unmetered": sum(r["calls"] - r["routeReplies"] for r in rows),
        "inputTokens": inp,
        "outputTokens": out,
        "routeUSD": round((0.15 * inp + 0.60 * out) / 1e6, 6),
        "medianMs": median(lat),
        "p95Ms": lat[(95 * len(rows) - 1) // 100],
        "passedByGroup": Counter(r["group"] for r in rows if r["ok"]),
    }


def score(name):
    gold = read("gold.json")
    assert (
        sha("gold.json")
        == "3ea83673285fac9492fe6d37054ba4a8c2812cda5f1b45d1f910d54246a10a2b"
    )
    inputs = {x["id"]: x for x in read("inputs.json")}
    data = read(name + ".json")
    assert data["sha256"] == sha("inputs.json") and set(inputs) == set(gold)
    rows = data["rows"]
    assert len(rows) == len({r["id"] for r in rows}) == 100
    for r in rows:
        k = r["id"]
        assert r["fault"] == inputs[k]["fault"] and r["calls"] <= 2
        errors = grade(r, inputs[k], gold[k])
        r.update(group=gold[k]["group"], errors=errors, ok=not errors)
    data["summary"] = stats(rows)
    (ROOT / (name + "-scored.json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf8"
    )
    return data["summary"]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("names", nargs="+")
    for name in p.parse_args().names:
        print(name, score(name))
