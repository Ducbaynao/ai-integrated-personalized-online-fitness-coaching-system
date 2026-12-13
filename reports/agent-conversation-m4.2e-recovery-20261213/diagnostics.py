"""QA-only typed validation, frozen alongside v2 and v3."""

import json
import re
from datetime import date
from typing import get_args

from app.api.routes import internal_interpretation as v3
from app.api.routes import internal_shadow as v2
from app.api.routes.internal_interpretation import fold, indexed
from pydantic import ValidationError

FIELDS = (
    set(v3.Proposal.model_fields)
    | set(v2.Slot.model_fields)
    | set(v3.Window.model_fields)
)
FATAL = {
    "INVALID_JSON",
    "DUPLICATE_JSON_KEY",
    "OUTPUT_SIZE_LIMIT",
    "INTERNAL_VALIDATOR_ERROR",
    "UNSUPPORTED_REFERENCE",
    "VALIDATOR_DRIFT",
}


class Issue(ValueError):
    def __init__(
        self,
        code,
        path=(),
        expected="contract",
        actual=None,
        stage="contract",
        rule=None,
    ):
        super().__init__(code)
        path = tuple(i if type(i) is int or i in FIELDS else "*" for i in path)
        self.record = {
            "stage": stage,
            "code": code,
            "rule": rule or code,
            "path": list(path),
            "slotIndex": path[1]
            if len(path) > 1 and path[0] == "slots" and type(path[1]) is int
            else None,
            "expected": expected,
            "actualType": type(actual).__name__
            if actual is not None
            else "null_or_missing",
            "recoverable": code not in FATAL,
            "category": "SCHEMA_FAIL"
            if stage in ("schema", "json")
            else "CONTRACT_FAIL",
        }
        if code in FATAL:
            self.record["category"] = "STOP"


def pairs(items):
    obj = {}
    for k, v in items:
        if k in obj:
            raise Issue("DUPLICATE_JSON_KEY", stage="json")
        obj[k] = v
    return obj


def summary(data, meta):
    if not isinstance(data, dict):
        return
    for k in ("domain", "intent", "scope"):
        if data.get(k) in get_args(v2.Analysis.model_fields[k].annotation):
            meta[k] = data[k]
    for k in ("negated", "correction", "requiresClarification"):
        if type(data.get(k)) is bool:
            meta[k] = data[k]
    for k in ("slots", "availability", "missingInformation"):
        if isinstance(data.get(k), list):
            meta[k + "Count"] = len(data[k])


def schema(raw, cls, meta):
    if not isinstance(raw, str):
        raise Issue("INVALID_JSON", stage="json")
    if len(raw.encode()) > (16384 if cls is v3.Proposal else 12288):
        raise Issue("OUTPUT_SIZE_LIMIT", stage="json")
    try:
        data = json.loads(raw, object_pairs_hook=pairs)
    except json.JSONDecodeError:
        raise Issue("INVALID_JSON", stage="json") from None
    summary(data, meta)
    try:
        return cls.model_validate(data)
    except ValidationError as exc:
        error = exc.errors(
            include_input=False, include_context=False, include_url=False
        )[0]
        path = error["loc"]
        kind = error["type"]
        code = {
            "missing": "SCHEMA_REQUIRED_FIELD",
            "extra_forbidden": "SCHEMA_EXTRA_FIELD",
            "literal_error": "INVALID_ENUM",
        }.get(kind, "SCHEMA_TYPE_ERROR")
        if kind == "literal_error" and path:
            code = {
                "weekday": "INVALID_WEEKDAY",
                "relativeWeek": "INVALID_RELATIVE_WEEK",
                "name": "INVALID_SLOT",
                "status": "INVALID_AVAILABILITY",
            }.get(path[-1], code)
        actual = data
        for part in path:
            if isinstance(actual, dict):
                actual = actual.get(part)
            elif isinstance(actual, list) and type(part) is int and part < len(actual):
                actual = actual[part]
            else:
                actual = None
        raise Issue(code, path, kind, actual, "schema", kind) from None


