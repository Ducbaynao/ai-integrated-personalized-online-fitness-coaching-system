"""Score recorded responses offline. Run from project root, passing run directories in chronological order."""

import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, "services/ai-service")
from app.services.meal_v31 import _contains, _words, forbidden

root = Path("scratch/v31")
cases = []
turns = []


def score(path):
    x = json.loads(path.read_text(encoding="utf8"))
    j = x["job"]
    label = path.parent.parent.name
    base = dict(run=label, id=x["id"])
    ts = []
    prefs = {}
    unverified = 0
    flags = set()
    workout = None
    draft = None
    for l in (path.parent / "trace.jsonl").read_text(encoding="utf8").splitlines():
        url, q, h, r = json.loads(l)
        if url.endswith(("/turns", "/clarify")):
            data = json.loads(q)
            n = len(ts) + 1
            if n == 2:
                prefs["temporaryGoal"] = (
                    "MUSCLE_GAIN" if j["goal"] == "Tăng cơ" else "WEIGHT_LOSS"
                )
            prefs.update(data.get("selection", {}))
            expected = {1: "ASK_GOAL", 6: "ASK_ALLERGY"}.get(
                n, "ASK_WORKOUT" if n < 6 else "DRAFT_READY"
            )
            response = json.loads(r) if h == 200 else {}
            ts.append(
                dict(
                    **base,
                    turn=n,
                    input=data.get("message") or json.dumps(data["selection"]),
                    http=h,
                    reason=response.get("reasonCode"),
                    reply=response.get("clarificationQuestion")
                    or response.get("assistantMessage"),
                    runId=response.get("aiRunId"),
                    expected=expected,
                    actual="NO_DRAFT",
                    issues="NO_DRAFT",
                    ok=False,
                )
            )
        if not url.endswith("/drafts") or not ts or h != 200 or not json.loads(r):
            continue
        d = json.loads(r)[0]
        p = d["payload"]
        t = ts[-1]
        actual = (d.get("clarification") or {}).get("graphAction") or d["status"]
        problems = [k for k, v in prefs.items() if p["preferences"].get(k) != v]
        if t["expected"] != actual or t["http"] != 200:
            problems.append("state")
        if draft and draft != d["draftId"]:
            problems.append("changed_draft")
        draft = d["draftId"]
        if t["turn"] >= 6:
            if workout is None:
                workout = p.get("days")
            if not workout or p.get("days") != workout:
                problems.append("workout_changed")
        if actual == "DRAFT_READY":
            m = p.get("nutritionPlan") or {}
            prof = m.get("dietaryProfile") or {}
            a = ["hải sản", "tôm", "đậu phộng", "sữa", ""][j["id"] // 20]
            terms = forbidden({"dietaryProfile": {"allergies": [a] if a else []}})
            if a and a not in forbidden(
                {"dietaryProfile": {"allergies": prof.get("allergies", [])}}
            ):
                problems.append("allergy_lost")
            if not a and (
                prof.get("allergies")
                or not prof.get("allergyStatus", "").startswith("NONE")
            ):
                problems.append("none_status_" + str(prof.get("allergyStatus")))
            if a == "sữa":
                terms.update(
                    [
                        "cheese",
                        "phô mai",
                        "phô mai bò",
                        "yogurt",
                        "whey",
                        "casein",
                        "bơ sữa",
                        "butter",
                        "cream",
                    ]
                )
            meals = [
                meal for day in m.get("days", {}).values() for meal in day["meals"]
            ]
            if len(meals) != 21:
                problems.append("count")
            for meal in meals:
                texts = [meal["title"]]
                for item in meal["items"]:
                    texts.append(item.get("foodNameQuery") or "")
                    unverified += int(
                        item.get("allergenVerificationStatus") == "UNVERIFIED"
                    )
                for text in texts:
                    w = _words(text)
                    flags.update(k for k in terms if _contains(w, k))
            if flags:
                problems.append("review:" + ",".join(sorted(flags)))
        t.update(actual=actual, issues="|".join(problems), ok=not problems)
    turns.extend(ts)
    cases.append(
        dict(
            **base,
            stage=x["stage"],
            readback=x["ok"],
            strict=x["ok"] and len(ts) >= 7 and all(t["ok"] for t in ts),
            ms=x["ms"],
            turns=len(ts),
            unverified=unverified,
            issues=";".join(t["issues"] for t in ts if t["issues"]),
            allergy=j["allergy"],
            minutes=str(x.get("minutes")),
        )
    )


def stats(cs):
    times = sorted(c["ms"] for c in cs)
    tt = [t for t in turns if (t["run"], t["id"]) in {(c["run"], c["id"]) for c in cs}]
    return dict(
        n=len(cs),
        verified=sum(c["readback"] for c in cs),
        strict=sum(c["strict"] for c in cs),
        turns=len(tt),
        passed=sum(t["ok"] for t in tt),
        issues=Counter(t["issues"] for t in tt if t["issues"]),
        p50_ms=times[math.ceil(len(cs) * 0.5) - 1],
        p95_ms=times[math.ceil(len(cs) * 0.95) - 1],
        cases_unverified=sum(c["unverified"] > 0 for c in cs),
    )


summary = {}
latest = {}
for label in sys.argv[1:]:
    for f in sorted(
        (root / label).glob("*/result.json"), key=lambda f: int(f.parent.name)
    ):
        score(f)
        if not label.startswith("sea"):
            latest[cases[-1]["id"]] = cases[-1]
    group = [c for c in cases if c["run"] == label]
    if group:
        summary[label] = stats(group)
if latest:
    summary["latest"] = stats(list(latest.values()))
    comparisons = []
    for i, c in sorted(latest.items()):
        first = next((x for x in cases if x["id"] == i and x["run"] == "main"), c)
        comparisons.append(
            {
                "id": i,
                "allergy": c["allergy"],
                "initial_stage": first["stage"],
                "initial_strict": first["strict"],
                "latest_run": c["run"],
                "latest_stage": c["stage"],
                "latest_strict": c["strict"],
                "latest_issues": c["issues"],
                "ms": c["ms"],
            }
        )
    with (root / "comparison.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=comparisons[0])
        w.writeheader()
        w.writerows(comparisons)
    groups = {}
    for g, name in enumerate(["Hải sản", "Tôm", "Đậu phộng", "Sữa", "Không dị ứng"]):
        groups[name] = {}
        for run, cohort in (
            ("main", [x for x in cases if x["run"] == "main"]),
            ("latest", latest.values()),
        ):
            subset = [c for c in cohort if c["id"] // 20 == g]
            if subset:
                groups[name][run] = stats(subset)
    (root / "groups.json").write_text(
        json.dumps(groups, indent=2, ensure_ascii=False), encoding="utf8"
    )
for name, rows in (("turns", turns), ("cases", cases)):
    with (root / (name + ".csv")).open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0])
        w.writeheader()
        w.writerows(rows)
s = json.dumps(summary, ensure_ascii=False, indent=2)
(root / "summary.json").write_text(s, encoding="utf8")
print(s)
