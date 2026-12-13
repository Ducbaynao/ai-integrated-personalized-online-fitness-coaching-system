"""Versioned preview DTO. The v1 confidence contract is not used on this route."""

import re
from typing import Literal, get_args

from pydantic import Field, ValidationError, field_validator, model_validator

from app.api.routes.context_qa import Atom, Key, Result, Snapshot, Strict
from app.qa.provider import PRIVATE, Proposal, active_domain
from app.qa.r2.normalize import ENUM, LIMITS, NATURAL, norm, witness
from app.rules.semantic_validation import PLURAL

VERSION = "cv13-r2"
FORBIDDEN = re.compile(
    r"(?i)\b(?:[0-9a-f]{8}-|[0-9a-f]{24,}|(?:[a-z]*id|token|uuid)\s*[:_=]|admin|authorization|bypass|grant_permission|role:|tool_call|system:)"
)
KEYS = set(get_args(Key))
LOCAL = {"SESSION", "EXERCISE", "DAY", "MEAL", "DISH", "FIRST_SESSION"}


class Snapshot2(Snapshot):
    confirmed: dict[Key | Literal["volumeMl", "portions"], list[str]]
    temporary: dict[Key | Literal["volumeMl", "portions"], list[str]]

    @field_validator("confirmed", "temporary")
    @classmethod
    def validate_memory(cls, items):
        for k, values in items.items():
            if len(values) > 16:
                raise ValueError("limit")
            for v in values:
                if FORBIDDEN.search(v) or PRIVATE.search(v):
                    raise ValueError("reference")
                check_value(k, v)
        return items


def check_value(key, value):
    if key not in NATURAL:
        from pydantic import TypeAdapter

        TypeAdapter(Atom).validate_python(value)
    elif not (
        1 <= len(value) <= 100
        and value[0].isalpha()
        and all(c.isalpha() or c.isdecimal() or c in " -'’()" for c in value)
    ):
        raise ValueError("natural")


class Fact2(Strict):
    name: Key | Literal["volumeMl", "portions"]
    value: str
    evidence: str = Field(min_length=1, max_length=300)
    origin: Literal["PROVIDER"]
    source: Literal["DIRECT", "NORMALIZED", "DERIVED"]
    confidence: None
    verified: Literal[True]
    negative: bool
    corrected: bool

    @model_validator(mode="after")
    def valid_value(self):
        check_value(self.name, self.value)
        return self


class Result2(Result):
    facts: list[Fact2] = Field(max_length=64)
    contract: Literal["cv13-r2"]
    decision: Literal["VALID", "PARTIAL"]
    executable: Literal[False]


def event(index, name, path, code, actual="STRING", stage="INTERNAL_FACT_VALIDATION"):
    expected = (
        "NUMBER_WITH_UNIT"
        if name in LIMITS
        else "NATURAL_NAME"
        if name in NATURAL
        else name.upper() + "_ENUM"
        if name in ENUM
        else "TIME"
        if name == "time"
        else "SUPPORTED_VALUE"
    )
    return {
        "stage": stage,
        "index": index,
        "field": name if name in KEYS else "OTHER",
        "path": path,
        "code": code,
        "expected": expected,
        "actualType": actual,
        "normalization": "NOT_RUN",
        "evidence": "NOT_CHECKED",
        "decision": "FIELD_REJECTED",
    }


def schema_problem(exc, obj):
    err = exc.errors(include_input=False, include_context=False, include_url=False)[0]
    loc = err["loc"]
    parts = []
    index = None
    known = {
        "intent",
        "domain",
        "operation",
        "scope",
        "facts",
        "changes",
        "clarification",
        "name",
        "value",
        "negative",
        "corrected",
        "evidence",
        "source",
        "destination",
        "kind",
    }
    value = obj
    for part in loc:
        if type(part) is int and 0 <= part < 64:
            index = part
            parts[-1] += f"[{part}]"
            value = value[part] if isinstance(value, list) and len(value) > part else None
        elif part in known:
            parts.append(part)
            value = value.get(part) if isinstance(value, dict) else None
        else:
            parts.append("OTHER")
            value = None
    code = (
        err["type"]
        if err["type"]
        in {
            "missing",
            "extra_forbidden",
            "literal_error",
            "string_type",
            "list_type",
            "bool_type",
            "model_type",
        }
        else "schema"
    )
    diag = event(
        index,
        "OTHER",
        ".".join(parts),
        code.upper(),
        type(value).__name__.upper(),
        "PROVIDER_SCHEMA",
    )
    if (
        index is not None
        and parts[0].startswith("facts[")
        and isinstance(obj.get("facts"), list)
        and index < len(obj["facts"])
    ):
        obs = obj["facts"][index]
        name = obs.get("name") if isinstance(obs, dict) else None
        if isinstance(name, str) and name in KEYS:
            diag["field"] = name
    diag["expected"] = {
        "string_type": "STRING",
        "list_type": "ARRAY",
        "bool_type": "BOOLEAN",
        "literal_error": "ENUM",
        "extra_forbidden": "NO_EXTRA",
        "missing": "REQUIRED",
    }.get(code, "PROPOSAL")
    return diag


