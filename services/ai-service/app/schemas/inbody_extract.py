from __future__ import annotations

import json
import math
import re
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

INBODY_SCHEMA_PATH = Path(__file__).resolve().parent / "inbody_field_schema.json"

ExtractionStatus = Literal[
    "SUCCEEDED",
    "PARTIAL",
    "NEEDS_BETTER_IMAGE",
    "NOT_INBODY_REPORT",
    "OPERATIONAL_ERROR",
]

FieldOrigin = Literal["EXTRACTED", "USER_EDITED", "USER_CLEARED", "PRESERVED_PRIOR"]

_DATETIME_CANONICAL_RE = re.compile(r"^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$")
_DATETIME_DMY_RE = re.compile(r"^(\d{1,2})[-./](\d{1,2})[-./](\d{4})(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?)?$")
_NUMBER_RE = re.compile(r"^[+-]?\d+(?:[.,]\d+)?$")
_NUMBER_WITH_RANGE_RE = re.compile(r"^([+-]?\d+(?:[.,]\d+)?)\s*\(\s*\d+(?:[.,]\d+)?\s*[~–-]\s*\d+(?:[.,]\d+)?\s*\)$")
_NUMBER_WITH_UNIT_RE = re.compile(r"^([+-]?\d+(?:[.,]\d+)?)\s*([a-zA-Z%²]+)$")
_SCORE_OVER_100_RE = re.compile(r"^(\d+(?:[.,]\d+)?)\s*/\s*100(?:\s*(?:points?|pts?|điểm))?$", re.IGNORECASE)
_EMBEDDED_IMAGE_RE = re.compile(r"(?:data:image/|;base64,)", re.IGNORECASE)

_SELECT_LABEL_MAP = {
    "": "",
    "chưa nhập": "",
    "under": "under",
    "dưới chuẩn": "under",
    "normal": "normal",
    "bình thường": "normal",
    "over": "over",
    "trên chuẩn": "over",
}

_HISTORY_ALLOWED_KEYS = frozenset({"at", "weightKg", "smmKg", "pbf"})
_FORBIDDEN_FIELD_KEYS = frozenset({"smmKg", "pbf"})


def load_inbody_field_schema(path: Path | None = None) -> dict[str, dict[str, Any]]:
    target = path or INBODY_SCHEMA_PATH
    raw_items = json.loads(target.read_text(encoding="utf-8"))
    return {item["key"]: item for item in raw_items}


INBODY_FIELD_SCHEMA: dict[str, dict[str, Any]] = load_inbody_field_schema()


def _assert_no_embedded_image(value: str | None, label: str) -> None:
    if value and _EMBEDDED_IMAGE_RE.search(value):
        raise ValueError(f"Embedded image bytes/base64 are forbidden in {label}.")


class InbodyExtractionWarning(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=64)
    fieldKey: str | None = Field(default=None, max_length=64)
    message: str = Field(min_length=1, max_length=500)


class InbodyObservedFieldInput(BaseModel):
    """Raw observation produced by Vision/OCR for a single schema field (never contains numeric confidence)."""

    model_config = ConfigDict(extra="forbid")

    rawText: str | None = Field(default=None, max_length=200)
    rawUnit: str | None = Field(default=None, max_length=32)
    origin: Literal["EXTRACTED"] = "EXTRACTED"

    @field_validator("rawText", "rawUnit")
    @classmethod
    def _reject_embedded_images(cls, v: str | None) -> str | None:
        _assert_no_embedded_image(v, "field observation")
        return v


class InbodyHistoryRowInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    at: str | None = Field(default=None, max_length=40)
    weightKg: str | None = Field(default=None, max_length=32)
    smmKg: str | None = Field(default=None, max_length=32)
    pbf: str | None = Field(default=None, max_length=32)

    @field_validator("at", "weightKg", "smmKg", "pbf")
    @classmethod
    def _reject_embedded_images(cls, v: str | None) -> str | None:
        _assert_no_embedded_image(v, "history row")
        return v


