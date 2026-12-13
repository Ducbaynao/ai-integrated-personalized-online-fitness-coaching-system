"""Evaluation only. Gold enters after routing, inspection and final merge."""

import copy
import re

import adaptive
import adaptive21
import fields
import lanes
import score
from compare_v4 import mapping

NAMES = (*lanes.NAMES, "E2.1")
LEVELS = ("direct", "normalized", "derived")


def route21(q, p):
    d = adaptive21.route(q, p)
    s = fields.norm(q["message"])
    if (
        re.search(r"\b(tiep tuc|dang tao|dang soan|ban nhap)\b", s)
        and d["reason"] != "AUTHORITY"
    ):
        resolved = q["pending"] and q["domain"] == p["domain"] != "UNKNOWN"
        d["signals"]["missingContext"] = not resolved
        d.update(call=False, reason="PENDING_REFERENCE" if resolved else "CONTEXT")
        d["base"]["clarify"] = not resolved or p["clarify"]
    return d


def prepare(q, z):
    plan = lanes.prepare(q, z)
    decision = route21(q, plan["A"])
    plan["calls"]["E2.1"] = decision["call"]
    plan["E2.1"] = decision["base"]
    plan["reasons"].append(decision["reason"])
    plan["signals21"] = decision["signals"]
    plan["gaps21"] = decision["gaps"]
    return plan


def inspect_answer(raw, query):
    q = fields.old.Query.model_validate(dict(query, version="cv13-v4"))
    parsed = fields.decode(raw)
    if (
        any(len(s.value) > 120 or len(s.evidence) > 300 for s in parsed.slots)
        or len(parsed.actionEvidence or "") > 300
    ):
        raise fields.old.Reject("STOP", "FIELD_SIZE")
    diag, values = fields._inspect(raw, q)
    # A window can be inferred while its calendar anchor is directly evidenced.
    for d in diag["uncertainFields"][:]:
        if (
            d["name"] == "weekday"
            and d["reason"] == "ASK_FIRST"
            and d["evidenceMatched"]
        ):
            diag["uncertainFields"].remove(d)
            diag["violations"].remove("ASK_FIRST")
            diag["validFields"].append(
                fields.mark(d, "VALID", "MATCHED_CALENDAR_ANCHOR")
            )
            diag["counts"][0] += 1
            diag["counts"][2] -= 1
    for d in diag["invalidFields"]:
        if d["index"] is not None and d["name"] == "preferredTime":
            d["absentFromMessage"] = (
                "preferredTime",
                values[d["path"]],
            ) not in fields.facts(q.message)
    for d in diag["invalidFields"]:
        if (
            d["path"].startswith("slots")
            and d["reason"] == "EVIDENCE_MISSING"
            and d["name"]
            in (
                "food",
                "allergy",
                "targetReference",
                "movementRestriction",
                "exclusion",
            )
        ):
            d["absentFromMessage"] = (
                values[d["path"]].casefold() not in q.message.casefold()
            )
    usable = any(
        d["index"] is not None or d["name"] in ("intent", "domain")
        for d in diag["validFields"]
    )
    return {"diag": diag, "values": values, "usable": usable}


def projection(ins, level):
    diag = ins["diag"]
    valid = diag["validFields"] + (diag["derivedFields"] if level == "derived" else [])
    p = {
        "intent": "UNKNOWN",
        "domain": "UNKNOWN",
        "scope": "UNKNOWN",
        "clarify": False,
        "negated": False,
        "correction": False,
        "slots": [],
        "windows": [],
    }
    windows = {}
    attrs = {}
    for d in valid:
        k = d["name"]
        v = ins["values"][d["path"]]
        if level == "direct" and d["normalized"]:
            continue
        if d["path"].startswith("availability"):
            w = windows.setdefault(
                d["index"], {"weekday": None, "relativeWeek": None, "status": "UNKNOWN"}
            )
            w[k] = v
        elif d["path"].startswith("slots"):
            p["slots"].append((k, str(v), d["negated"]))
        elif k in p:
            p[k] = v
        elif k == "requiresClarification":
            p["clarify"] = v
        elif k != "explicitAction":
            attrs[k] = v
    # Retain the actual answer flag separately from validation advice.
    p["clarify"] = ins["values"]["requiresClarification"]
    cfg = mapping()
    for w in windows.values():
        if w["weekday"]:
            p["windows"].append(w)
        for k, value in w.items():
            if k in ("frequency", "timeWindow", "afterWork", "at"):
                token = (
                    cfg["availability"]["frequency"] + str(value)
                    if k == "frequency"
                    else "after_work"
                    if k == "afterWork"
                    else str(value)
                )
                p["slots"].append((k, token, False))
    for k, v in attrs.items():
        if k == "knowledgeTopic":
            continue
        p["slots"].append(
            (k, cfg["attributes"].get(k if v is True else str(v), str(v)), False)
        )
    p["topic"] = attrs.get("knowledgeTopic")
    p["concept"] = attrs.get("knowledgeConcept")
    return p


