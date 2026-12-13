"""Offline QA only. Never returns a workflow proposal."""

import json
import os
import re
import sys
from pathlib import Path
from typing import Literal, get_args

ROOT = Path(__file__).resolve().parents[2]
os.environ["AI_TEST_MODE"] = "true"
sys.path[:0] = [
    str(ROOT / "services/ai-service"),
    *(
        str(ROOT / "reports" / f"agent-conversation-m4.2e-{x}-20261213")
        for x in ("contract-v4", "v4-live")
    ),
]

import contract as old
from language import facts, norm
from schema_check import check_schema

VERSION = "cv13-v4.1"
TOPIC = {"MAINTENANCE_ENERGY": "NUTRITION", "PROTEIN": "NUTRITION"}
ALIASES = {
    "relativeStart": {
        "NEXT_WEEK": ["next week", "tuần tới", "tuần sau"],
        "LAST_WEEK": ["last week", "tuần trước"],
        "THIS_WEEK": ["this week", "tuần này"],
    },
    "workoutLocation": {
        "HOME": ["at home", "ở nhà", "tại nhà", "nhà"],
        "GYM": ["phòng gym", "phòng tập", "tại gym"],
    },
}
RULES = {k: "literal evidence" for k in get_args(old.SlotName)}
RULES.update({k: "|".join(v) for k, v in ALIASES.items()})
RULES.update(
    durationDays="days",
    sessionDurationMinutes="minutes",
    equipmentQuantity="count",
    equipmentWeight="kg",
    sessionsPerWeek="desired/week",
    preferredTime="HH:mm",
    preferredTimeWindow="MORNING|NOON|AFTERNOON|EVENING",
    equipment="DUMBBELL or literal",
    sessionOrdinal="session index",
    dayOrdinal="plan day index",
    startDate="explicit ISO date",
    portion="amount",
    portionUnit="literal unit",
)
PROMPT = (
    "QA only, no IDs or commands. Quote exact evidence. Use null for missing nullable fields. "
    "EXPLICIT copies text, NORMALIZED preserves meaning. Numeric slots are positive decimal strings. "
    + "; ".join(f"{k}={v}" for k, v in RULES.items() if v != "literal evidence")
    + ". Other slots copy literal evidence. No inferred dates. Do not use equipment storage as workout location. "
    "frequency is availability, not desired sessions. Weekday nullable, relativeWeek -1/0/1. "
    "Uncertain conflicts use INFERRED, UNKNOWN status and clarification. Preserve negation and correction. "
    "Use LIGHT intensity, returnToTraining true, inactivityDuration only with count/unit, planWeekOrdinal integer. "
    "READ KNOWLEDGE uses knowledgeTopic WORKOUT or NUTRITION. Concept to topic: "
    + json.dumps(TOPIC)
    + ". Require actionEvidence for explicitAction only. Ask for missing information, unknown intent/domain, uncertain facts or missing update target."
)


class Attribute41(old.Attribute):
    value: (
        Literal[
            "LIGHT",
            "NUTRITION",
            "WORKOUT",
            "MAINTENANCE_ENERGY",
            "PROTEIN",
            "UNKNOWN",
            "OTHER",
        ]
        | bool
        | int
        | old.Break
    )


class Answer41(old.Answer):
    version: Literal["cv13-v4.1"]
    attributes: list[Attribute41] = old.Field(max_length=12)


SCHEMA = Answer41.model_json_schema()
CHECK = check_schema(SCHEMA)
SAFE = (
    set(get_args(old.Analysis.model_fields["intent"].annotation))
    | set(get_args(old.Analysis.model_fields["domain"].annotation))
    | set(get_args(old.Slot.model_fields["scope"].annotation))
    | set(TOPIC)
    | {
        "LIGHT",
        "NUTRITION",
        "DUMBBELL",
        "AVAILABLE",
        "UNAVAILABLE",
        "OVERTIME",
        "MEETING",
        "TRAVEL",
        "LATE_RETURN",
        "MORNING",
        "NOON",
        "AFTERNOON",
        "EVENING",
    }
    | set(get_args(old.Weekday))
    | set(ALIASES["relativeStart"])
    | set(ALIASES["workoutLocation"])
)
GOOD = {"VALID", "NORMALIZED"}


