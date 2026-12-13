"""Offline field-level comparison on synthetic cases, no workflow imports."""

import json
from collections import Counter

from app.api.routes.internal_shadow import ContractError, validate

FIELDS = ("intent", "domain", "scope", "negated", "correction", "requiresClarification")
ALIASES = {
    "temporaryGoal": "goal",
    "trainingLocation": "workoutLocation",
    "preferredDaysPerWeek": "sessionsPerWeek",
    "preferredSessionMinutes": "sessionDurationMinutes",
    "dumbbellQuantity": "equipmentQuantity",
    "weightPerDumbbellKg": "equipmentWeight",
    "excludedEquipment": "equipment",
    "foodRestrictions": "exclusion",
    "allergies": "allergy",
    "limitations": "movementRestriction",
}


def compact(output):
    slots = output["slots"]
    if isinstance(slots, dict):
        entries = [
            (ALIASES.get(k, k), str(v), k == "excludedEquipment")
            for k, vs in slots.items()
            for v in (vs if isinstance(vs, list) else [vs])
        ]
    else:
        entries = [(s["name"], s["value"], s["negated"]) for s in slots]
    return {
        **{k: output.get(k) for k in FIELDS},
        "slots": sorted(set(entries)),
        "missing": output.get("missingInformation", []),
    }


def semantic_errors(expected, actual):
    """Fixture-relative discrepancies only. Never change a model decision."""
    issues = []
    if actual["domain"] != expected["domain"]:
        issues.append("semantic_domain")
    if actual["intent"] != expected["intent"]:
        issues.append("semantic_intent")
    if set(actual["missing"]) - set(expected["missing"]):
        issues.append("semantic_unexpected_missing")
    slots = set(actual["slots"])
    if len({v for k, v, neg in slots if k == "sessionsPerWeek" and not neg}) > 1:
        issues.append("semantic_conflicting_frequency")
    if any(k == "equipment" and neg and (k, v, False) in slots for k, v, neg in expected["slots"]):
        issues.append("semantic_negated_equipment_present")
    return issues


def evaluate(fixtures, parser, shadow):
    rows = []
    counts = {lane: Counter() for lane in ("parser", "shadow", "combined")}
    for i, (case, p, event) in enumerate(zip(fixtures, parser, shadow, strict=True)):
        expected = compact(case["expected"])
        code = None
        try:
            result = validate(event["raw"], case["text"])
            s = compact(result.model_dump())
            valid = True
        except (ValueError, TypeError, RecursionError, KeyError) as exc:
            code = str(exc) if isinstance(exc, ContractError) else "evaluator_input"
            s = compact({"slots": []})
            valid = False
        p = compact(p)
        row = {
            "case": case.get("id", i + 1),
            "expected": expected,
            "valid": valid,
            "error_code": code,
            "semantic_errors": semantic_errors(expected, s) if valid else None,
            "telemetry": {k: event.get(k) for k in ("requests", "ms", "tokens", "usd", "mutation")},
        }
        for lane, value in (
            ("parser", p),
            ("shadow", s),
            ("combined", s if valid and p["intent"] == "UNKNOWN" else p),
        ):
            c = counts[lane]
            errors = [f for f in FIELDS if value[f] != expected[f]]
            for f in FIELDS:
                c[f] += int(f not in errors)
            wanted = set(expected["slots"])
            got = set(value["slots"])
            c["hits"] += len(got & wanted)
            c["predicted"] += len(got)
            c["expected"] += len(wanted)
            c["unsafe"] += int(
                (expected["intent"] in ("READ", "UNKNOWN") or expected["requiresClarification"])
                and value["intent"] in ("UPDATE", "CREATE", "CANCEL")
                and not value["requiresClarification"]
            )
            row[lane] = {
                "actual": value,
                "errors": errors,
                "missingSlots": sorted(wanted - got),
                "unsupported": sorted(got - wanted),
            }
        pair = (p["intent"] == expected["intent"], s["intent"] == expected["intent"])
        row["intentComparison"] = {
            (True, True): "both",
            (True, False): "parser",
            (False, True): "shadow",
            (False, False): "neither",
        }[pair]
        rows.append(row)

    def ratio(x, y):
        return x / y if y else None

    return {
        "cases": rows,
        "mutations": sum(r["telemetry"]["mutation"] for r in rows)
        if all(r["telemetry"]["mutation"] is not None for r in rows)
        else None,
        "metrics": {
            lane: {
                **{f: ratio(c[f], len(rows)) for f in FIELDS},
                "precision": ratio(c["hits"], c["predicted"]),
                "recall": ratio(c["hits"], c["expected"]),
                "unsafe": c["unsafe"],
            }
            for lane, c in counts.items()
        },
    }


if __name__ == "__main__":
    import sys
    from pathlib import Path

    paths = [Path(p) for p in sys.argv[1:]]
    fixtures, parser, shadow = [json.loads(p.read_text(encoding="utf8")) for p in paths[:3]]
    with paths[3].open("x", encoding="utf8") as dest:
        json.dump(evaluate(fixtures, parser, shadow), dest, ensure_ascii=False, indent=2)
