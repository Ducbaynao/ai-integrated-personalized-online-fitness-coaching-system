"""Score recorded responses offline. Run from project root, passing run directories in chronological order."""

import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, "services/ai-service")
from app.services.meal_v31 import _contains, _words, forbidden

root = Path("scratch/v33")
output = root / "resumed" if "baseretry" in sys.argv else root
output.mkdir(exist_ok=True)
cases = []
turns = []


def score(path):
    x = json.loads(path.read_text(encoding="utf8"))
    j = x["job"]
    label = path.parent.parent.name
    base = dict(run=label, id=x["id"])
    ts = []
    checks = iter(x.get("checks", []))
    prepared = False
    current = None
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
                prefs["temporaryGoal"] = "MUSCLE_GAIN" if j["goal"] == "Tăng cơ" else "WEIGHT_LOSS"
            prefs.update(data.get("selection", {}))
            expected = {1: "ASK_GOAL", 6: "ASK_ALLERGY"}.get(
                n, "ASK_WORKOUT" if n < 6 else "DRAFT_READY"
            )
            current = next(checks, None) if prepared else None
            if current:
                expected = current["expected"]
            response = json.loads(r) if h == 200 else {}
            ts.append(
                dict(
                    **base,
                    turn=n,
                    input=data.get("message") or json.dumps(data["selection"]),
                    http=h,
                    reason=response.get("reasonCode"),
                    reply=response.get("clarificationQuestion") or response.get("assistantMessage"),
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
        if current:
            actual = current["expected"] if current["ok"] else "REJECTED"
            if current["text"] != t["input"]:
                problems.append("mismatched_turn")
            if current["expected"] == "choose" and label != "main":
                if "?" not in current["reply"] or "đồng ý" in current["reply"].lower():
                    problems.append("premature_confirmation")
                if len(ts) > 1 and ts[-2]["expected"] == "choose" and ts[-2]["reply"] == t["reply"]:
                    problems.append("identical_question")
            if current["expected"] == "commit" and actual == "commit":
                for key, names in x["targets"].items():
                    for name in names:
                        added = [e for e in p["days"][key]["exercises"] if e["displayName"] == name]
                        if len(added) != 1 or not (
                            added[0].get("catalogVariationId")
                            or name == "Nhảy dây"
                            and added[0].get("confirmationState") == "USER_CONFIRMED_CUSTOM"
                        ):
                            problems.append("missing_exercise_id")
        if prepared and not current:
            problems.append("missing_check")
        if t["expected"] != actual or t["http"] != 200:
            problems.append("state")
        if draft and draft != d["draftId"]:
            problems.append("changed_draft")
        draft = d["draftId"]
        if t["turn"] >= 6 and t["expected"] != "commit":
            if workout is None:
                workout = p.get("days")
            if not workout or p.get("days") != workout:
                problems.append("workout_changed")
        if actual == "DRAFT_READY":
            m = p.get("nutritionPlan") or {}
            prof = m.get("dietaryProfile") or {}
            prepared = True
            a = "hải sản" if "hải sản" in j["allergy"] else ""
            terms = forbidden({"dietaryProfile": {"allergies": [a] if a else []}})
            if a and a not in forbidden(
                {"dietaryProfile": {"allergies": prof.get("allergies", [])}}
            ):
                problems.append("allergy_lost")
            if not a and (
                prof.get("allergies") or not prof.get("allergyStatus", "").startswith("NONE")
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
            meals = [meal for day in m.get("days", {}).values() for meal in day["meals"]]
            if len(meals) != 21:
                problems.append("count")
            for meal in meals:
                texts = [meal["title"]]
                for item in meal["items"]:
                    texts.append(item.get("foodNameQuery") or "")
                    unverified += int(item.get("allergenVerificationStatus") == "UNVERIFIED")
                for text in texts:
                    w = _words(text)
                    flags.update(k for k in terms if _contains(w, k))
            if flags:
                problems.append("review:" + ",".join(sorted(flags)))
        t.update(actual=actual, issues="|".join(problems), ok=not problems)
    for turn in ts:
        if not turn["ok"] and turn["actual"] == "NO_DRAFT" and turn["http"] != 200:
            turn["issues"] = "HTTP_" + str(turn["http"])
    # Independent readback check: a completed HTTP request alone cannot pass.
    if x["ok"]:
        months = {}
        for line in (path.parent / "trace.jsonl").read_text(encoding="utf8").splitlines():
            url, _, status, body = json.loads(line)
            if "/planner/months/" in url and status == 200:
                months[url.split("/")[-1]] = json.loads(body)
        for day, names in x["targets"].items():
            es = months[day[:7]]["days"][str(int(day[-2:]))]["exercises"]
            for name in names:
                rows = [r for r in es if r["name"] == name]
                assert len(rows) == 1 and int(rows[0]["sets"]) == 1
                assert (rows[0]["kind"], int(rows[0]["count"])) == (
                    ("seconds", 30) if name == "Nhảy dây" else ("reps", 8)
                )
    turns.extend(ts)
    cases.append(
        dict(
            **base,
            target=x.get("targets"),
            changed=any(t["expected"] == "commit" and t["ok"] for t in ts),
            branch=next((t["expected"] for t in ts if t["expected"] in ("preview", "confirm")), ""),
            stage=x["stage"],
            group=j["group"],
            last=x.get("checks", [{}])[-1].get("reply", "")
            if x.get("checks")
            else x.get("detail", ""),
            readback=x["ok"],
            strict=x["ok"] and len(ts) >= 9 and all(t["ok"] for t in ts),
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
        changes_saved=sum(c["readback"] and c["changed"] for c in cs),
        turns=len(tt),
        passed=sum(t["ok"] for t in tt),
        issues=Counter(t["issues"] for t in tt if t["issues"]),
        p50_ms=times[math.ceil(len(cs) * 0.5) - 1],
        p95_ms=times[math.ceil(len(cs) * 0.95) - 1],
        cases_unverified=sum(c["unverified"] > 0 for c in cs),
    )


summary = {}
versions = {"base": {}, "main": {}, "fixed": {}}
for label in sys.argv[1:]:
    for f in sorted((root / label).glob("*/result.json"), key=lambda path: int(path.parent.name)):
        score(f)
        v = "base" if label.startswith("base") else "main" if label == "main" else "fixed"
        if label in ("retry", "holdout"):
            v = "main"
        if label.startswith(("base", "main", "fixed", "retry", "holdout")):
            if label in ("retry", "main", "holdout"):
                versions["fixed"][cases[-1]["id"]] = cases[-1]
            versions[v][cases[-1]["id"]] = cases[-1]
    group = [c for c in cases if c["run"] == label]
    for part, subset in [
        ("dev", [c for c in group if c["id"] < 70]),
        ("holdout", [c for c in group if c["id"] >= 70]),
    ]:
        if subset:
            summary[label + "_" + part] = stats(subset)
    if group:
        summary[label] = stats(group)
groups = {}
for v, d in versions.items():
    if d:
        summary[v + "_latest"] = stats(list(d.values()))
        for split, subset in [
            ("dev", [c for i, c in d.items() if i < 70]),
            ("holdout", [c for i, c in d.items() if i >= 70]),
        ]:
            if subset:
                summary[v + "_latest_" + split] = stats(subset)
        groups[v] = {
            k: stats([c for c in d.values() if c["group"] == k])
            for k in set(c["group"] for c in d.values())
        }
comparison = []
for i in range(100):
    row = {"id": i}
    for name, d in versions.items():
        c = d.get(i, {})
        for key in ("run", "strict", "stage", "issues", "turns", "ms"):
            row[name + "_" + key] = c.get(key)
    comparison.append(row)
if output != root:
    for row in comparison:
        for field in list(row):
            if field.startswith("main_"):
                row[field.replace("main_", "v33_first_")] = row.pop(field)
            elif field.startswith("fixed_"):
                row[field.replace("fixed_", "v33_latest_")] = row.pop(field)
    groups["v33_first"] = groups.pop("main", {})
    groups["v33_latest"] = groups.pop("fixed", {})
for name, rows in (("turns", turns), ("cases", cases), ("comparison", comparison)):
    if not rows:
        continue
    with (output / (name + ".csv")).open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0])
        w.writeheader()
        w.writerows(rows)
for name, data in (("summary", summary), ("groups", groups)):
    (output / (name + ".json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf8"
    )
for label, s in summary.items():
    if label.endswith("_latest"):
        print(label, s)
