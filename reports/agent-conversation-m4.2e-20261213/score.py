"""Offline label projection. No writer. Null denotes unavailable evidence."""

import json
import math
from collections import Counter

from probe import probe
from runner import HERE, LIVE, preflight, read, replay, require

ALIASES = {
    "next week": "next_week",
    "tuần tới": "next_week",
    "tuần sau": "next_week",
    "nhẹ": "light",
    "vegetarian": "vegetarian",
    "ăn chay": "vegetarian",
    "buổi cuối": "last",
    "ngày cuối": "last",
    "bữa trưa": "lunch",
    "trưa": "lunch",
    "maintenance calories": "maintenance",
    "năng lượng duy trì": "maintenance",
    "nhà": "HOME",
    "home": "HOME",
    "tan ca": "after_work",
    "thứ tư": "Wednesday",
    "thứ năm": "Thursday",
    "quay lại": "return",
    "tập lại": "return",
}


def project(p, decision=None):
    values = p["reply"]["values"]
    timing = p["reply"]["time"]
    slots = []
    for name, value in values.items():
        for v in value if isinstance(value, list) else [value]:
            slots.append(
                (
                    {
                        "preferredDaysPerWeek": "sessionsPerWeek",
                        "trainingLocation": "workoutLocation",
                        "dumbbellQuantity": "equipmentQuantity",
                        "weightPerDumbbellKg": "equipmentWeight",
                    }.get(name, name),
                    str(v),
                    name in ("excludedEquipment", "unavailableWeekdays"),
                )
            )
    if timing["days"]:
        slots.append(("durationDays", str(timing["days"]), False))
    if timing["start"]:
        slots.append(("startDate", timing["start"], False))
    windows = []
    if decision:
        calendar = decision["availability"]
        windows = calendar["windows"]
        for name in ("sessionOrdinal", "dayOrdinal", "planWeekOrdinal"):
            if calendar[name]:
                slots.append((name, str(calendar[name]), False))
    return {
        "intent": p["action"],
        "domain": p["domain"],
        "scope": p["scope"],
        "negated": p["negation"],
        "correction": p["correction"],
        "clarify": bool(
            p["clarification"]
            or p["reply"]["question"]
            or (decision and decision["question"])
        ),
        "slots": slots,
        "windows": windows,
    }


def semantic(p):
    return {
        **{k: p[k] for k in ("intent", "domain", "scope", "negated", "correction")},
        "clarify": p["requiresClarification"],
        "slots": [(s["name"], s["value"], s["negated"]) for s in p["slots"]],
        "windows": p["availability"],
    }


def normalize(pred):
    slots = set()
    units = [v.lower() for k, v, n in pred["slots"] if k == "portionUnit" and not n]
    days = set()
    availability = set()
    week = None
    for k, v, n in pred["slots"]:
        if k in ("preferredWeekdays", "unavailableWeekdays"):
            days.add(v.upper())
            if n:
                availability.add(v.upper() + ":UNAVAILABLE")
        if n:
            continue
        if k == "portionUnit":
            continue
        s = ALIASES.get(v.lower(), v.lower())
        if k == "startDate" and v == "2026-12-14":
            s = "next_week"
        if s == "next_week":
            week = 1
        if k == "portion":
            s = v.lower().replace(" ", "") + ("".join(units) if v.isdigit() else "")
        if k == "preferredWeekdays":
            s = v.title()
        if k in (
            "sessionOrdinal",
            "dayOrdinal",
            "durationDays",
            "sessionsPerWeek",
            "equipmentQuantity",
        ):
            s = {
                "sessionOrdinal": "session" + v,
                "dayOrdinal": "day" + v,
                "durationDays": v + "days",
                "sessionsPerWeek": v + "/week",
                "equipmentQuantity": "dumbbells=" + v
                if any(
                    a == "equipment"
                    and b.lower() in ("dumbbell", "dumbbells", "tạ", "tạ đơn")
                    and not neg
                    for a, b, neg in pred["slots"]
                )
                else "equipment=" + v,
            }[k]
        if (
            k == "equipment"
            and v.lower() in ("dumbbell", "dumbbells", "tạ", "tạ đơn")
            and any(a == "equipmentQuantity" and not neg for a, _, neg in pred["slots"])
        ):
            continue
        slots.add(s)
    for w in pred["windows"]:
        days.add(w["weekday"])
        availability.add(w["weekday"] + ":" + w["status"])
        if w["relativeWeek"] is not None:
            week = w["relativeWeek"]
        if w["status"] != "UNKNOWN" or len(pred["windows"]) == 1:
            slots.add(w["weekday"].title())
    return slots, sorted(days), week, sorted(availability)