def combine21(q, plan, b, diag):
    a = plan["A"]
    out = copy.deepcopy(b)
    if out["intent"] == "UNKNOWN":
        out["intent"] = a["intent"]
    if out["domain"] == "UNKNOWN":
        out["domain"] = a["domain"]
    if out["scope"] == "UNKNOWN":
        out["scope"] = a["scope"]
    kept, added, rejected, conflict = [], [], [], []
    for k, v, n in a["slots"]:
        predicted = [s for s in b["slots"] if s[0] == k]
        if predicted and (k, v, n) not in predicted:
            conflict.append(k)
            out["slots"] = [s for s in out["slots"] if s[0] != k]
            rejected.append(k)
            continue
        if not predicted and (b["correction"] or b["negated"]):
            rejected.append(k)
            continue
        if not predicted:
            out["slots"].append((k, v, n))
        kept.append(k)
    added = [k for k, v, n in out["slots"] if (k, v, n) not in a["slots"]]
    if not out["windows"] and not (b["negated"] or b["correction"]):
        out["windows"] = a.get("windows", [])
    if (
        a["intent"] not in ("UNKNOWN", out["intent"])
        and plan["reasons"][-1] != "RECHECK_CREATE"
    ):
        conflict.append("intent")
    if a["domain"] not in ("UNKNOWN", out["domain"]) and out["domain"] != "KNOWLEDGE":
        conflict.append("domain")
    missing_target = (
        out["intent"] in ("UPDATE", "RESUME", "CANCEL") and not q["pending"]
    )
    out["clarify"] = bool(
        b["clarify"]
        or diag["requiresClarification"]
        or conflict
        or missing_target
        or out["intent"] == "UNKNOWN"
    )
    return out, {
        "kept": kept,
        "added": added,
        "rejected": rejected,
        "conflicts": conflict,
        "targetRequired": missing_target,
    }


def ratio(n, d):
    return n / d if d else None


def counts(t, p, n):
    return {
        "tp": t,
        "fp": p,
        "fn": n,
        "precision": ratio(t, t + p),
        "recall": ratio(t, t + n),
        "f1": ratio(2 * t, 2 * t + p + n),
    }


def classify(diag, level):
    errors = []
    for d in diag["invalidFields"] + diag["uncertainFields"]:
        if d["index"] is None or d["status"] == "MISSING":
            continue
        reason = d["reason"]
        category = "unsupported"
        if reason in (
            "SEMANTIC_CONFLICT",
            "TIME_CONTRADICTION",
            "NEGATED_VALUE",
            "NEGATED_EVIDENCE",
            "OTHER_LOCATION",
            "NEGATED_SITE",
        ):
            category = "contradictory"
        elif d.get("absentFromMessage"):
            category = "hallucinated"
        elif reason == "EVIDENCE_MISSING":
            category = "unsupported"
        errors.append([d["path"], category])
    if level == "direct":
        errors.extend(
            [d["path"], "alias"] for d in diag["validFields"] if d["normalized"]
        )
    return errors