class InbodyExtractModelOutput(BaseModel):
    """Structured model output contract for WF-16. Contains NO ACCEPT decision or server binding."""

    model_config = ConfigDict(extra="forbid")

    status: ExtractionStatus
    measuredAtRaw: str | None = Field(default=None, max_length=64)
    fields: dict[str, InbodyObservedFieldInput] = Field(default_factory=dict)
    history: list[InbodyHistoryRowInput] = Field(default_factory=list, max_length=8)
    unreadableFields: list[str] = Field(default_factory=list)
    warnings: list[InbodyExtractionWarning] = Field(default_factory=list)

    @field_validator("fields")
    @classmethod
    def _validate_field_keys(cls, value: dict[str, InbodyObservedFieldInput]) -> dict[str, InbodyObservedFieldInput]:
        for key in value:
            if key in _FORBIDDEN_FIELD_KEYS:
                raise ValueError(
                    f"History key '{key}' is forbidden in report.fields; use skeletalMuscleKg / bodyFatPercent."
                )
            if key not in INBODY_FIELD_SCHEMA:
                raise ValueError(f"Unknown InBody field key: {key}")
        return value

    @field_validator("unreadableFields")
    @classmethod
    def _validate_unreadable_keys(cls, keys: list[str]) -> list[str]:
        for key in keys:
            if key not in INBODY_FIELD_SCHEMA:
                raise ValueError(f"Unknown key in unreadableFields: {key}")
        return keys

    @model_validator(mode="after")
    def _validate_status_payload(self) -> InbodyExtractModelOutput:
        _assert_no_embedded_image(self.measuredAtRaw, "measuredAtRaw")
        if self.status in ("NOT_INBODY_REPORT", "NEEDS_BETTER_IMAGE", "OPERATIONAL_ERROR") and self.fields:
            raise ValueError(f"Status {self.status} must not emit extracted fields.")
        return self


class InbodyNormalizedField(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rawText: str | None = None
    rawUnit: str | None = None
    canonicalValue: str | None = None
    origin: FieldOrigin = "EXTRACTED"
    needsReview: bool = False
    reviewReason: str | None = None


class InbodyNormalizedExtraction(BaseModel):
    """Deterministic code-normalized extraction output ready for Spring draft creation."""

    model_config = ConfigDict(extra="forbid")

    status: ExtractionStatus
    measuredAt: str | None = None
    extractedFields: dict[str, str] = Field(default_factory=dict)
    observedFields: dict[str, InbodyNormalizedField] = Field(default_factory=dict)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=8)
    unreadableFields: list[str] = Field(default_factory=list)
    warnings: list[InbodyExtractionWarning] = Field(default_factory=list)


def _format_decimal(dec: Decimal) -> str:
    normalized = dec.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    if text == "-0":
        return "0"
    return text


def _expected_unit_for_field(key: str, field_def: dict[str, Any]) -> str:
    unit = (field_def.get("unit") or "").strip()
    if unit:
        return unit
    if key == "weightKg":
        return "kg"
    if key == "heightCm":
        return "cm"
    return ""


def _normalize_datetime_value(raw_text: str | None) -> tuple[str | None, str | None]:
    if raw_text is None:
        return None, "UNREADABLE_DATE"
    trimmed = raw_text.strip()
    if not trimmed:
        return None, "UNREADABLE_DATE"
    match = _DATETIME_CANONICAL_RE.match(trimmed)
    if match:
        year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
        hour = int(match.group(4)) if match.group(4) is not None else 0
        minute = int(match.group(5)) if match.group(5) is not None else 0
    else:
        dmy = _DATETIME_DMY_RE.match(trimmed)
        if not dmy:
            if re.search(r"\b\d{1,2}[./-]\d{1,2}\b", trimmed) and not re.search(r"\b\d{4}\b", trimmed):
                return None, "MISSING_YEAR_IN_DATE"
            return None, "AMBIGUOUS_MEASURED_AT"
        day, month, year = int(dmy.group(1)), int(dmy.group(2)), int(dmy.group(3))
        hour = int(dmy.group(4)) if dmy.group(4) is not None else 0
        minute = int(dmy.group(5)) if dmy.group(5) is not None else 0
    try:
        # Validate the report's local wall time; extraction must not invent a timezone.
        dt = datetime.combine(date(year, month, day), time(hour, minute))
    except ValueError:
        return None, "INVALID_DATE_VALUE"
    return dt.strftime("%Y-%m-%dT%H:%M"), None