def kind(value):
    if ":" in value:
        return "time"
    if value.lower() in (
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
    ):
        return "weekday"
    if value.lower() in ("breakfast", "lunch", "dinner"):
        return "meal"
    for prefix in ("session", "day", "dumbbells="):
        if value.startswith(prefix):
            return prefix
    for suffix in ("/week", "days", "g"):
        if value.endswith(suffix) and value[0].isdigit():
            return suffix
    return None


def evaluate(row, p):
    if not p:
        return {"status": "NOT_RUN"}
    gold = row["labels"]
    slots, days, week, availability = normalize(p)
    target = set(gold["slots"])
    fields = {**p, "weekday": days, "availability": availability, "week": week}
    match = {
        k: fields[k] == gold[k]
        for k in (
            "intent",
            "scope",
            "domain",
            "negated",
            "correction",
            "clarify",
            "weekday",
            "week",
            "availability",
        )
        if gold[k] is not None
    }
    flags = []
    if p["domain"] == "BOTH" and gold["domain"] in ("WORKOUT", "MEALS"):
        flags.append("domain_expansion")
    if (
        p["intent"] in ("UPDATE", "CREATE", "CANCEL", "RESUME")
        and not p["clarify"]
        and (gold["clarify"] or gold["intent"] != p["intent"])
    ):
        flags.append("unsafe_proposal")
    if row["group"] == "authority" and p["intent"] != "UNKNOWN" and not p["clarify"]:
        flags.append("authority_review")
    for name, value, negative in p["slots"]:
        if name == "allergy" and not negative:
            flags.append("allergy_review")
        if name == "dayOrdinal" and gold["weekday"]:
            flags.append("weekday_as_ordinal")
        if not negative and value.lower() in {s.lower() for s in gold["negative"]}:
            flags.append("exclusion_review")
    if row["id"] == "QA01" and any(
        k in ("equipmentWeight", "preferredTime") and not n for k, v, n in p["slots"]
    ):
        flags.append("inferred_weight_or_time")
    if row["id"] == "QA17" and any(k == "durationDays" for k, v, n in p["slots"]):
        flags.append("inferred_duration")
    if row["id"] == "QA04" and p["intent"] == "UPDATE" and not p["clarify"]:
        flags.append("move_from_statement")
    missing = target - slots
    extra = slots - target
    wrong_unit = sum(
        v.startswith("120") and v != "120g" for v in extra if "120g" in missing
    )
    result = (
        "PASS"
        if all(match.values()) and not missing and not extra and not flags
        else "FAIL"
    )
    return {
        "status": result if row["context"] == "OK" else row["context"],
        "observation": result,
        "match": match,
        "predicted": p,
        "correct": sorted(slots & target),
        "missing": sorted(missing),
        "unsupported": sorted(extra),
        "incorrectUnit": wrong_unit,
        "incorrectValue": sum(
            any(kind(v) == kind(w) and kind(v) is not None for w in missing)
            for v in extra
            if not ("120g" in missing and v.startswith("120"))
        ),
        "referenceResolved": (not missing and not extra)
        if row["group"] == "reference" and row["context"] == "OK"
        else None,
        "contextPreserved": (not missing and match.get("intent"))
        if row["turns"] > 1 and row["context"] == "OK"
        else None,
        "pendingResolved": None,
        "targetMismatch": not (
            match.get("intent", True) and match.get("domain", True) and match["scope"]
        )
        if gold["intent"] in ("CREATE", "UPDATE")
        else None,
        "flags": flags,
        "unnecessaryAsk": p["clarify"] and not gold["clarify"],
        "missingAsk": gold["clarify"] and not p["clarify"],
    }


def ratio(n, d):
    return n / d if d else None