def evaluate(t, obj, q, stop):
    t.fields = []
    t.proposal = "REJECTED"

    def reject(reason):
        raise stop(reason)

    try:
        p = Proposal.model_validate(obj)
    except ValidationError as exc:
        t.fields.append(schema_problem(exc, obj))
        reject("INVALID_STRUCTURED_OUTPUT")
    t.schema = "OK"
    t.stage = "ENVELOPE"
    t.semantic = "FAILED"
    if q.version != "cv13-context-qa1":
        reject("UNSUPPORTED_VERSION")
    for key, cap in (("facts", 64), ("changes", 16)):
        if len(getattr(p, key)) > cap:
            t.fields.append(
                dict(
                    event(None, "OTHER", key, "COLLECTION_LIMIT", "ARRAY", stage=t.stage),
                    expected=f"MAX_{cap}",
                )
            )
            reject("COLLECTION_LIMIT")
    if (
        (q.scope in LOCAL or q.target in LOCAL)
        and p.scope not in LOCAL
        and (p.intent in ("UPDATE", "CREATE") or p.changes)
    ):
        reject("SCOPE_EXPANSION")
    if p.intent == "UPDATE" and any(
        k in ("DISH", "EXERCISE") and p.scope != k for k in (q.scope, q.target)
    ):
        reject("SCOPE_EXPANSION")
    if (
        p.intent == "UPDATE"
        and p.scope in {"PLAN", "WEEK"}
        and re.search(r"\b(buoi (?:thu )?\d+|bua trua|bua toi|mon an)\b", norm(q.message))
    ):
        reject("SCOPE_EXPANSION")
    if (
        p.intent == "UPDATE"
        and active_domain(q) in ("WORKOUT", "MEALS")
        and p.domain not in (active_domain(q), "UNKNOWN")
    ):
        reject("DOMAIN_EXPANSION")
    for group, items in (("facts", p.facts), ("changes", p.changes)):
        for i, item in enumerate(items):
            for key, v in item.model_dump().items():
                if not isinstance(v, str):
                    continue
                code = None
                if len(v) > 300:
                    code = "STRING_LIMIT"
                elif FORBIDDEN.search(v) or PRIVATE.search(v):
                    code = "FORBIDDEN_REFERENCE"
                if code:
                    t.fields.append(
                        event(
                            i,
                            getattr(item, "name", "OTHER"),
                            f"{group}[{i}].{key}",
                            code,
                            stage=t.stage,
                        )
                    )
                    reject(code)
    t.stage = "FIELD_VALIDATION"
    good = []
    for i, f in enumerate(p.facts):
        d = event(i, f.name, f"facts[{i}].value", "INVALID_CANONICAL_VALUE")
        t.fields.append(d)
        item, status = witness(f, q)
        d["normalization"] = status
        d["evidence"] = "SUPPORTED" if item else "UNRESOLVED"
        if item is None:
            if status == "MISSING_EVIDENCE":
                d.update(path=f"facts[{i}].evidence", code=status, expected="MESSAGE_SPAN")
            elif status in ("AMBIGUOUS", "CONFLICT"):
                d["code"] = status
            continue
        key, value = item
        try:
            fact = Fact2(
                name=key,
                value=value,
                evidence=f.evidence,
                origin="PROVIDER",
                source="DIRECT" if status == "VALID" else status,
                confidence=None,
                verified=True,
                negative=f.negative,
                corrected=f.corrected,
            )
        except ValidationError:
            d["code"] = "INTERNAL_VALUE_CONSTRAINT"
            continue
        d.update(code="OK", decision="ACCEPTED")
        good.append((fact, d))
    return combine(t, p, q, good, reject)


