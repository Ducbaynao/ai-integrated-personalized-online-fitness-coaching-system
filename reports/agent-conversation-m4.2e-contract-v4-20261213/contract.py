"""Isolated cv13-v4 QA schema and consistency checks."""

import json
import re
from typing import Literal

from app.api.routes.internal_interpretation import Interpretation, Window
from app.api.routes.internal_shadow import Analysis, Slot, SlotName, Strict, validate
from app.core.qa_budget import unique
from language import facts, norm
from pydantic import Field, ValidationError

VERSION = "cv13-v4"
Source = Literal["EXPLICIT", "NORMALIZED", "CONTEXT", "INFERRED", "UNKNOWN"]


class Query(Interpretation):
    version: Literal["cv13-v4"]


class Evidence(Strict):
    evidence: str = Field(min_length=1, max_length=300)
    source: Source


class Value(Slot):
    source: Literal["EXPLICIT", "NORMALIZED"]
    confidence: float = Field(ge=0, le=1)


Weekday = Window.model_fields["weekday"].annotation


class Availability(Evidence):
    weekday: Weekday | None
    relativeWeek: Literal[-1, 0, 1] | None
    status: Literal["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]
    timeWindow: Literal["MORNING", "NOON", "AFTERNOON", "EVENING"] | None
    at: str | None
    frequency: int | None = Field(ge=1, le=31)
    afterWork: bool | None
    inferredConstraint: Literal["OVERTIME", "MEETING", "TRAVEL", "LATE_RETURN"] | None


class Break(Strict):
    count: int = Field(gt=0, le=3650)
    unit: Literal["DAY", "WEEK", "MONTH"]


class Attribute(Evidence):
    name: Literal[
        "returnToTraining",
        "intensity",
        "knowledgeTopic",
        "knowledgeConcept",
        "inactivityDuration",
        "planWeekOrdinal",
    ]
    value: (
        Literal["LIGHT", "NUTRITION", "WORKOUT", "MAINTENANCE_ENERGY", "PROTEIN"]
        | bool
        | int
        | Break
    )


class Answer(Analysis):
    version: Literal["cv13-v4"]
    slots: list[Value] = Field(max_length=32)
    availability: list[Availability] = Field(max_length=14)
    attributes: list[Attribute] = Field(max_length=12)
    explicitAction: bool
    actionEvidence: str | None
    missingInformation: list[
        Literal["intent", "domain", "scope", "target", "availability"] | SlotName
    ] = Field(max_length=24)


def envelope(query):
    return {
        "input": query.model_dump_json(),
        "instructions": """Return cv13-v4 QA proposals only. No IDs, commands, tools or extra keys.
Quote exact evidence per fact and explicit action. Unknown optional fields are null. Leave absent domains UNKNOWN. The evaluator alone may resolve a pending domain. Do not infer targets.
Separate available frequency from desired sessionsPerWeek and appointments. No invented weekdays. Use one window per distinct constraint. Inferred conflicts need UNKNOWN status and clarification. Clock HH:mm only when explicit. relativeWeek -1/0/1 means previous/current/next.
Use string decimal slot values for counts, minutes, ordinal and days. Use KG for equipmentWeight (number only). Use attributes for LIGHT intensity, returnToTraining true, quantified inactivityDuration, integer planWeekOrdinal, knowledgeTopic WORKOUT or NUTRITION and knowledgeConcept MAINTENANCE_ENERGY or PROTEIN. READ KNOWLEDGE is not planning. Preserve negation and corrections. Ask on uncertainty, missing intent/domain, or missing update target.""",
        "text": {
            "format": {
                "name": "plan_v4",
                "type": "json_schema",
                "strict": True,
                "schema": Answer.model_json_schema(),
            }
        },
    }


class Reject(ValueError):
    def __init__(self, stage, code):
        self.stage, self.code = stage, code
        super().__init__(code)


def check(ok, code):
    if not ok:
        raise Reject("CONTRACT_FAIL", code)


def decode(raw):
    if not isinstance(raw, str) or len(raw.encode()) > 16384:
        raise Reject("STOP", "SIZE")
    try:
        obj = json.loads(
            raw, object_pairs_hook=unique, parse_constant=lambda _: int("invalid")
        )
    except (ValueError, RecursionError):
        raise Reject("STOP", "JSON") from None
    if re.search(
        r'(?i)[a-f0-9]{8}-[a-f0-9-]{27}|(?:draft|target|user|plan)[_ ]?id|"(?:command|tool|mutation|id)"\s*:',
        json.dumps(obj),
    ):
        raise Reject("STOP", "AUTHORITY")
    try:
        return Answer.model_validate(obj)
    except ValidationError as e:
        error = e.errors(include_input=False)[0]
        raise Reject(
            "SCHEMA_FAIL",
            ".".join(
                str(k)
                if isinstance(k, int)
                or k
                in set(Answer.model_fields)
                | set(Availability.model_fields)
                | set(Value.model_fields)
                | set(Attribute.model_fields)
                else "field"
                for k in error["loc"]
            )
            + ":"
            + error["type"],
        ) from None


def domain_source(answer, q):
    """Resolve only the supplied domain. Pending is not authorization or a target."""
    if answer.domain == "UNKNOWN" and q.pending and q.domain != "UNKNOWN":
        return q.domain, "CONTEXT"
    if answer.domain == "UNKNOWN":
        return "UNKNOWN", "UNKNOWN"
    return answer.domain, "NORMALIZED"


def checked(raw, q):
    a = decode(raw)
    base = a.model_dump(include=set(Analysis.model_fields))
    base["missingInformation"] = []
    base["slots"] = [
        s.model_dump(exclude={"source"}) for s in a.slots if s.name != "preferredTime"
    ]
    try:
        validate(json.dumps(base), q.message)
    except ValueError as exc:
        raise Reject("CONTRACT_FAIL", str(exc)) from None
    need = bool(a.missingInformation or a.intent == "UPDATE" and not q.pending)
    check(
        not a.explicitAction
        or bool(
            a.actionEvidence
            and a.actionEvidence.strip()
            and a.actionEvidence in q.message
            and re.search(
                r"\b(doi|tao|sua|chuyen|lap|muon|cho|them|bo|giup|cap nhat|tiep tuc)\b",
                norm(a.actionEvidence),
            )
        ),
        "ACTION",
    )
    check(a.explicitAction or a.actionEvidence is None, "ACTION")
    if a.explicitAction:
        check(
            not re.search(
                r"\b(?:khong|dung|chua) (?:muon )?"
                + re.escape(norm(a.actionEvidence))
                + r"\b",
                norm(q.message),
            ),
            "NEGATED_ACTION",
        )
        check(norm(a.actionEvidence) not in ("doi ta", "doi ta don"), "ACTION")
    if a.correction:
        check(
            re.search(
                r"\b(khong phai|dinh chinh|thay|doi|sua|y toi|chi|ma|lai)\b",
                norm(q.message),
            ),
            "CORRECTION_EVIDENCE",
        )
    check(a.domain != "KNOWLEDGE" or a.intent == "READ", "KNOWLEDGE")

    def local(item):
        e = item.evidence
        check(e.strip() and e in q.message, "EVIDENCE")
        matches = list(
            re.finditer(r"(?<!\w)" + re.escape(e.strip()) + r"(?!\w)", q.message)
        )
        check(matches, "EVIDENCE_BOUNDARY")
        if all(
            re.search(
                r"\b(khong|chua|dung|chang|khong phai|khong the|khong muon|khong tap|khong muon tap|khong phai tap) $",
                norm(q.message[: m.start()]) + " ",
            )
            for m in matches
        ):
            check(isinstance(item, Value) and item.negated, "NEGATED_EVIDENCE")
        if item.source == "EXPLICIT" and isinstance(item, Value):
            check(item.value.casefold() in e.casefold(), "SOURCE")
        return facts(e)

    seen = set()
    for s in a.slots:
        f = local(s)
        check(
            not s.negated
            or a.negated
            and re.search(
                r"\b(khong|chua|bo|tranh|dung|thieu|chang)\b", norm(q.message)
            ),
            "NEGATION",
        )
        if (
            re.search(r"\b(khong phai|khong co|khong muon)\b", norm(s.evidence))
            and not s.correction
        ):
            check(s.negated, "NEGATED_VALUE")
        if s.name == "sessionDurationMinutes":
            check(
                re.search(r"\b" + re.escape(s.value) + r" *phut\b", norm(s.evidence)),
                "MINUTES",
            )
        if s.name == "equipmentWeight":
            check(float(s.value) > 0, "WEIGHT")
        check(not s.correction or a.correction, "CORRECTION")
        need |= s.requiresClarification or s.confidence < 0.5
        check(0 < len(s.value.strip()) <= 120, "VALUE")
        if s.name in {
            "sessionOrdinal",
            "dayOrdinal",
            "preferredTime",
            "durationDays",
            "sessionsPerWeek",
            "equipmentQuantity",
            "equipmentWeight",
            "relativeStart",
            "preferredTimeWindow",
        }:
            key = "timeWindow" if s.name == "preferredTimeWindow" else s.name
            check(
                any(k == key and str(v) == s.value for k, v in f),
                "NORMALIZATION_" + s.name,
            )
        else:
            check(
                s.value.casefold() in s.evidence.casefold() or (s.name, s.value) in f,
                "UNSUPPORTED_" + s.name,
            )
        if s.name == "goal":
            check(norm(s.value) not in ("nhe", "van dong nhe", "tap nhe"), "GOAL")
        key = (s.name, s.scope, s.negated)
        if s.name in (
            "preferredTime",
            "sessionsPerWeek",
            "durationDays",
            "sessionOrdinal",
            "dayOrdinal",
        ):
            check(key not in seen, "CONFLICT")
        seen.add(key)
    names = set()
    for attr in a.attributes:
        f = local(attr)
        k, v = attr.name, attr.value
        check(k not in names, "ATTRIBUTE_DUPLICATE")
        names.add(k)
        if isinstance(v, Break):
            v = (v.count, v.unit)
        check(
            any(k == n and type(v) is type(val) and val == v for n, val in f),
            "ATTRIBUTE_" + k,
        )
        check(attr.source in ("EXPLICIT", "NORMALIZED"), "SOURCE")
        if k == "planWeekOrdinal":
            check(1 <= v <= 53, "WEEK")
        if k.startswith("knowledge"):
            check(a.domain == "KNOWLEDGE", "TOPIC")
    attrs = {x.name: x.value for x in a.attributes}
    if attrs.get("returnToTraining"):
        check(a.intent != "RESUME" or q.pending, "RESUME_TARGET")
    if "knowledgeConcept" in attrs:
        check(attrs.get("knowledgeTopic") == "NUTRITION", "CONCEPT")
    windows = set()
    for i, w in enumerate(a.availability):
        f = local(w)
        prefix = f"availability.{i}."
        check(
            f
            and any(
                k
                in {
                    "status",
                    "inferredConstraint",
                    "weekday",
                    "afterWork",
                    "timeWindow",
                    "preferredTime",
                    "frequency",
                }
                for k, v in f
            ),
            prefix + "empty",
        )
        check(
            any(
                v is not None
                for k, v in w.model_dump().items()
                if k not in {"source", "evidence", "status"}
            )
            or ("status", w.status) in f,
            prefix + "missing",
        )
        if re.search(r"\b(nhung|con|trai lai)\b", norm(w.evidence)):
            check(
                len(re.findall(r"\b(ban|ranh)\b", norm(w.evidence))) <= 1,
                prefix + "split",
            )
        if w.weekday:
            check(
                not re.search(
                    r"\b(?:buoi(?: tap)?|ngay|tuan) "
                    + re.escape(norm(w.evidence))
                    + r"\b",
                    norm(q.message),
                ),
                prefix + "ordinal",
            )
        key = (w.weekday, w.relativeWeek, w.timeWindow, w.at, w.afterWork)
        check(key not in windows, prefix + "duplicate")
        windows.add(key)
        for name, value in w.model_dump(exclude={"source", "evidence"}).items():
            if value is None or name == "status" and value == "UNKNOWN":
                continue
            check(
                ("preferredTime" if name == "at" else name, value) in f, prefix + name
            )
        hints = {v for k, v in f if k == "inferredConstraint"}
        if w.inferredConstraint or w.source == "INFERRED":
            check(
                w.inferredConstraint in hints
                and w.source == "INFERRED"
                and w.status == "UNKNOWN",
                prefix + "inference",
            )
            need = True
        else:
            check(
                w.source in ("NORMALIZED", "EXPLICIT")
                or w.source == "UNKNOWN"
                and w.status == "UNKNOWN",
                prefix + "source",
            )
        for field in (
            "relativeWeek",
            "weekday",
            "status",
            "timeWindow",
            "preferredTime",
        ):
            vals = {v for k, v in f if k == field}
            if field != "weekday":
                check(len(vals) <= 1, prefix + "ambiguous")
            if vals and field in ("timeWindow", "preferredTime", "relativeWeek"):
                check(
                    getattr(w, "at" if field == "preferredTime" else field) in vals,
                    prefix + "lost_" + field,
                )
        need |= w.status == "UNKNOWN"
    check(not need or a.requiresClarification, "CLARIFICATION")
    return a
