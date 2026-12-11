from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.schemas.inbody_extract import (
    INBODY_FIELD_SCHEMA,
    InbodyExtractModelOutput,
    normalize_inbody_extraction,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SCHEMA_PATH = REPO_ROOT / "services/backend/src/main/resources/inbody-field-schema.json"
PYTHON_SCHEMA_PATH = REPO_ROOT / "services/ai-service/app/schemas/inbody_field_schema.json"
FIXTURE_PATH = REPO_ROOT / "services/backend/src/test/resources/fixtures/inbody-extraction-contract-fixtures.json"


def test_python_inbody_schema_has_no_drift_from_backend_source_of_truth() -> None:
    be_items = json.loads(BACKEND_SCHEMA_PATH.read_text(encoding="utf-8"))
    py_items = json.loads(PYTHON_SCHEMA_PATH.read_text(encoding="utf-8"))
    assert py_items == be_items
    assert len(INBODY_FIELD_SCHEMA) == len(be_items)


def test_shared_fixture_valid_full_extraction_normalizes_compatibly() -> None:
    fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    raw = InbodyExtractModelOutput.model_validate(fixtures["validFullExtraction"])
    norm = normalize_inbody_extraction(raw)

    assert norm.status == "PARTIAL"
    assert norm.measuredAt == "2026-12-06T09:15"
    for key, expected_val in fixtures["expectedCanonicalFull"].items():
        assert norm.extractedFields[key] == expected_val
    assert norm.extractedFields["bodyFatPercent"] == "0"
    assert "visceralFatLevel" not in norm.extractedFields
    assert len(norm.history) == 2
    assert norm.history[0]["weightKg"] == "73.2"


def test_missing_year_conflicting_unit_negative_and_unmapped_enum() -> None:
    fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    raw = InbodyExtractModelOutput.model_validate(fixtures["partialMissingYearAndAmbiguousUnits"])
    norm = normalize_inbody_extraction(raw)

    assert norm.status == "PARTIAL"
    assert norm.measuredAt is None
    assert norm.extractedFields == {}
    codes = {w.code for w in norm.warnings}
    assert {"MISSING_YEAR_IN_DATE", "CONFLICTING_UNIT", "NEGATIVE_NOT_ALLOWED", "UNMAPPED_ENUM_OPTION"} <= codes


def test_not_inbody_and_operational_error_reject_fields() -> None:
    fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    norm = normalize_inbody_extraction(InbodyExtractModelOutput.model_validate(fixtures["notInbodyReport"]))
    assert norm.status == "NOT_INBODY_REPORT"
    assert norm.extractedFields == {}

    with pytest.raises(ValidationError):
        InbodyExtractModelOutput.model_validate(
            {
                "status": "OPERATIONAL_ERROR",
                "fields": {"weightKg": {"rawText": "70", "rawUnit": "kg"}},
            }
        )


def test_rejects_unknown_keys_history_keys_in_fields_and_embedded_images() -> None:
    with pytest.raises(ValidationError):
        InbodyExtractModelOutput.model_validate(
            {"status": "SUCCEEDED", "fields": {"unknownKey": {"rawText": "10"}}}
        )
    with pytest.raises(ValidationError):
        InbodyExtractModelOutput.model_validate(
            {"status": "SUCCEEDED", "fields": {"pbf": {"rawText": "18"}}}
        )
    with pytest.raises(ValidationError):
        InbodyExtractModelOutput.model_validate(
            {
                "status": "SUCCEEDED",
                "fields": {"device": {"rawText": "data:image/jpeg;base64,/9j/4AAQ"}},
            }
        )


def test_normalizes_inline_units_parenthesized_ranges_score_and_four_digit_dates() -> None:
    raw = InbodyExtractModelOutput.model_validate(
        {
            "status": "PARTIAL",
            "measuredAtRaw": "06.12.2026 09:15",
            "fields": {
                "weightKg": {"rawText": "72,4 ( 60.0 ~ 75.0 )", "rawUnit": "kg"},
                "heightCm": {"rawText": "175.0cm", "rawUnit": "cm"},
                "bmrKcal": {"rawText": "1540 kcal", "rawUnit": "kcal"},
                "weightControlKg": {"rawText": "-2.5 kg", "rawUnit": "kg"},
                "muscleControlKg": {"rawText": "+1.8 kg", "rawUnit": "kg"},
                "score": {"rawText": "78 / 100 Points", "rawUnit": ""},
                "bodyFatMassKg": {"rawText": "0", "rawUnit": "kg"},
                "targetWeightKg": {"rawText": "150 lbs", "rawUnit": ""},
                "proteinKg": {"rawText": "~9.5", "rawUnit": "kg"},
            },
            "history": [
                {"at": "01.11.2026 08:30", "weightKg": "73.2", "smmKg": "32.5", "pbf": "17.5"}
            ],
        }
    )
    norm = normalize_inbody_extraction(raw)
    assert norm.measuredAt == "2026-12-06T09:15"
    assert norm.extractedFields["weightKg"] == "72.4"
    assert norm.extractedFields["heightCm"] == "175"
    assert norm.extractedFields["bmrKcal"] == "1540"
    assert norm.extractedFields["weightControlKg"] == "-2.5"
    assert norm.extractedFields["muscleControlKg"] == "1.8"
    assert norm.extractedFields["score"] == "78"
    assert norm.extractedFields["bodyFatMassKg"] == "0"
    assert "targetWeightKg" not in norm.extractedFields
    assert "proteinKg" not in norm.extractedFields
    assert "targetWeightKg" in norm.unreadableFields
    assert "proteinKg" in norm.unreadableFields
    assert norm.history == [{"at": "2026-11-01T08:30", "weightKg": "73.2", "smmKg": "32.5", "pbf": "17.5"}]