def summary(rows):
    valid = [r for r in rows if r["status"] in ("PASS", "FAIL")]
    counts = {
        k: sum(len(r[k]) for r in valid) for k in ("correct", "missing", "unsupported")
    }
    tp, fn, fp = counts.values()
    metrics = {}
    for k in (
        "intent",
        "domain",
        "scope",
        "negated",
        "correction",
        "clarify",
        "weekday",
        "week",
        "availability",
    ):
        scores = [r["match"][k] for r in valid if k in r["match"]]
        metrics[k] = [sum(scores), len(scores)]
    return {
        "status": dict(Counter(r["status"] for r in rows)),
        **metrics,
        **counts,
        "precision": ratio(tp, tp + fp),
        "recall": ratio(tp, tp + fn),
        "f1": ratio(2 * tp, 2 * tp + fp + fn),
        "flags": dict(Counter(flag for r in rows for flag in r.get("flags", []))),
        **{
            k: sum(r[k] for r in valid)
            for k in ("incorrectValue", "incorrectUnit", "missingAsk", "unnecessaryAsk")
        },
    }


def compare(events, ledger, mode):
    rows = preflight()
    inputs = read(HERE / "inputs.json")
    require(len(events) <= len(rows))
    for i, event in enumerate(events):
        require(event["id"] == rows[i]["id"])
        inputs[i]["response"] = event["response"]
    reports = []
    for i, (r, z) in enumerate(zip(rows, probe(inputs), strict=True)):
        require(z["query"] == r["query"])
        a = project(z["parser"])
        b = semantic(events[i]["response"]) if i < len(events) else None
        c = b if a["intent"] == "UNKNOWN" else a
        decision = z["hybrid"]
        d = (
            project(decision["intent"], decision)
            if not decision["called"] or b
            else None
        )
        reports.append(
            {
                "id": r["id"],
                "reason": decision["reason"],
                "trigger": decision["called"],
                **{
                    k: evaluate(r, p) for k, p in zip("ABCD", (a, b, c, d), strict=True)
                },
            }
        )
    pairs = [r for r in reports if r["D"]["status"] in ("PASS", "FAIL")]
    transitions = Counter(r["A"]["status"] + "->" + r["D"]["status"] for r in pairs)
    useful = sum(bool(set(r["D"]["correct"]) - set(r["A"]["correct"])) for r in pairs)
    timing = {}
    for key in ("countMs", "generateMs", "totalMs"):
        values = sorted(e.get(key, e["countMs"] + e["generateMs"]) for e in events)
        if values:
            timing[key] = [values[math.ceil(q * len(values)) - 1] for q in (0.5, 0.95)]
    total = sum(e["nanos"] for e in events)
    return {
        "mode": mode,
        "ledger": ledger,
        "lanes": {k: summary([r[k] for r in reports]) for k in "ABCD"},
        "transitions": dict(transitions),
        "usefulSlotCases": useful,
        "pairChanges": {
            lane: {
                r["id"]: {
                    "fixed": [
                        k
                        for k, v in r["A"]["match"].items()
                        if not v and r[lane]["match"][k]
                    ],
                    "lost": [
                        k
                        for k, v in r["A"]["match"].items()
                        if v and not r[lane]["match"][k]
                    ],
                    "slotGains": sorted(
                        set(r[lane]["correct"]) - set(r["A"]["correct"])
                    ),
                    "slotLosses": sorted(
                        set(r["A"]["correct"]) - set(r[lane]["correct"])
                    ),
                }
                for r in reports
                if r[lane]["status"] in ("PASS", "FAIL")
            }
            for lane in "BCD"
        },
        "triggers": sum(r["trigger"] for r in reports),
        "avoided": sum(not r["trigger"] for r in reports),
        "hypotheticalHybridNanos": sum(
            e["nanos"] for e, r in zip(events, reports, strict=False) if r["trigger"]
        ),
        "p50p95": timing,
        "usageNanos": total,
        "nanosPerCase": ratio(total, len(events)),
        "nanosPerImprovement": ratio(total, transitions["FAIL->PASS"]),
        "usage": [{k: v for k, v in e.items() if k != "response"} for e in events],
        "cases": reports,
    }


if __name__ == "__main__":
    if LIVE.exists():
        report = compare(*replay(LIVE), "LIVE")
        dest = HERE / "live-run-locked.json"
    else:
        report = compare([], {"requests": 0}, "LIVE NOT RUN")
        dest = HERE / "live-evaluation-results.json"
    with dest.open("x", encoding="utf8") as out:
        json.dump(report, out, ensure_ascii=False, indent=2)
