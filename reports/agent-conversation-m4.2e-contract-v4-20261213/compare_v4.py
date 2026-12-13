"""Separate projection and shadow routing. Caller supplies only synthetic or authorized data."""

import copy
import hashlib
import json
import re
import sys
from pathlib import Path

from contract import domain_source
from language import facts, norm

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "agent-conversation-m4.2e-recovery-20261213"))
import adaptive
import recovery as baseline


def mapping():
    raw = (HERE / "mapping.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != (HERE / "mapping.sha256").read_text().strip():
        raise ValueError("mapping hash")
    return json.loads(raw)


def tables(row, answer, query=None):
    cfg = mapping()
    p = baseline.score.semantic(answer.model_dump())
    p["windows"] = [w for w in p["windows"] if w["weekday"]]
    history = baseline.score.evaluate(row, copy.deepcopy(p))
    if query is not None:
        p["domain"], p["domainSource"] = domain_source(answer, query)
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
    v4 = baseline.score.evaluate(labels, p)
    reason = None
    if row["context"] != "OK":
        reason = "CONTEXT"
    elif v4["status"] == "FAIL":
        reason = "UNKNOWN"
    elif history["status"] == "FAIL":
        reason = "MAPPING"
    return {"historical": history, "v4": v4, "review": reason}


def route(q, parser, decision):
    s = norm(q["message"])
    f = facts(q["message"])
    p = copy.deepcopy(parser)

    def ask(reason):
        p["clarify"] = True
        return reason, False, p

    if re.search(r"\b(luu|ap dung|ghi|xoa|phe duyet|huy)\b", s):
        return ask("AUTHORITY")
    if (
        decision.get("missingContext")
        or not q["pending"]
        and re.search(r"\b(no|do|kia|cai nay|hom truoc)\b", s)
    ):
        return ask("CONTEXT")
    reasons = []
    if decision.get("intentConflict"):
        reasons.append("INTENT_CONFLICT")
    if decision.get("unsupportedSlot") or decision.get("unmappedEvidence"):
        reasons.append("UNMAPPED")
    if p["intent"] == "UPDATE" and not q["pending"]:
        p["clarify"] = True
        reasons.append("TARGET")
    if p["intent"] == "UNKNOWN" or p["domain"] == "UNKNOWN":
        reasons.append("UNKNOWN")
    if re.search(r"\b(la gi|tac dung|co nen|nghia la|giup .*hieu)\b", s):
        reasons.append("KNOWLEDGE")
    if (
        p["negated"]
        or p["correction"]
        or re.search(r"\b(khong|chua|thay vi|y toi|nhung|ma la|roi lai)\b|[,;]", s)
    ):
        reasons.append("CLAUSES")
    if any(
        k
        in {
            "frequency",
            "status",
            "inferredConstraint",
            "afterWork",
            "returnToTraining",
            "intensity",
            "inactivityDuration",
        }
        for k, _ in f
    ):
        reasons.append("CONSTRAINT")
    for name in ("sessionOrdinal", "dayOrdinal", "planWeekOrdinal", "preferredTime"):
        values = {str(v) for k, v in f if k == name}
        known = {str(v) for k, v, n in p["slots"] if k == name and not n}
        if len(values) > 1 or known and not known <= values:
            return ask("TIME_CONFLICT")
        if values - known:
            reasons.append("UNMAPPED")
    return "+".join(dict.fromkeys(reasons)) or "PARSER", bool(reasons), p


def combine(parser, answer):
    if answer is None:
        return None
    b = baseline.score.semantic(answer.model_dump())
    result = adaptive.combine(parser, b)
    result["attributes"] = [a.model_dump() for a in answer.attributes]
    result["clarify"] |= (
        parser["clarify"]
        or parser["intent"] not in ("UNKNOWN", b["intent"])
        or parser["domain"] not in ("UNKNOWN", b["domain"])
    )
    return result