def combine(t, p, q, good, reject):
    t.stage = "CONSISTENCY"
    accepted = {}
    for fact, d in good:
        name = fact.name
        same = [other for other, _ in good if other.name == name]
        reason = None
        if any(x.value == fact.value and x.negative != fact.negative for x in same):
            reason = "POLARITY_CONFLICT"
        if name not in PLURAL and len({x.value for x in same if not x.negative}) > 1:
            reason = "MULTIPLE_VALUES"
        if (
            name == "equipment"
            and any(x.value == "NONE" for x in same)
            and len({x.value for x in same}) > 1
        ):
            reason = "EQUIPMENT_CONFLICT"
        if name in ("free", "busy") and any(
            x.name in ("free", "busy") and x.name != name and x.value == fact.value for x, _ in good
        ):
            reason = "AVAILABILITY_CONFLICT"
        if (
            p.domain == "MEALS"
            and name in ("exercise", "session")
            or p.domain == "WORKOUT"
            and name in ("meal", "food", "grams", "volumeMl", "portions")
        ):
            reason = "DOMAIN_CONFLICT"
        if len({x.value for x in same}) > 16:
            reason = "MEMORY_LIMIT"
        if reason:
            d.update(
                stage=t.stage, code=reason, decision="FIELD_REJECTED", normalization="CONFLICT"
            )
        else:
            accepted[name, fact.value, fact.negative] = fact
    changes = []
    missing = []
    for i, c in enumerate(p.changes):
        if (
            not c.evidence.strip()
            or c.evidence not in q.message
            or c.source not in c.evidence
            or c.destination not in c.evidence
            or c.kind in ("MOVE", "REPLACE")
            and not (c.source and c.destination)
        ):
            t.fields.append(
                event(i, "OTHER", f"changes[{i}].evidence", "CHANGE_UNRESOLVED", stage=t.stage)
            )
            missing.append("change")
        else:
            changes.append(c.evidence)
    bad = sorted(
        {d["field"] for d in t.fields if d["decision"] == "FIELD_REJECTED" and d["field"] in KEYS}
    )
    for key, pattern in {
        "allergy": r"\bdi ung\b",
        "avoid": r"\b(?:tranh|han che|loai tru|chan thuong|dau goi)\b",
    }.items():
        if re.search(pattern, norm(q.message)) and not any(
            f.name == key for f in accepted.values()
        ):
            missing.append(key)
    if re.search(r"\b(?:giu nguyen|khong doi)\b", norm(q.message)) and not any(
        c.kind == "KEEP" for c in p.changes
    ):
        missing.append("keep")
    if re.search(r"\b(?:khong|tranh|dung dung|loai tru)\b", norm(q.message)) and not any(
        f.negative or f.name == "avoid" or f.value == "NONE" for f in accepted.values()
    ):
        missing.append("negation")
    if any(f.negative and f.name in ("allergy", "avoid") for f in accepted.values()):
        missing.append("safety")
    if any(
        c.kind == "KEEP" and not re.search(r"\b(giu|khong doi|keep)\b", norm(c.evidence))
        for c in p.changes
    ):
        missing.append("keep")
    if re.search(r"(?i)\bđừng\b", q.message) and not any(f.negative for f in accepted.values()):
        missing.append("negation")
    if p.intent == "UPDATE" and q.reference != "SELECTED" and not q.pending:
        # Target resolution is a separate blocker even for a valid observation.
        p.clarification = True
    for key in set(missing):
        if key != "change":
            t.fields.append(
                event(None, key, "facts", "UNRESOLVED_" + key.upper(), "ABSENT", stage=t.stage)
            )
    if bad or missing:
        missing.append("validation")
    partial = bool(missing)
    t.stage = "INTERNAL_RESULT"
    try:
        result = Result2(
            version=q.version,
            contract=VERSION,
            decision="PARTIAL" if partial else "VALID",
            executable=False,
            intent=p.intent,
            domain=p.domain,
            scope=p.scope,
            target=p.scope,
            operation=p.operation,
            reference="",
            facts=list(accepted.values()),
            conflicts=bad,
            missing=missing,
            changes=changes,
            constraints=[],
            preserved=[],
            clarify=p.clarification or partial,
        )
    except ValidationError as exc:
        d = schema_problem(exc, {})
        d["stage"] = t.stage
        t.fields.append(d)
        reject("INTERNAL_RESULT_FAILED")
    t.semantic = result.decision
    t.proposal = result.decision
    return {
        "answer": result.model_dump(mode="json"),
        "status": result.decision,
        "executable": False,
    }