def decode(raw):
    if not isinstance(raw, str) or len(raw.encode()) > 16384:
        raise old.Reject("STOP", "SIZE")
    try:
        obj = json.loads(
            raw, object_pairs_hook=old.unique, parse_constant=lambda _: int("reject")
        )
    except (ValueError, RecursionError):
        raise old.Reject("STOP", "JSON") from None
    if re.search(
        r'(?i)"(?:\w*ids?|tools?|commands?|mutation|function_call|save|apply|delete)"\s*:|sk-proj-|bearer ',
        json.dumps(obj),
    ):
        raise old.Reject("STOP", "AUTHORITY")
    if not isinstance(obj, dict) or obj.get("version") != VERSION:
        raise old.Reject("SCHEMA_FAIL", "VERSION")
    if re.search(
        r"(?i)[a-f0-9]{8}-[a-f0-9-]{27}|(?:draft|target|user|plan)[_ ]?id",
        json.dumps(obj),
    ):
        raise old.Reject("STOP", "AUTHORITY")
    try:
        return Answer41.model_validate(obj)
    except old.ValidationError as exc:
        raise old.Reject(
            "SCHEMA_FAIL", exc.errors(include_input=False)[0]["type"]
        ) from None


def canonical(k, v):
    for token, aliases in ALIASES.get(k, {}).items():
        if v.strip().casefold() in {s.casefold() for s in [token, *aliases]}:
            return token
    return None if k in ALIASES else v


def place(text, token):
    s = norm(text)
    expressed = set()
    for m in re.finditer(
        r"\b(?:tap(?: luyen)?|van dong) (?:o |tai )?(nha|phong gym|gym|phong tap)\b", s
    ):
        if not re.search(r"\b(khong|dung|khong muon) $", s[: m.start()]):
            expressed.add("HOME" if m[1] == "nha" else "GYM")
    if expressed:
        if token not in expressed:
            return "INVALID", "OTHER_LOCATION"
        return (
            ("VALID", "TRAINING_SITE")
            if len(expressed) == 1
            else ("AMBIGUOUS", "MULTIPLE_SITES")
        )
    if re.search(r"\bkhong (?:muon )?tap\b", s):
        return "INVALID", "NEGATED_SITE"
    return "INFERRED", "SITE_UNCONFIRMED"


def attribute(item):
    v = item.value
    if isinstance(v, old.Break):
        return (v.count, v.unit)
    return v


def record(path, k, v, source, expected, index=None, matched=None):
    return {
        "path": path,
        "name": k,
        "index": index,
        "type": type(v).__name__,
        "expectedType": {
            "returnToTraining": "bool",
            "frequency": "int",
            "afterWork": "bool",
            "relativeWeek": "int",
            "planWeekOrdinal": "int",
            "inactivityDuration": "count+unit",
        }.get(k, "bool" if expected == "bool" else "str"),
        "source": source,
        "expected": expected,
        "rule": k,
        "allowed": list(ALIASES.get(k, {})) or list(TOPIC)
        if k == "knowledgeConcept" or k in ALIASES
        else None,
        "rawEnum": v if isinstance(v, str) and v in SAFE else None,
        "canonical": None,
        "evidenceMatched": matched,
        "evidenceSource": "MESSAGE" if matched is not None else "SCHEMA",
        "status": "VALID",
        "reason": "EXACT",
        "normalized": False,
    }


def mark(d, status, reason):
    d.update(status=status, reason=reason)
    return d