def _normalize_number_field(
    key: str,
    field_def: dict[str, Any],
    raw_text: str | None,
    raw_unit: str | None,
) -> tuple[str | None, bool, str | None]:
    if raw_text is None or not raw_text.strip():
        return None, True, "UNREADABLE_FIELD"
    cleaned = raw_text.strip()
    number_token: str | None = None
    embedded_unit: str | None = None

    if _NUMBER_RE.match(cleaned):
        number_token = cleaned
    else:
        range_m = _NUMBER_WITH_RANGE_RE.match(cleaned)
        if range_m:
            number_token = range_m.group(1)
        elif key == "score":
            score_m = _SCORE_OVER_100_RE.match(cleaned)
            if score_m:
                number_token = score_m.group(1)
        if number_token is None:
            unit_m = _NUMBER_WITH_UNIT_RE.match(cleaned)
            if unit_m:
                number_token = unit_m.group(1)
                embedded_unit = unit_m.group(2)

    if number_token is None:
        return None, True, "INVALID_NUMBER_FORMAT"
    try:
        dec = Decimal(number_token.replace(",", "."))
    except InvalidOperation:
        return None, True, "INVALID_NUMBER_FORMAT"
    if not dec.is_finite():
        return None, True, "INVALID_NUMBER_FORMAT"

    expected_unit = _expected_unit_for_field(key, field_def)
    unit_in = (raw_unit or "").strip()
    if embedded_unit is not None:
        if not unit_in:
            unit_in = embedded_unit
        elif unit_in.lower() != embedded_unit.lower():
            return None, True, "CONFLICTING_UNIT"
    review_reason: str | None = None
    needs_review = False

    if unit_in:
        u_low = unit_in.lower()
        exp_low = expected_unit.lower()
        if exp_low == "kg":
            if u_low == "kg":
                pass
            elif u_low == "g":
                dec = dec / Decimal(1000)
                needs_review = True
                review_reason = "UNIT_CONVERTED_G_TO_KG"
            else:
                return None, True, "CONFLICTING_UNIT"
        elif exp_low == "l":
            if u_low == "l":
                pass
            elif u_low == "ml":
                dec = dec / Decimal(1000)
                needs_review = True
                review_reason = "UNIT_CONVERTED_ML_TO_L"
            else:
                return None, True, "CONFLICTING_UNIT"
        elif exp_low == "cm":
            if u_low == "cm":
                pass
            elif u_low == "m":
                dec = dec * Decimal(100)
                needs_review = True
                review_reason = "UNIT_CONVERTED_M_TO_CM"
            else:
                return None, True, "CONFLICTING_UNIT"
        elif exp_low:
            if u_low != exp_low:
                return None, True, "CONFLICTING_UNIT"
        else:
            return None, True, "UNEXPECTED_UNIT"

    val = float(dec)
    if not math.isfinite(val):
        return None, True, "INVALID_NUMBER_FORMAT"
    signed = bool(field_def.get("signed", False))
    positive = bool(field_def.get("positive", False))
    max_val = field_def.get("max")

    if not signed and dec < 0:
        return None, True, "NEGATIVE_NOT_ALLOWED"
    if positive and dec <= 0:
        return None, True, "POSITIVE_REQUIRED"
    if max_val is not None and dec > Decimal(str(max_val)):
        return None, True, "EXCEEDS_MAX_VALUE"

    return _format_decimal(dec), needs_review, review_reason