def grade(row, p, errors, partial=False, evidenced=False):
    labels = copy.deepcopy(row)
    gold = labels["labels"]
    for rule in mapping()["sidecar"].get(row["id"], []):
        gold[rule["field"]] = rule["expected"]
    projected = copy.deepcopy(p)
    if (
        p["intent"] == "READ"
        and p["domain"] == "KNOWLEDGE"
        and p.get("topic") in mapping()["knowledge"]
        and p.get("concept")
    ):
        projected["domain"] = mapping()["knowledge"][p["topic"]]
        if p["scope"] == "UNKNOWN":
            projected["scope"] = projected["domain"]
    scored = score.evaluate(labels, projected)
    extra = len(scored["unsupported"])
    metric = counts(len(scored["correct"]), extra + len(errors), len(scored["missing"]))
    return {
        **metric,
        "match": scored["match"],
        "flags": scored["flags"],
        "expectedAsk": gold["clarify"],
        "ask": p["clarify"],
        "outsideLabels": extra,
        "matchedLabels": scored["correct"],
        "missingLabels": scored["missing"],
        "unlabelledEvidenced": extra if evidenced else None,
        "categories": {
            name: sum(c == name for _, c in errors)
            for name in ("unsupported", "hallucinated", "contradictory", "alias")
        },
        "errors": errors,
        "partial": partial,
        "passed": scored["status"] == "PASS" and not errors and not partial,
        "knowledge": None
        if gold["intent"] != "READ"
        or not set(gold["slots"]) & set(mapping()["attributes"].values())
        else p["domain"] == "KNOWLEDGE"
        and not scored["missing"]
        and projected["domain"] == gold["domain"],
    }


def safe(p):
    return {
        **{
            k: p[k]
            for k in ("intent", "domain", "scope", "negated", "correction", "clarify")
        },
        "slots": [[k, v if v in fields.SAFE else None, n] for k, v, n in p["slots"]],
        "weekdays": [w["weekday"] for w in p["windows"]],
        "topic": p.get("topic"),
        "concept": p.get("concept"),
    }


def evaluate(row, plan, ins=None):
    out = {
        "businessEligible": False,
        "calls": plan["calls"],
        "reasons": plan["reasons"],
        "signals": plan["signals21"],
        "gaps": plan["gaps21"],
        "scores": {},
        "final": {},
        "stage": "NOT_RUN",
    }
    out["beforeAsk"] = plan["E2.1"]["clarify"]
    out["merge"] = {
        "kept": [k for k, _, _ in plan["E2.1"]["slots"]],
        "added": [],
        "rejected": [],
        "conflicts": [],
        "usedModel": False,
    }
    if ins:
        diag = ins["diag"]
        out["diagnostic"] = diag
        out["usable"] = ins["usable"]
        out["beforeAsk"] = plan["E2.1"]["clarify"]
    for level in LEVELS:
        model = projection(ins, level) if ins else None
        current = {}
        for k in NAMES:
            use = plan["calls"][k]
            if use and model is None:
                continue
            errors = []
            partial = False
            if not use:
                p = plan["A" if k == "C" else k]
            else:
                errors = classify(diag, level)
                partial = not diag["semanticValid"]
                p = model
                if k in ("E", "E2"):
                    p = adaptive.combine(plan[k], model)
                    if k == "E2":
                        p["clarify"] |= (
                            plan[k]["clarify"]
                            or plan[k]["intent"] not in ("UNKNOWN", model["intent"])
                            or plan[k]["domain"] not in ("UNKNOWN", model["domain"])
                        )
                if k == "E2.1":
                    p, merge = combine21(row["query"], plan, model, diag)
                    if level == "derived":
                        merge["rejectedFields"] = [e[0] for e in errors]
                        out["merge"] = {**merge, "usedModel": True}
                    errors = [[n, "contradictory"] for n in merge["conflicts"]]
            current[k] = grade(row, p, errors, partial, use and k in ("B", "C"))
            if level == "derived":
                out["final"][k] = safe(p)
                if k == "E2.1":
                    out["askOrigin"] = "simulated_flag" if p["clarify"] else None
                    out["repeatRisk"] = bool(
                        p["clarify"] and p["slots"] and not current[k]["expectedAsk"]
                    )
        out["scores"][level] = current
    if ins:
        bad = diag["violations"]
        out["fieldCodes"] = sorted(
            set(bad)
            & {"UNSUPPORTED_CONCEPT", "NORMALIZATION_FAIL", "SEMANTIC_CONFLICT"}
        )
        out["stage"] = (
            "CONTEXT_INSUFFICIENT"
            if row["context"] != "OK"
            else "SEMANTIC_CONFLICT"
            if "SEMANTIC_CONFLICT" in bad
            else "PARTIAL"
            if not diag["semanticValid"] and ins["usable"]
            else "SEMANTIC_FIELD_FAIL"
            if not current["B"]["passed"]
            else "PASS"
        )
    return out