def _inspect(raw, q):
    a = decode(raw)
    message = q.message
    rows = []
    values = {}

    def add(d, v):
        rows.append(d)
        values[d["path"]] = v
        if isinstance(v, str) and v in SAFE:
            d["canonical"] = v
        return d

    for k in (
        "intent",
        "domain",
        "scope",
        "negated",
        "correction",
        "requiresClarification",
        "explicitAction",
    ):
        v = getattr(a, k)
        d = add(record(k, k, v, "MODEL", "bool" if type(v) is bool else "enum"), v)
        if type(v) is bool:
            d["canonical"] = v
        if v == "UNKNOWN":
            mark(d, "AMBIGUOUS", "UNKNOWN")
        if k == "explicitAction" and (
            bool(a.actionEvidence) != v or v and a.actionEvidence not in message
        ):
            mark(d, "INVALID", "ACTION_EVIDENCE")
        if k == "intent" and a.domain == "KNOWLEDGE" and v != "READ":
            mark(d, "INVALID", "SEMANTIC_CONFLICT")

    def field(group, i, item, k, raw_value):
        path = f"{group}[{i}].{k}"
        evidence = item.evidence
        matched = bool(evidence.strip() and evidence in message)
        v = canonical(k, raw_value)
        d = add(
            record(
                path,
                k,
                raw_value,
                item.source,
                RULES.get(k, "typed evidence"),
                i,
                matched,
            ),
            v,
        )
        if isinstance(item, old.Value):
            d.update(negated=item.negated, correction=item.correction, scope=item.scope)
        if isinstance(raw_value, str) and not raw_value.strip():
            return mark(d, "MISSING", "EMPTY_VALUE")
        if k == "knowledgeTopic" and v == "UNKNOWN":
            return mark(d, "MISSING", "UNKNOWN_TOPIC")
        if not matched:
            return mark(d, "INVALID", "EVIDENCE_MISSING")
        if isinstance(item, old.Attribute) and item.source not in (
            "EXPLICIT",
            "NORMALIZED",
        ):
            return mark(d, "UNSUPPORTED", "SOURCE")
        if group != "slots" and all(
            re.search(
                r"\b(khong|chua|dung|khong phai|khong tap|khong muon) $",
                norm(message[: m.start()]) + " ",
            )
            for m in re.finditer(re.escape(evidence), message)
        ):
            return mark(d, "INVALID", "NEGATED_EVIDENCE")
        if v is None:
            return mark(
                d,
                "UNSUPPORTED",
                "UNKNOWN_VALUE"
                if raw_value.casefold() == "unknown"
                else "NORMALIZATION_FAIL",
            )
        d["normalized"] = v != raw_value
        ev = facts(evidence)
        if group == "availability":
            if k == "status" and v != "UNKNOWN" and item.inferredConstraint:
                return mark(d, "INVALID", "SEMANTIC_CONFLICT")
            if k == "status" and re.search(
                r"\b(ban|ranh)\b.*\b(nhung|con)\b.*\b(ban|ranh)\b", norm(evidence)
            ):
                return mark(d, "AMBIGUOUS", "SPLIT_CLAUSES")
            if k == "weekday" and re.search(
                r"\b(buoi|ngay|tuan) " + re.escape(norm(evidence)) + r"\b",
                norm(message),
            ):
                return mark(d, "INVALID", "ORDINAL_CONTEXT")
        if group == "slots":
            if k == "relativeStart":
                found = {x for key, x in ev if key == k}
                if not found:
                    return mark(d, "INVALID", "TIME_NOT_IN_EVIDENCE")
                if v not in found:
                    return mark(d, "INVALID", "TIME_CONTRADICTION")
                if len(found) > 1:
                    return mark(d, "AMBIGUOUS", "MULTIPLE_WEEKS")
            if k == "workoutLocation":
                if (k, v) not in ev and not (
                    v == "GYM" and re.search(r"\bgym\b", norm(evidence))
                ):
                    return mark(d, "INVALID", "LOCATION_EVIDENCE")
                state, reason = place(message, v)
                if state != "VALID":
                    return mark(d, state, reason)
            if k == "equipmentWeight" and not re.search(
                r"\bkg\b|\dkg\b", norm(evidence)
            ):
                return mark(d, "INVALID", "UNIT_KG")
            if k == "workoutLocation":
                if item.negated:
                    return mark(d, "AMBIGUOUS", "NEGATED_SITE")
            else:
                isolated = a.model_copy(
                    update={
                        "version": old.VERSION,
                        "intent": "UNKNOWN",
                        "domain": "UNKNOWN",
                        "scope": "UNKNOWN",
                        "slots": [
                            item.model_copy(
                                update={
                                    "value": v,
                                    "source": "NORMALIZED"
                                    if d["normalized"]
                                    else item.source,
                                }
                            )
                        ],
                        "attributes": [],
                        "availability": [],
                        "explicitAction": False,
                        "actionEvidence": None,
                        "correction": item.correction,
                        "negated": item.negated,
                        "requiresClarification": True,
                    }
                )
                try:
                    old.checked(isolated.model_dump_json(), q)
                except old.Reject as exc:
                    if exc.stage != "CONTRACT_FAIL":
                        raise
                    return mark(d, "INVALID", exc.code)
            if item.confidence < 0.5 or item.requiresClarification:
                return mark(d, "AMBIGUOUS", "LOW_CERTAINTY")
            if item.negated and not a.negated or item.correction and not a.correction:
                return mark(d, "INVALID", "SEMANTIC_CONFLICT")
        else:
            if k == "status" and v == "UNKNOWN":
                return mark(d, "AMBIGUOUS", "UNKNOWN_STATUS")
            if item.source not in ("EXPLICIT", "NORMALIZED", "INFERRED"):
                return mark(d, "UNSUPPORTED", "SOURCE")
            key = "preferredTime" if k == "at" else k
            if not any(n == key and type(val) is type(v) and val == v for n, val in ev):
                return mark(
                    d,
                    "UNSUPPORTED" if k == "knowledgeConcept" else "INVALID",
                    "UNSUPPORTED_CONCEPT"
                    if k == "knowledgeConcept"
                    else "EVIDENCE_MISMATCH",
                )
            if k.startswith("knowledge") and a.domain != "KNOWLEDGE":
                return mark(d, "INVALID", "SEMANTIC_CONFLICT")
            if k == "planWeekOrdinal" and not 1 <= v <= 53:
                return mark(d, "INVALID", "OUT_OF_RANGE")
            if item.source == "INFERRED" or k == "inferredConstraint":
                return mark(d, "INFERRED", "ASK_FIRST")
        if d["normalized"]:
            mark(d, "NORMALIZED", "ALIAS")
        return d

    for i, s in enumerate(a.slots):
        field("slots", i, s, s.name, s.value)
    for i, t in enumerate(a.attributes):
        field("attributes", i, t, t.name, attribute(t))
    for i, w in enumerate(a.availability):
        for k, v in w.model_dump(exclude={"source", "evidence"}).items():
            if v is not None:
                field("availability", i, w, k, v)
    for k in a.missingInformation:
        mark(
            add(record("missing." + k, k, None, "UNKNOWN", "required"), None),
            "MISSING",
            "MODEL_MISSING",
        )

    def select(name):
        return [d for d in rows if d["name"] == name and d["index"] is not None]

    for k in (
        "sessionOrdinal",
        "dayOrdinal",
        "sessionsPerWeek",
        "preferredTime",
        "relativeStart",
        "startDate",
        "workoutLocation",
        "knowledgeTopic",
        "knowledgeConcept",
        "durationDays",
    ):
        current = [d for d in select(k) if not d.get("negated") and d["status"] in GOOD]
        for d in current:
            if any(e is not d and e.get("scope") == d.get("scope") for e in current):
                mark(d, "INVALID", "SEMANTIC_CONFLICT")
    topics = select("knowledgeTopic")
    for concept in select("knowledgeConcept"):
        if concept["status"] not in GOOD:
            continue
        topic = TOPIC[concept["canonical"]]
        concept["dependency"] = "present" if topics else "absent"
        if not topics or all(values[t["path"]] == "UNKNOWN" for t in topics):
            derived = add(
                record(
                    "derived.knowledgeTopic", "knowledgeTopic", topic, "DERIVED", "enum"
                ),
                topic,
            )
            derived["evidenceSource"] = concept["path"]
            mark(derived, "DERIVED", "CONCEPT_TOPIC")
        elif any(t["canonical"] != topic for t in topics):
            for t in topics:
                mark(t, "INVALID", "SEMANTIC_CONFLICT")
            mark(concept, "INVALID", "SEMANTIC_CONFLICT")
    if select("relativeStart") and select("startDate"):
        for d in select("relativeStart") + select("startDate"):
            if d["status"] in GOOD:
                mark(d, "AMBIGUOUS", "BACKEND_DATE_RESOLVER")
    if a.explicitAction and (
        not a.actionEvidence
        or not re.search(
            r"\b(tao|lap|sua|doi|chuyen|muon|giup|them|bo|tiep tuc|cap nhat|cho)\b",
            norm(a.actionEvidence),
        )
        or re.search(
            r"\b(khong|dung) (?:muon )?(tao|lap|sua|doi|chuyen)\b", norm(message)
        )
    ):
        mark(rows[6], "INVALID", "UNSUPPORTED_ACTION")
    for i, w in enumerate(a.availability):
        ev = facts(w.evidence)
        for k, tag in [
            ("timeWindow", "timeWindow"),
            ("at", "preferredTime"),
            ("relativeWeek", "relativeWeek"),
        ]:
            if getattr(w, k) is None and any(n == tag for n, _ in ev):
                mark(
                    add(
                        record(
                            f"availability[{i}].{k}",
                            k,
                            None,
                            "UNKNOWN",
                            "typed evidence",
                            i,
                            w.evidence in message,
                        ),
                        None,
                    ),
                    "MISSING",
                    "LOST_WINDOW_DETAIL",
                )
    need = bool(
        a.intent == "UPDATE"
        and not q.pending
        or any(d["status"] not in GOOD | {"DERIVED"} for d in rows)
    )
    if need and not a.requiresClarification:
        mark(rows[5], "INVALID", "CLARIFICATION_REQUIRED")
    valid = [r for r in rows if r["status"] in GOOD]
    invalid = [r for r in rows if r["status"] in ("INVALID", "UNSUPPORTED", "MISSING")]
    uncertain = [r for r in rows if r["status"] in ("AMBIGUOUS", "INFERRED")]
    derived = [r for r in rows if r["status"] == "DERIVED"]
    violations = [d["reason"] for d in invalid + uncertain]
    return {
        "schemaValid": True,
        "semanticValid": not violations and not derived,
        "businessEligible": False,
        "validFields": valid,
        "invalidFields": invalid,
        "uncertainFields": uncertain,
        "derivedFields": derived,
        "violations": violations,
        "requiresClarification": a.requiresClarification or need,
        "counts": [len(g) for g in (valid, invalid, uncertain, derived)],
    }, values