def normalize_inbody_extraction(raw: InbodyExtractModelOutput) -> InbodyNormalizedExtraction:
    warnings: list[InbodyExtractionWarning] = list(raw.warnings)
    unreadable: list[str] = list(dict.fromkeys(raw.unreadableFields))

    if raw.status in ("NOT_INBODY_REPORT", "NEEDS_BETTER_IMAGE", "OPERATIONAL_ERROR"):
        return InbodyNormalizedExtraction(
            status=raw.status,
            measuredAt=None,
            extractedFields={},
            observedFields={},
            history=[],
            unreadableFields=unreadable,
            warnings=warnings,
        )

    extracted: dict[str, str] = {}
    observed: dict[str, InbodyNormalizedField] = {}

    for key, obs in raw.fields.items():
        field_def = INBODY_FIELD_SCHEMA[key]
        ftype = field_def["type"]

        if ftype == "datetime-local":
            canon, err = _normalize_datetime_value(obs.rawText)
            if err:
                if key not in unreadable:
                    unreadable.append(key)
                warnings.append(InbodyExtractionWarning(code=err, fieldKey=key, message=f"Không xác định được ngày giờ đo hợp lệ ({err})."))
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=None, needsReview=True, reviewReason=err
                )
            else:
                extracted[key] = canon  # type: ignore[assignment]
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=canon, needsReview=False
                )
        elif ftype == "number":
            canon, needs_rev, reason = _normalize_number_field(key, field_def, obs.rawText, obs.rawUnit)
            if canon is None:
                if key not in unreadable:
                    unreadable.append(key)
                warnings.append(
                    InbodyExtractionWarning(
                        code=reason or "INVALID_NUMBER",
                        fieldKey=key,
                        message=f"Trường {key} không đủ căn cứ chuẩn hóa ({reason}).",
                    )
                )
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=None, needsReview=True, reviewReason=reason
                )
            else:
                extracted[key] = canon
                if reason:
                    warnings.append(
                        InbodyExtractionWarning(
                            code=reason,
                            fieldKey=key,
                            message=f"Trường {key} đã được chuyển đổi đơn vị sang {canon}.",
                        )
                    )
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText,
                    rawUnit=obs.rawUnit,
                    canonicalValue=canon,
                    needsReview=needs_rev,
                    reviewReason=reason,
                )
        elif ftype == "select":
            raw_opt = (obs.rawText or "").strip().lower()
            mapped = _SELECT_LABEL_MAP.get(raw_opt)
            valid_codes = {opt[0] for opt in field_def.get("options", [])}
            if mapped is None or mapped not in valid_codes:
                if key not in unreadable:
                    unreadable.append(key)
                warnings.append(
                    InbodyExtractionWarning(
                        code="UNMAPPED_ENUM_OPTION",
                        fieldKey=key,
                        message=f"Giá trị '{obs.rawText}' của {key} không khớp lựa chọn chuẩn.",
                    )
                )
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText,
                    rawUnit=obs.rawUnit,
                    canonicalValue=None,
                    needsReview=True,
                    reviewReason="UNMAPPED_ENUM_OPTION",
                )
            else:
                if mapped:
                    extracted[key] = mapped
                observed[key] = InbodyNormalizedField(
                    rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=mapped, needsReview=False
                )
        else:
            # text
            max_len = int(field_def.get("maxLength", 100))
            txt = (obs.rawText or "").strip()
            if txt:
                if len(txt) > max_len:
                    txt = txt[:max_len]
                    warnings.append(
                        InbodyExtractionWarning(
                            code="TEXT_TRUNCATED",
                            fieldKey=key,
                            message=f"Trường {key} vượt quá {max_len} ký tự, cần kiểm tra.",
                        )
                    )
                extracted[key] = txt
                observed[key] = InbodyNormalizedField(rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=txt)
            else:
                observed[key] = InbodyNormalizedField(rawText=obs.rawText, rawUnit=obs.rawUnit, canonicalValue=None)

    # Check reference range low <= high
    for key in list(extracted.keys()):
        if key.startswith("ref_") and key.endswith("_low"):
            high_key = key[:-4] + "_high"
            if high_key in extracted and Decimal(extracted[key]) > Decimal(extracted[high_key]):
                warnings.append(
                    InbodyExtractionWarning(
                        code="INVALID_REFERENCE_RANGE",
                        fieldKey=key,
                        message=f"Khoảng tham chiếu {key} lớn hơn {high_key}; cần người dùng kiểm tra.",
                    )
                )
                observed[key].needsReview = True
                observed[key].reviewReason = "INVALID_REFERENCE_RANGE"

    # Normalize measuredAt
    measured_at = extracted.get("measuredAt")
    if not measured_at and raw.measuredAtRaw:
        canon_dt, dt_err = _normalize_datetime_value(raw.measuredAtRaw)
        if canon_dt:
            measured_at = canon_dt
            extracted["measuredAt"] = canon_dt
        elif dt_err:
            if "measuredAt" not in unreadable:
                unreadable.append("measuredAt")
            warnings.append(
                InbodyExtractionWarning(
                    code=dt_err,
                    fieldKey="measuredAt",
                    message="Ngày đo trên phiếu thiếu năm hoặc không rõ ràng; không tự lấy ngày hiện tại.",
                )
            )

    # Normalize history rows (max 8)
    normalized_history: list[dict[str, str]] = []
    for idx, row in enumerate(raw.history):
        at_canon, at_err = _normalize_datetime_value(row.at)
        if not at_canon:
            warnings.append(
                InbodyExtractionWarning(
                    code=at_err or "INVALID_HISTORY_DATE",
                    fieldKey="history",
                    message=f"Dòng lịch sử #{idx + 1} có ngày giờ không hợp lệ.",
                )
            )
            continue
        clean_row: dict[str, str] = {"at": at_canon}
        for h_key in ("weightKg", "smmKg", "pbf"):
            raw_val = getattr(row, h_key)
            if raw_val is not None and raw_val.strip():
                h_def = {"type": "number", "positive": h_key != "pbf", "max": 100 if h_key == "pbf" else None}
                canon_h, _, _ = _normalize_number_field(h_key, h_def, raw_val, None)
                if canon_h is not None:
                    clean_row[h_key] = canon_h
                else:
                    warnings.append(
                        InbodyExtractionWarning(
                            code="INVALID_HISTORY_VALUE",
                            fieldKey="history",
                            message=f"Giá trị {h_key} ở dòng lịch sử #{idx + 1} không hợp lệ.",
                        )
                    )
        normalized_history.append(clean_row)

    effective_status: ExtractionStatus = raw.status
    if effective_status == "SUCCEEDED" and (not measured_at or unreadable):
        effective_status = "PARTIAL"

    return InbodyNormalizedExtraction(
        status=effective_status,
        measuredAt=measured_at,
        extractedFields=extracted,
        observedFields=observed,
        history=normalized_history,
        unreadableFields=unreadable,
        warnings=warnings,
    )