def check_v2(raw, message):
    result = schema(raw, v2.Analysis, {})
    if len(result.slots) > 32:
        raise Issue(
            "INVALID_SLOT",
            ("slots",),
            "too_many_slots",
            result.slots,
            "contract",
            "v2.too_many_slots",
        )
    if len(result.missingInformation) > 24:
        raise Issue(
            "MISSING_INFORMATION_CONFLICT",
            ("missingInformation",),
            "too_many_missing_fields",
            result.missingInformation,
            "contract",
            "v2.too_many_missing_fields",
        )
    if result.missingInformation and not result.requiresClarification:
        raise Issue(
            "MISSING_INFORMATION_CONFLICT",
            ("requiresClarification",),
            "missing_requires_clarification",
            result.requiresClarification,
            "contract",
            "v2.missing_requires_clarification",
        )
    if result.intent == "UNKNOWN" and not result.requiresClarification:
        raise Issue(
            "CLARIFICATION_CONFLICT",
            ("requiresClarification",),
            "unknown_requires_clarification",
            result.requiresClarification,
            "contract",
            "v2.unknown_requires_clarification",
        )
    if result.domain == "UNKNOWN" and not result.requiresClarification:
        raise Issue(
            "CLARIFICATION_CONFLICT",
            ("requiresClarification",),
            "domain_requires_clarification",
            result.requiresClarification,
            "contract",
            "v2.domain_requires_clarification",
        )
    seen = set()
    numbers = {
        "durationDays",
        "sessionsPerWeek",
        "sessionDurationMinutes",
        "equipmentQuantity",
        "sessionOrdinal",
        "dayOrdinal",
    }
    for i, slot in enumerate(result.slots):
        key = (slot.name, slot.value, slot.scope, slot.negated)
        if key in seen:
            raise Issue(
                "DUPLICATE_SLOT",
                ("slots", i, "name"),
                "duplicate_slot",
                slot.name,
                "contract",
                "v2.duplicate_slot",
            )
        if not 0 <= slot.confidence <= 1:
            raise Issue(
                "INVALID_SLOT",
                ("slots", i, "confidence"),
                "invalid_confidence",
                slot.confidence,
                "contract",
                "v2.invalid_confidence",
            )
        if (
            not slot.evidence.strip()
            or slot.evidence not in message
            or len(slot.evidence) > 300
        ):
            raise Issue(
                "INVALID_EVIDENCE",
                ("slots", i, "evidence"),
                "invalid_evidence",
                slot.evidence,
                "evidence",
                "v2.invalid_evidence",
            )
        if not 0 < len(slot.value.strip()) <= 120:
            raise Issue(
                "INVALID_SLOT",
                ("slots", i, "value"),
                "invalid_value",
                slot.value,
                "contract",
                "v2.invalid_value",
            )
        if re.search(
            r"(?i)[a-f0-9]{8}-[a-f0-9-]{27}|(?:draft|user|plan)id", slot.value
        ):
            raise Issue(
                "UNSUPPORTED_REFERENCE",
                ("slots", i, "value"),
                "invalid_reference",
                slot.value,
                "contract",
                "v2.invalid_reference",
            )
        if slot.requiresClarification and not result.requiresClarification:
            raise Issue(
                "CLARIFICATION_CONFLICT",
                ("slots", i, "requiresClarification"),
                "slot_requires_clarification",
                slot.requiresClarification,
                "contract",
                "v2.slot_requires_clarification",
            )
        seen.add(key)
        if slot.name in numbers and not re.fullmatch(r"[1-9]\d{0,3}", slot.value):
            raise Issue(
                "INVALID_NUMBER",
                ("slots", i, "value"),
                "invalid_number",
                slot.value,
                "contract",
                "v2.invalid_number",
            )
        if (
            slot.name
            in {
                "food",
                "targetReference",
                "allergy",
                "exclusion",
                "movementRestriction",
            }
            and slot.value.casefold() not in slot.evidence.casefold()
        ):
            raise Issue(
                "UNSUPPORTED_REFERENCE",
                ("slots", i, "value"),
                "invalid_reference",
                slot.value,
                "contract",
                "v2.invalid_reference",
            )
        if slot.name == "startDate":
            try:
                date.fromisoformat(slot.value)
            except ValueError:
                raise Issue(
                    "INVALID_DATE",
                    ("slots", i, "value"),
                    "invalid_date",
                    slot.value,
                    "contract",
                    "v2.invalid_date",
                ) from None
            if slot.value not in slot.evidence:
                raise Issue(
                    "INVALID_DATE",
                    ("slots", i, "value"),
                    "invalid_date",
                    slot.value,
                    "contract",
                    "v2.invalid_date",
                )
        if slot.name in {"equipmentWeight", "portion"} and (
            not re.fullmatch(r"\d{1,5}(?:[.,]\d{1,3})?", slot.value)
            or float(slot.value.replace(",", ".")) <= 0
            or slot.value not in slot.evidence
        ):
            raise Issue(
                "INVALID_AMOUNT",
                ("slots", i, "value"),
                "invalid_amount",
                slot.value,
                "contract",
                "v2.invalid_amount",
            )
        if slot.name == "preferredTime":
            match = re.search(
                r"\b([01]?\d|2[0-3])(?:h|:| giờ)([0-5]\d)?\b", slot.evidence
            )
            if not match or slot.value != f"{int(match[1]):02}:{match[2] or '00'}":
                raise Issue(
                    "INVALID_TIME",
                    ("slots", i, "value"),
                    "invalid_time",
                    slot.value,
                    "contract",
                    "v2.invalid_time",
                )
    return result