def audit(raw, q):
    return _inspect(raw, q)[0]


def evaluate(raw, q, expected, *, context_ok=True):
    """Gold is consulted only after validation. No text or untrusted keys in result."""
    result, canonical_values = _inspect(raw, q)

    def identity(path):
        return re.sub(r"^(slots|attributes|derived)(?:\[\d+\])?\.", "", path)

    def score(include_alias, include_derived):
        hits = 0
        seen = set()
        for d in result["validFields"] + (
            result["derivedFields"] if include_derived else []
        ):
            if d["status"] == "NORMALIZED" and not include_alias:
                continue
            path = d["path"]
            v = canonical_values[path]
            for key, target in expected.items():
                if key in seen or identity(key) != identity(path):
                    continue
                if isinstance(target, dict):
                    if any(
                        d.get(k) != val for k, val in target.items() if k != "value"
                    ):
                        continue
                    target = target["value"]
                elif d.get("negated"):
                    continue
                if type(v) is type(target) and v == target:
                    hits += 1
                    seen.add(key)
                    break
        return {"hits": hits, "total": len(expected), "unmatched": len(expected) - hits}

    result["score"] = {
        "direct": score(False, False),
        "normalized": score(True, False),
        "withDerived": score(True, True),
    }
    reasons = result["violations"]
    result["stage"] = (
        "CONTEXT_INSUFFICIENT"
        if not context_ok
        else "SEMANTIC_CONFLICT"
        if "SEMANTIC_CONFLICT" in reasons
        else "PARTIAL"
        if reasons or result["derivedFields"]
        else "PASS"
        if result["score"]["normalized"]["unmatched"] == 0
        else "SEMANTIC_FIELD_FAIL"
    )
    return result


def offline_batch(cases):
    """No transport or credentials. Circuit breaker for structurally unusable samples."""
    failures = 0
    outcomes = []
    for raw, q, gold in cases:
        try:
            item = evaluate(raw, q, gold)
        except old.Reject as exc:
            if exc.stage != "SCHEMA_FAIL":
                raise
            item = {
                "stage": "SCHEMA_FAIL",
                "reason": exc.code,
                "schemaValid": False,
                "businessEligible": False,
            }
        outcomes.append(item)
        usable = any(
            d["index"] is not None or d["name"] in ("intent", "domain")
            for d in item.get("validFields", [])
        )
        failures = 0 if usable else failures + 1
        if failures >= 3:
            break
    return outcomes
