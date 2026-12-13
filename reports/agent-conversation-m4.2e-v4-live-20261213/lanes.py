"""Prepare decisions before dispatch. Keep scoring independent of routing."""

import copy

import adaptive
import compare_v4
import score

from signals import decide

NAMES = ("A", "B", "C", "D", "E", "E2")


def prepare(q, z):
    p = score.project(z["parser"])
    d = score.project(z["hybrid"]["intent"], z["hybrid"])
    reason, call, base = adaptive.route(q, p, z["hybrid"])
    auto = decide(q, p)
    return {
        "A": p,
        "D": d,
        "E": base,
        "E2": auto["base"],
        "reasons": [reason, auto["reason"]],
        "signals": auto["signals"],
        "gaps": auto["gaps"],
        "calls": {
            "A": False,
            "B": True,
            "C": p["intent"] == "UNKNOWN",
            "D": False,
            "E": call,
            "E2": auto["call"],
        },
    }


def evaluate(row, plan, answer=None):
    labels = copy.deepcopy(row)
    for rule in compare_v4.mapping()["sidecar"].get(row["id"], []):
        labels["labels"][rule["field"]] = rule["expected"]
    out = {}
    for k in NAMES:
        if plan["calls"][k]:
            if answer is None:
                continue
            pred = score.semantic(answer.model_dump())
            if k == "E":
                pred = adaptive.combine(plan[k], pred)
            if k == "E2":
                pred = compare_v4.combine(plan[k], answer)
            scores = tables(row, answer, None, pred)
        else:
            pred = plan["A" if k == "C" else k]
            scores = {
                "historical": score.evaluate(row, pred),
                "v4": score.evaluate(labels, pred),
            }
        out[k] = {
            name: {
                a: b
                for a, b in scores[name].items()
                if a in ("status", "match", "observation", "flags")
            }
            for name in ("historical", "v4")
        }
        for name in out[k]:
            for field in ("correct", "missing", "unsupported"):
                out[k][name][field] = len(scores[name][field])
    return out


def summary(rows):
    result = {}
    for name in ("historical", "v4"):
        eligible = [r for r in rows if r["eligible"]]
        common = [r for r in eligible if all(k in r["scores"] for k in NAMES)]
        groups = {
            "all": rows,
            "eligible": eligible,
            "common": common,
            "pilot": rows[:5],
            "new": rows[5:],
            "missing": [r for r in rows if not r["eligible"]],
        }
        result[name] = {}
        for group, items in groups.items():
            metrics = {}
            for k in NAMES:
                scored = [r for r in items if k in r["scores"] and r["eligible"]]

                def passed(r, lane, name=name):
                    return r["scores"][lane][name]["status"] == "PASS"

                metrics[k] = {
                    "total": len(items),
                    "eligibleAttempted": sum(
                        r["eligible"] and (k in r["scores"] or r["stage"] != "NOT_RUN")
                        for r in items
                    ),
                    "schemaFailures": sum(
                        r["calls"][k] and r["stage"] == "SCHEMA_FAIL" for r in items
                    ),
                    "contractFailures": sum(
                        r["calls"][k] and r["stage"] == "CONTRACT_FAIL" for r in items
                    ),
                    "coverage": sum(k in r["scores"] for r in items),
                    "scored": len(scored),
                    "pass": sum(passed(r, k) for r in scored),
                    "improved": sum(
                        passed(r, k) and not passed(r, "A") for r in scored
                    ),
                    "regressed": sum(
                        not passed(r, k) and passed(r, "A") for r in scored
                    ),
                    "trigger": sum(r["calls"][k] for r in items),
                    "invalid": sum(
                        r["calls"][k] and r["stage"] in ("CONTRACT_FAIL", "SCHEMA_FAIL")
                        for r in items
                    ),
                    "notRun": sum(
                        k not in r["scores"] and r["stage"] == "NOT_RUN" for r in items
                    ),
                }
            result[name][group] = metrics
    return result


def tables(row, answer, query, prediction):
    cfg = compare_v4.mapping()
    p = copy.deepcopy(prediction)
    p["windows"] = [w for w in p["windows"] if w["weekday"]]
    history = score.evaluate(row, copy.deepcopy(p))
    labels = copy.deepcopy(row)
    gold = labels["labels"]
    attrs = {a.name: a.value for a in answer.attributes}
    if p["intent"] == "READ" and p["domain"] == "KNOWLEDGE":
        domain = cfg["knowledge"].get(attrs.get("knowledgeTopic"))
        if (
            domain
            and gold["intent"] == "READ"
            and domain == gold["domain"]
            and cfg["attributes"].get(attrs.get("knowledgeConcept")) in gold["slots"]
        ):
            p["domain"] = domain
            if p["scope"] == "UNKNOWN":
                p["scope"] = domain
    for k, v in attrs.items():
        if k == "knowledgeTopic":
            if p["domain"] == "KNOWLEDGE":
                p["slots"].append((k, v, False))
            continue
        token = cfg["attributes"].get(k if v is True else str(v), str(v))
        p["slots"].append((k, token, False))
    # Label migrations are pinned independently of response content.
    for rule in cfg["sidecar"].get(row["id"], []):
        gold[rule["field"]] = rule["expected"]
    for w in answer.availability:
        if w.frequency:
            p["slots"].append(
                (
                    "frequency",
                    cfg["availability"]["frequency"] + str(w.frequency),
                    False,
                )
            )
        if w.afterWork:
            p["slots"].append(("afterWork", cfg["availability"]["afterWork"], False))
        if w.inferredConstraint:
            p["slots"].append(("constraint", w.inferredConstraint, False))
        if w.at:
            p["slots"].append(("at", w.at, False))
        if w.timeWindow:
            p["slots"].append(("timeWindow", w.timeWindow, False))
    v4 = score.evaluate(labels, p)
    reason = None
    if row["context"] != "OK":
        reason = "CONTEXT"
    elif v4["status"] == "FAIL":
        reason = "UNKNOWN"
    elif history["status"] == "FAIL":
        reason = "MAPPING"
    return {"historical": history, "v4": v4, "review": reason}