def validate(raw, message, meta):
    result = schema(raw, v3.Proposal, meta)
    check_v2(result.model_dump_json(include=set(v2.Analysis.model_fields)), message)
    if any(s.negated for s in result.slots) and not result.negated:
        raise Issue(
            "INCONSISTENT_NEGATION",
            ("negated",),
            "inconsistent negation",
            result.negated,
            "contract",
        )
    if result.planWeekOrdinal is not None and (
        not 1 <= result.planWeekOrdinal <= 53
        or not indexed(message, "tuan", result.planWeekOrdinal)
    ):
        raise Issue(
            "INVALID_PLAN_WEEK_ORDINAL",
            ("planWeekOrdinal",),
            "week ordinal",
            result.planWeekOrdinal,
            "contract",
        )
    if len(result.availability) > 14:
        raise Issue(
            "INVALID_AVAILABILITY",
            ("availability",),
            "availability",
            result.availability,
            "contract",
        )
    weekdays = {
        "MONDAY": "thu *(?:hai|2)|t2",
        "TUESDAY": "thu *(?:ba|3)|t3",
        "WEDNESDAY": "thu *(?:tu|4)|t4",
        "THURSDAY": "thu *(?:nam|5)|t5",
        "FRIDAY": "thu *(?:sau|6)|t6",
        "SATURDAY": "thu *(?:bay|7)|t7|cuoi tuan",
        "SUNDAY": "chu nhat|cn|cuoi tuan",
    }
    if (
        result.availability
        and result.explicitAction
        and not re.search(
            r"\b(?:chuyen|doi|sua|tao|lap|sap xep|them|bo|huy|cap nhat|ghi nhan)\b",
            fold(message),
        )
    ):
        raise Issue(
            "EXPLICIT_ACTION_CONFLICT",
            ("explicitAction",),
            "availability action",
            result.explicitAction,
            "contract",
        )
    seen = set()
    for i, item in enumerate(result.availability):
        clause = fold(item.evidence)
        if not re.search(r"\b(?:" + weekdays[item.weekday] + r")\b", clause):
            raise Issue(
                "INVALID_WEEKDAY",
                ("availability", i, "weekday"),
                "availability weekday",
                item.weekday,
                "evidence",
            )
        week = re.search(r"\btuan (sau|toi|truoc|nay)\b", clause)
        expected = (
            {"sau": 1, "toi": 1, "truoc": -1, "nay": 0}[week[1]] if week else None
        )
        if item.relativeWeek != expected:
            raise Issue(
                "INVALID_RELATIVE_WEEK",
                ("availability", i, "relativeWeek"),
                "availability week",
                item.relativeWeek,
                "evidence",
            )
        unavailable = re.search(r"\b(?:ban|nghi|khong (?:ranh|tap duoc))\b", clause)
        available = re.search(r"\b(?:ranh|tap duoc)\b", clause)
        status = (
            "UNAVAILABLE" if unavailable else "AVAILABLE" if available else "UNKNOWN"
        )
        key = (item.weekday, item.relativeWeek)
        if item.status != status or key in seen:
            raise Issue(
                "AVAILABILITY_CONFLICT",
                ("availability", i, "status"),
                "availability conflict",
                item.status,
                "evidence",
            )
        seen.add(key)
        if (
            not item.evidence.strip()
            or item.evidence not in message
            or len(item.evidence) > 300
        ):
            raise Issue(
                "AVAILABILITY_EVIDENCE_MISMATCH",
                ("availability", i, "evidence"),
                "availability evidence",
                item.evidence,
                "evidence",
            )
    for i, slot in enumerate(result.slots):
        if slot.name in {"sessionOrdinal", "dayOrdinal"}:
            prefix = "ngay" if slot.name == "dayOrdinal" else "buoi(?: tap)?"
            if not indexed(slot.evidence, prefix, slot.value):
                raise Issue(
                    "INVALID_DAY_ORDINAL"
                    if slot.name == "dayOrdinal"
                    else "INVALID_SESSION_ORDINAL",
                    ("slots", i, "value"),
                    "ordinal evidence",
                    slot.value,
                    "evidence",
                )
    return result


def checked(raw, message, meta):
    try:
        result = validate(raw, message, meta)
        if result != v3.checked(raw, message):
            raise Issue("VALIDATOR_DRIFT", stage="internal")
        for i, slot in enumerate(result.slots):
            if slot.correction and not result.correction:
                raise Issue(
                    "INCONSISTENT_CORRECTION",
                    ("slots", i, "correction"),
                    "turn correction",
                    slot.correction,
                    "interpretation",
                )
        return result
    except Issue as exc:
        meta.update(exc.record)
        i = meta.get("slotIndex")
        if i is not None:
            slots = json.loads(raw).get("slots", [])
            if (
                isinstance(slots, list)
                and i < len(slots)
                and isinstance(slots[i], dict)
                and slots[i].get("name") in get_args(v2.SlotName)
            ):
                meta["slotName"] = slots[i]["name"]
        raise
    except Exception as exc:
        issue = Issue("INTERNAL_VALIDATOR_ERROR", stage="internal")
        meta.update(issue.record)
        raise issue from exc
