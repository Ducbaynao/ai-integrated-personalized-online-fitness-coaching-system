"""Offline and guarded benchmark runner + metric engine for IMAGE-001 vs Multimodal LLM (IMG-02/05/06).

Important protocol notes:
- Current codebase has no multimodal image input in OpenAiAgentModelAdapter and
  recognize_exercise_image does not pass image pixels/base64 back to the LLM.
  Therefore Arm C in the current architecture is strictly named `C-text` and MUST NOT
  be treated as equivalent to `C-vision` (agent seeing both the image and classifier output).
- Paid live API calls and holdout evaluation are OFF by default (fail-closed).
- Operational failures (timeouts, invalid structured outputs, queue/provider errors) remain in
  the metric denominator and are never silently dropped.
"""

from __future__ import annotations

import argparse
import base64
import csv
import difflib
import hashlib
import html
import json
import math
import os
import random
import re
import struct
import subprocess
import sys
import time
import zlib
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal, Protocol

CANONICAL_LABELS_22: tuple[str, ...] = (
    "barbell biceps curl",
    "bench press",
    "chest fly machine",
    "deadlift",
    "decline bench press",
    "hammer curl",
    "hip thrust",
    "incline bench press",
    "lat pulldown",
    "lateral raise",
    "leg extension",
    "leg raises",
    "plank",
    "pull up",
    "push-up",
    "romanian deadlift",
    "russian twist",
    "shoulder press",
    "squat",
    "t bar row",
    "tricep dips",
    "tricep pushdown",
)
CANONICAL_LABEL_SET: frozenset[str] = frozenset(CANONICAL_LABELS_22)
DEFAULT_LABEL_VERSION = "IMAGE-001-v1"
DEFAULT_OUTPUT_ROOT = Path("reports") / "evaluation" / "exercise-image"

Evaluability = Literal["KNOWN_IN_CATALOG", "OUT_OF_CATALOG", "AMBIGUOUS", "UNREADABLE"]
SplitName = Literal["dev", "holdout"]
ArmName = Literal["A", "B", "C-text", "C-vision", "D"]
AttemptStatus = Literal["OK", "ABSTAIN", "TIMEOUT", "INVALID_OUTPUT", "ERROR", "NOT_IMPLEMENTED"]

_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
_SENSITIVE_HOST_PATH_RE = re.compile(r"(^[A-Za-z]:\\Users\\|^/Users/|^/home/)", re.IGNORECASE)
_REPO_ROOT = Path(__file__).resolve().parents[1]


class ManifestValidationError(ValueError):
    """Raised when benchmark dataset manifest violates schema or split hygiene."""


class HoldoutLockedError(PermissionError):
    """Raised when holdout evaluation is attempted without explicit authorization."""


class LiveApiDisabledError(PermissionError):
    """Raised when paid LLM execution is attempted without explicit opt-in and budget."""


class LiveBudgetExhaustedError(RuntimeError):
    """Raised fail-closed when live request count or conservative USD cap would be exceeded."""


class LeakageViolationError(AssertionError):
    """Raised when privileged ground truth or Arm B data leaks into Arm A input."""


@dataclass(frozen=True)
class ManifestCase:
    case_id: str
    image_sha256: str
    protected_uri: str
    source_group: str
    split: SplitName
    ground_truth: str | None
    evaluability: Evaluability
    slice_tags: list[str]
    consent_reference: str
    label_version: str


@dataclass(frozen=True)
class PredictionRecord:
    case_id: str
    arm: ArmName
    split: SplitName
    source_group: str
    evaluability: Evaluability
    ground_truth: str | None
    slice_tags: list[str]
    status: AttemptStatus
    abstained: bool
    predicted_label: str | None
    top3: list[dict[str, Any]]
    decision_kind: str
    reason_code: str
    latency_ms: float
    input_tokens: int | str
    output_tokens: int | str
    estimated_cost_usd: float | str
    model_id: str
    prompt_version: str
    error: str | None = None
    raw_metadata: dict[str, Any] = field(default_factory=dict)

    def to_json_dict(self) -> dict[str, Any]:
        return asdict(self)


class BenchmarkArm(Protocol):
    arm_name: ArmName
    model_id: str
    prompt_version: str

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord: ...


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _parse_manifest_entries(manifest_path: Path) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    raw_text = manifest_path.read_text(encoding="utf-8")
    if manifest_path.suffix.lower() == ".jsonl":
        items = [json.loads(line) for line in raw_text.splitlines() if line.strip()]
        return {"fixtureKind": "REAL_MANIFEST"}, items
    loaded = json.loads(raw_text)
    if isinstance(loaded, list):
        return {"fixtureKind": "REAL_MANIFEST"}, loaded
    if isinstance(loaded, dict) and isinstance(loaded.get("cases"), list):
        meta = {k: v for k, v in loaded.items() if k != "cases"}
        return meta, loaded["cases"]
    raise ManifestValidationError("Manifest must be a JSON object with 'cases', a JSON list, or JSONL.")


def validate_manifest_cases(
    raw_cases: list[dict[str, Any]],
    *,
    allow_host_paths: bool = False,
) -> list[ManifestCase]:
    if not raw_cases:
        raise ManifestValidationError("Manifest contains zero cases.")

    seen_ids: set[str] = set()
    sha_to_split: dict[str, str] = {}
    split_groups: dict[str, set[str]] = {"dev": set(), "holdout": set()}
    validated: list[ManifestCase] = []

    required_fields = (
        "case_id",
        "image_sha256",
        "protected_uri",
        "source_group",
        "split",
        "ground_truth",
        "evaluability",
        "slice_tags",
        "consent_reference",
        "label_version",
    )

    for idx, entry in enumerate(raw_cases):
        if not isinstance(entry, dict):
            raise ManifestValidationError(f"Case #{idx} is not an object.")
        missing = [k for k in required_fields if k not in entry]
        if missing:
            raise ManifestValidationError(f"Case #{idx} missing required fields: {missing}")

        case_id = str(entry["case_id"]).strip()
        if not case_id or case_id in seen_ids:
            raise ManifestValidationError(f"Duplicate or empty case_id: {case_id!r}")
        seen_ids.add(case_id)

        image_sha256 = str(entry["image_sha256"]).strip().lower()
        if not _SHA256_RE.match(image_sha256):
            raise ManifestValidationError(f"Case {case_id}: invalid image_sha256 {image_sha256!r}")

        protected_uri = str(entry["protected_uri"]).strip()
        if not protected_uri:
            raise ManifestValidationError(f"Case {case_id}: empty protected_uri")
        if not allow_host_paths and _SENSITIVE_HOST_PATH_RE.match(protected_uri):
            raise ManifestValidationError(
                f"Case {case_id}: protected_uri contains sensitive host user path ({protected_uri!r})"
            )

        source_group = str(entry["source_group"]).strip()
        if not source_group:
            raise ManifestValidationError(f"Case {case_id}: empty source_group")

        split = entry["split"]
        if split not in ("dev", "holdout"):
            raise ManifestValidationError(f"Case {case_id}: invalid split {split!r}")

        evaluability = entry["evaluability"]
        if evaluability not in ("KNOWN_IN_CATALOG", "OUT_OF_CATALOG", "AMBIGUOUS", "UNREADABLE"):
            raise ManifestValidationError(f"Case {case_id}: invalid evaluability {evaluability!r}")

        ground_truth = entry["ground_truth"]
        if evaluability == "KNOWN_IN_CATALOG":
            if ground_truth not in CANONICAL_LABEL_SET:
                raise ManifestValidationError(
                    f"Case {case_id}: KNOWN_IN_CATALOG ground_truth {ground_truth!r} not in 22 canonical labels."
                )
        elif ground_truth is not None and ground_truth in CANONICAL_LABEL_SET:
            raise ManifestValidationError(
                f"Case {case_id}: non-KNOWN evaluability {evaluability} cannot use canonical label {ground_truth!r}"
            )

        slice_tags_raw = entry["slice_tags"]
        if not isinstance(slice_tags_raw, list) or not all(isinstance(t, str) and t.strip() for t in slice_tags_raw):
            raise ManifestValidationError(f"Case {case_id}: slice_tags must be list of non-empty strings")

        consent_ref = str(entry["consent_reference"]).strip()
        label_ver = str(entry["label_version"]).strip()
        if not consent_ref or not label_ver:
            raise ManifestValidationError(f"Case {case_id}: empty consent_reference or label_version")

        prev_split = sha_to_split.get(image_sha256)
        if prev_split is not None and prev_split != split:
            raise ManifestValidationError(
                f"Image hash {image_sha256} appears in both {prev_split!r} and {split!r} splits."
            )
        sha_to_split[image_sha256] = split
        split_groups[split].add(source_group)

        validated.append(
            ManifestCase(
                case_id=case_id,
                image_sha256=image_sha256,
                protected_uri=protected_uri,
                source_group=source_group,
                split=split,
                ground_truth=ground_truth,
                evaluability=evaluability,
                slice_tags=[t.strip() for t in slice_tags_raw],
                consent_reference=consent_ref,
                label_version=label_ver,
            )
        )

    overlap = split_groups["dev"] & split_groups["holdout"]
    if overlap:
        raise ManifestValidationError(
            f"Source/person group overlap detected between dev and holdout splits: {sorted(overlap)}"
        )

    return validated


def load_manifest(
    manifest_path: Path,
    *,
    split_filter: Literal["dev", "holdout", "all"] = "dev",
    allow_holdout: bool = False,
    allow_host_paths: bool = False,
) -> tuple[dict[str, Any], list[ManifestCase]]:
    meta, raw_cases = _parse_manifest_entries(manifest_path)
    cases = validate_manifest_cases(raw_cases, allow_host_paths=allow_host_paths)

    if split_filter == "dev":
        selected = [c for c in cases if c.split == "dev"]
    elif split_filter == "holdout":
        if not allow_holdout:
            raise HoldoutLockedError("Holdout split is locked; pass --allow-holdout only when explicitly authorized.")
        selected = [c for c in cases if c.split == "holdout"]
    else:
        if any(c.split == "holdout" for c in cases) and not allow_holdout:
            raise HoldoutLockedError("Manifest contains holdout cases; pass --allow-holdout only when authorized.")
        selected = cases

    if not selected:
        raise ManifestValidationError(f"No cases match split_filter={split_filter!r}.")
    return meta, selected


def _resolve_image_bytes(case: ManifestCase, base_dir: Path) -> bytes:
    uri = case.protected_uri
    if uri.startswith(("http://", "https://", "s3://", "minio://")):
        raise ManifestValidationError(
            f"Case {case.case_id}: remote URI {uri!r} requires pre-fetched local mirror under --images-root."
        )
    candidate = Path(uri)
    if not candidate.is_absolute():
        candidate = (base_dir / candidate).resolve()
    data = candidate.read_bytes()
    actual_sha = sha256_hex(data)
    if actual_sha != case.image_sha256:
        raise ManifestValidationError(
            f"Case {case.case_id}: SHA-256 mismatch ({actual_sha} != {case.image_sha256})."
        )
    return data


def _encode_solid_rgb_png(width: int, height: int, rgb: tuple[int, int, int], stripe_rgb: tuple[int, int, int]) -> bytes:
    """Create a deterministic minimal valid RGB PNG without external image dependencies."""
    r0, g0, b0 = rgb
    r1, g1, b1 = stripe_rgb
    rows = bytearray()
    for y in range(height):
        rows.append(0)  # filter type 0
        for x in range(width):
            if (x // 16 + y // 16) % 2 == 0 and 32 <= x < width - 32 and 32 <= y < height - 32:
                rows.extend((r1, g1, b1))
            else:
                rows.extend((r0, g0, b0))

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(rows), level=6)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def create_synthetic_fixture_dataset(output_dir: Path) -> Path:
    """Generate a purely synthetic geometric PNG dev dataset for offline runner verification.

    Uses generic case_XXX.png filenames (no exercise labels in paths), distinct dev source_groups,
    and explicitly labels provenance as SYNTHETIC_FIXTURE_ONLY.
    """
    images_dir = output_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    specs: list[tuple[str, str, str | None, Evaluability, list[str], tuple[int, int, int], tuple[int, int, int]]] = [
        ("syn-001", "syn-grp-1", "bench press", "KNOWN_IN_CATALOG", ["synthetic_fixture", "barbell_upper"], (40, 80, 140), (220, 220, 220)),
        ("syn-002", "syn-grp-1", "squat", "KNOWN_IN_CATALOG", ["synthetic_fixture", "lower_body"], (60, 120, 60), (240, 200, 90)),
        ("syn-003", "syn-grp-2", "deadlift", "KNOWN_IN_CATALOG", ["synthetic_fixture", "hinge"], (120, 60, 50), (200, 200, 240)),
        ("syn-004", "syn-grp-2", "plank", "KNOWN_IN_CATALOG", ["synthetic_fixture", "core_floor"], (90, 90, 90), (180, 230, 180)),
        ("syn-005", "syn-grp-3", "pull up", "KNOWN_IN_CATALOG", ["synthetic_fixture", "bodyweight_pull"], (70, 50, 120), (230, 190, 140)),
        ("syn-006", "syn-grp-3", "push-up", "KNOWN_IN_CATALOG", ["synthetic_fixture", "core_floor"], (130, 90, 40), (210, 230, 250)),
        ("syn-007", "syn-grp-4", "OUT_OF_CATALOG", "OUT_OF_CATALOG", ["synthetic_fixture", "out_of_catalog"], (180, 40, 100), (255, 255, 180)),
        ("syn-008", "syn-grp-4", "AMBIGUOUS", "AMBIGUOUS", ["synthetic_fixture", "multi_equipment"], (30, 30, 30), (120, 120, 120)),
    ]

    cases: list[dict[str, Any]] = []
    for case_id, source_group, gt, evaluability, tags, bg, fg in specs:
        rel_path = f"images/{case_id}.png"
        png_bytes = _encode_solid_rgb_png(224, 224, bg, fg)
        (output_dir / rel_path).write_bytes(png_bytes)
        cases.append(
            {
                "case_id": case_id,
                "image_sha256": sha256_hex(png_bytes),
                "protected_uri": rel_path,
                "source_group": source_group,
                "split": "dev",
                "ground_truth": gt,
                "evaluability": evaluability,
                "slice_tags": tags,
                "consent_reference": "SYNTHETIC_FIXTURE_ONLY",
                "label_version": DEFAULT_LABEL_VERSION,
            }
        )

    manifest_path = output_dir / "manifest.json"
    manifest_payload = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "fixtureKind": "SYNTHETIC_FIXTURE_ONLY",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "labelVersion": DEFAULT_LABEL_VERSION,
        "notes": "Geometric PNG smoke fixtures only; NOT real exercise photography and never valid for accuracy claims.",
        "cases": cases,
    }
    _atomic_write_json(manifest_path, manifest_payload)
    return manifest_path


def build_arm_a_prompt() -> str:
    labels_bullet = ", ".join(CANONICAL_LABELS_22)
    return (
        "Classify the primary gym exercise shown in the attached image. "
        "Allowed closed-catalog labels (exact string match only): "
        f"[{labels_bullet}]. "
        "If the image shows an exercise outside those 22 classes, return UNKNOWN_OUT_OF_CATALOG. "
        "If the image is unreadable, cropped, occluded, or contains multiple conflicting exercises, "
        "return AMBIGUOUS_DEFER. "
        "Return strict JSON with keys: decision ('PREDICT'|'ABSTAIN_UNKNOWN'|'DEFER_AMBIGUOUS'), "
        "predicted_label (string or null), top3 (up to 3 candidate objects {label, score} or [])."
    )


def build_arm_a_input(case: ManifestCase, image_bytes: bytes, *, prompt_version: str = "arm-a-v1") -> dict[str, Any]:
    """Construct Arm A input payload strictly isolated from ground truth, filenames, and Arm B output."""
    b64_png = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "case_id": case.case_id,
        "image_sha256": case.image_sha256,
        "prompt_version": prompt_version,
        "prompt": build_arm_a_prompt(),
        "image_base64": b64_png,
    }
    assert_no_arm_a_leakage(payload, case)
    return payload


def assert_no_arm_a_leakage(
    payload: dict[str, Any],
    case: ManifestCase,
    b_record: PredictionRecord | None = None,
) -> None:
    """Fail closed if privileged metadata, answer-revealing paths, or Arm B output reaches Arm A."""
    forbidden_keys = {"ground_truth", "evaluability", "source_group", "split", "protected_uri", "consent_reference", "b_output", "top3_from_b"}
    if forbidden_keys & set(payload.keys()):
        raise LeakageViolationError(f"Arm A payload contains forbidden keys: {sorted(forbidden_keys & set(payload.keys()))}")

    # Inspect serialized text excluding image_base64 and the static closed-catalog prompt list
    inspect_dict = {k: v for k, v in payload.items() if k not in ("image_base64", "prompt")}
    serialized = json.dumps(inspect_dict, ensure_ascii=False).lower()
    if case.protected_uri.lower() in serialized:
        raise LeakageViolationError("Arm A payload leaks protected_uri.")
    if case.ground_truth and case.ground_truth.lower() in serialized:
        raise LeakageViolationError("Arm A payload leaks ground_truth outside allowed prompt catalog.")
    if b_record is not None:
        if b_record.model_id and b_record.model_id.lower() in serialized:
            raise LeakageViolationError("Arm A payload leaks Arm B model_id.")
        sha = str(b_record.raw_metadata.get("modelSha256") or "").lower()
        if sha and sha in serialized:
            raise LeakageViolationError("Arm A payload leaks Arm B modelSha256.")


def build_arm_d_template() -> str:
    """Return canonical Arm D prompt suffix template with <top3_candidates> placeholder for freeze hashing."""
    return (
        f"{build_arm_a_prompt()} "
        "Additional hint from closed-catalog classifier IMAGE-001 "
        "(scoreType=uncalibrated_softmax; may be wrong): [<top3_candidates>]. "
        "Verify directly against the attached image. Do NOT blindly trust these candidates and "
        "you are NOT forced to pick from top-3: you may choose ANY of the 22 canonical labels, "
        "return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK) if uncertain."
    )


def build_arm_d_prompt(b_record: PredictionRecord) -> str:
    """Build Arm D multimodal prompt combining independent image verification with non-binding B top-3 hints."""
    cand_parts = [f"{item['label']} ({float(item['score']):.4f})" for item in b_record.top3[:3]]
    cand_str = ", ".join(cand_parts) if cand_parts else "none"
    return build_arm_d_template().replace("<top3_candidates>", cand_str)


def build_arm_d_input(
    case: ManifestCase,
    image_bytes: bytes,
    b_record: PredictionRecord,
    *,
    prompt_version: str = "arm-d-v1",
) -> dict[str, Any]:
    """Construct Arm D input payload combining image bytes + IMAGE-001 top3 without leaking ground_truth."""
    b64_png = base64.b64encode(image_bytes).decode("ascii")
    top3_hint = [
        {"label": str(item["label"]), "score": float(item["score"])}
        for item in b_record.top3[:3]
    ]
    payload = {
        "case_id": case.case_id,
        "image_sha256": case.image_sha256,
        "prompt_version": prompt_version,
        "prompt": build_arm_d_prompt(b_record),
        "classifier_hint": {
            "modelVersion": b_record.model_id,
            "scoreType": "uncalibrated_softmax",
            "top3": top3_hint,
        },
        "image_base64": b64_png,
    }
    assert_no_arm_d_leakage(payload, case)
    return payload


def assert_no_arm_d_leakage(payload: dict[str, Any], case: ManifestCase) -> None:
    """Fail closed if ground_truth, protected_uri, or correctness metadata leaks into Arm D input."""
    forbidden_keys = {
        "ground_truth",
        "evaluability",
        "source_group",
        "split",
        "protected_uri",
        "consent_reference",
        "correct",
    }
    if forbidden_keys & set(payload.keys()):
        raise LeakageViolationError(
            f"Arm D payload contains forbidden keys: {sorted(forbidden_keys & set(payload.keys()))}"
        )
    inspect_dict = {k: v for k, v in payload.items() if k not in ("image_base64", "prompt", "classifier_hint")}
    serialized = json.dumps(inspect_dict, ensure_ascii=False).lower()
    if case.protected_uri.lower() in serialized:
        raise LeakageViolationError("Arm D payload leaks protected_uri.")
    if case.ground_truth and case.ground_truth.lower() in serialized:
        raise LeakageViolationError("Arm D payload leaks ground_truth outside allowed prompt/hints.")


class MockOfflineArm:
    """Deterministic offline mock for Arm A, B, C-text, or D dry-run and fault-injection tests."""

    def __init__(
        self,
        arm_name: Literal["A", "B", "C-text", "D"],
        *,
        model_id: str = "mock-offline-v1",
        prompt_version: str = "offline-mock-v1",
        overrides: dict[str, dict[str, Any]] | None = None,
    ) -> None:
        self.arm_name = arm_name
        self.model_id = model_id
        self.prompt_version = prompt_version
        self._overrides = overrides or {}

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord:
        t0 = time.perf_counter()
        if self.arm_name == "A":
            _ = build_arm_a_input(case, image_bytes, prompt_version=self.prompt_version)
        elif self.arm_name == "D":
            if b_record is None:
                raise ValueError("Arm D requires b_record from Arm B.")
            _ = build_arm_d_input(case, image_bytes, b_record, prompt_version=self.prompt_version)

        override = self._overrides.get(case.case_id)
        if override is not None:
            status: AttemptStatus = override.get("status", "OK")
            abstained = bool(override.get("abstained", status != "OK"))
            pred = override.get("predicted_label")
            top3 = list(override.get("top3") or ([] if pred is None else [{"label": pred, "score": 0.8}]))
            decision_kind = override.get("decision_kind", "PREDICT" if status == "OK" and not abstained else "ABSTAIN_UNKNOWN")
            reason_code = override.get("reason_code", "NONE" if status == "OK" else status)
            error = override.get("error")
        elif self.arm_name == "C-text" and b_record is not None:
            # Current codebase C-text strictly uses B's text observation without seeing pixels
            if b_record.status in ("TIMEOUT", "ERROR", "INVALID_OUTPUT"):
                status = b_record.status
                abstained = True
                pred = None
                top3 = []
                decision_kind = "OPERATIONAL_FAILURE"
                reason_code = b_record.reason_code
                error = f"propagated_from_B:{b_record.reason_code}"
            elif b_record.abstained:
                status = "ABSTAIN"
                abstained = True
                pred = None
                top3 = b_record.top3
                decision_kind = "ABSTAIN_UNKNOWN"
                reason_code = b_record.reason_code
                error = None
            else:
                status = "OK"
                abstained = False
                pred = b_record.predicted_label
                top3 = b_record.top3
                decision_kind = "PREDICT"
                reason_code = "NONE"
                error = None
        elif self.arm_name == "D" and b_record is not None:
            # Deterministic offline mock D: occasionally flips outside B's top3 to test metric logic
            digest_idx = int(hashlib.sha256(f"D:{case.image_sha256}".encode()).hexdigest()[:8], 16)
            if digest_idx % 11 == 0:
                status, abstained, pred = "ABSTAIN", True, None
                top3 = b_record.top3
                decision_kind, reason_code, error = "DEFER_AMBIGUOUS", "MOCK_D_DEFER", None
            elif digest_idx % 7 == 0:
                alt = CANONICAL_LABELS_22[digest_idx % len(CANONICAL_LABELS_22)]
                status, abstained, pred = "OK", False, alt
                top3 = [{"label": alt, "score": 0.72}]
                decision_kind, reason_code, error = "PREDICT", "NONE", None
            else:
                status, abstained, pred = "OK", False, b_record.predicted_label
                top3 = b_record.top3
                decision_kind, reason_code, error = "PREDICT", "NONE", None
        else:
            # Deterministic offline hash-mapped mock prediction for Arm A smoke verification
            digest_idx = int(hashlib.sha256(f"{self.arm_name}:{case.image_sha256}".encode()).hexdigest()[:8], 16)
            if case.evaluability == "OUT_OF_CATALOG":
                status, abstained, pred = "ABSTAIN", True, None
                top3 = []
                decision_kind, reason_code, error = "ABSTAIN_UNKNOWN", "OUT_OF_CATALOG_MOCK", None
            elif case.evaluability in ("AMBIGUOUS", "UNREADABLE"):
                status, abstained, pred = "ABSTAIN", True, None
                top3 = []
                decision_kind, reason_code, error = "DEFER_AMBIGUOUS", "AMBIGUOUS_MOCK", None
            else:
                lbl1 = CANONICAL_LABELS_22[digest_idx % len(CANONICAL_LABELS_22)]
                lbl2 = CANONICAL_LABELS_22[(digest_idx + 1) % len(CANONICAL_LABELS_22)]
                lbl3 = CANONICAL_LABELS_22[(digest_idx + 2) % len(CANONICAL_LABELS_22)]
                status, abstained, pred = "OK", False, lbl1
                top3 = [
                    {"label": lbl1, "score": 0.65},
                    {"label": lbl2, "score": 0.25},
                    {"label": lbl3, "score": 0.10},
                ]
                decision_kind, reason_code, error = "PREDICT", "NONE", None

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return PredictionRecord(
            case_id=case.case_id,
            arm=self.arm_name,
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status=status,
            abstained=abstained,
            predicted_label=pred,
            top3=top3,
            decision_kind=decision_kind,
            reason_code=reason_code,
            latency_ms=latency_ms,
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd="UNKNOWN",
            model_id=self.model_id,
            prompt_version=self.prompt_version,
            error=error,
            raw_metadata={"mock": True},
        )


class GuardedLiveVisionArm:
    """Placeholder guard for future authorized Arm A / Arm D live multimodal benchmark."""

    def __init__(
        self,
        *,
        arm_name: Literal["A", "D"] = "A",
        model_id: str,
        prompt_version: str = "arm-a-v1",
        live_enabled: bool = False,
    ) -> None:
        self.arm_name: ArmName = arm_name
        self.model_id = model_id
        self.prompt_version = prompt_version
        self.live_enabled = live_enabled

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord:
        if not self.live_enabled:
            raise LiveApiDisabledError(
                "Live paid LLM vision benchmark is disabled by default; requires explicit --allow-live-api, "
                "frozen protocol, API credentials, max request cap, and budget limit."
            )
        if self.arm_name == "D":
            if b_record is None:
                raise ValueError("Arm D requires b_record from Arm B.")
            _ = build_arm_d_input(case, image_bytes, b_record, prompt_version=self.prompt_version)
        else:
            _ = build_arm_a_input(case, image_bytes, prompt_version=self.prompt_version)
        raise NotImplementedError("Live vision provider call requires approved budget and live runner enablement.")


class UnimplementedCVisionArm:
    """Explicit placeholder proving Arm C-vision does not exist in current codebase."""

    arm_name: ArmName = "C-vision"
    model_id = "unimplemented-c-vision"
    prompt_version = "none"

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord:
        return PredictionRecord(
            case_id=case.case_id,
            arm="C-vision",
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status="NOT_IMPLEMENTED",
            abstained=True,
            predicted_label=None,
            top3=[],
            decision_kind="NOT_IMPLEMENTED",
            reason_code="C_VISION_NOT_SUPPORTED_IN_CODEBASE",
            latency_ms=0.0,
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
            model_id=self.model_id,
            prompt_version=self.prompt_version,
            error="Current OpenAiAgentModelAdapter and recognize_exercise_image only support C-text.",
        )


class StandaloneImage001Arm:
    """Arm B: runs real ExerciseImageAdapter or injected predictor with optional threshold abstention."""

    arm_name: ArmName = "B"
    prompt_version = "classifier-closed-22"

    def __init__(
        self,
        *,
        predictor: Any | None = None,
        bundle_dir: Path | None = None,
        expected_model_sha256: str | None = None,
        top1_min: float | None = None,
        margin_min: float | None = None,
    ) -> None:
        self.top1_min = top1_min
        self.margin_min = margin_min
        self._load_ms: float = 0.0
        self.model_id = "IMAGE-001"
        if predictor is not None:
            self._predictor = predictor
        else:
            if bundle_dir is None:
                raise ValueError("StandaloneImage001Arm requires either predictor or bundle_dir.")
            self._predictor = self._load_real_adapter(bundle_dir, expected_model_sha256)

    def _load_real_adapter(self, bundle_dir: Path, expected_sha: str | None) -> Any:
        ai_root = _REPO_ROOT / "services" / "ai-service"
        if str(ai_root) not in sys.path:
            sys.path.insert(0, str(ai_root))
        from app.services.exercise_image_adapter import ExerciseImageAdapter

        t0 = time.perf_counter()
        adapter = ExerciseImageAdapter(
            bundle_dir=bundle_dir,
            device="cpu",
            expected_model_sha256=expected_sha or None,
            model_version="IMAGE-001",
        )
        adapter.load()
        self._load_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return adapter

    @property
    def load_ms(self) -> float:
        return self._load_ms

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord:
        t0 = time.perf_counter()
        try:
            raw = self._predictor.predict_bytes(image_bytes)
        except TimeoutError as exc:
            return self._error_record(case, "TIMEOUT", "TIMEOUT", str(exc), (time.perf_counter() - t0) * 1000.0)
        except Exception as exc:  # noqa: BLE001 - benchmark records arbitrary adapter errors into predictions.jsonl
            return self._error_record(
                case, "ERROR", type(exc).__name__, f"{type(exc).__name__}: {exc}", (time.perf_counter() - t0) * 1000.0
            )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        raw_top3 = raw.get("top3") if isinstance(raw, dict) else None
        if not isinstance(raw_top3, list) or not raw_top3:
            return self._error_record(case, "INVALID_OUTPUT", "INVALID_PAYLOAD", "Missing non-empty top3", latency_ms)

        top3 = [{"label": str(item["label"]), "score": float(item["score"])} for item in raw_top3[:3]]
        top1_label = top3[0]["label"]
        top1_score = top3[0]["score"]
        margin = top1_score - (top3[1]["score"] if len(top3) > 1 else 0.0)

        abstain_reason: str | None = None
        if self.top1_min is not None and top1_score < self.top1_min:
            abstain_reason = "BELOW_TOP1_THRESHOLD"
        elif self.margin_min is not None and margin < self.margin_min:
            abstain_reason = "BELOW_MARGIN_THRESHOLD"

        if abstain_reason is not None:
            return PredictionRecord(
                case_id=case.case_id,
                arm="B",
                split=case.split,
                source_group=case.source_group,
                evaluability=case.evaluability,
                ground_truth=case.ground_truth,
                slice_tags=case.slice_tags,
                status="ABSTAIN",
                abstained=True,
                predicted_label=None,
                top3=top3,
                decision_kind="ABSTAIN_UNKNOWN",
                reason_code=abstain_reason,
                latency_ms=latency_ms,
                input_tokens=0,
                output_tokens=0,
                estimated_cost_usd=0.0,
                model_id=str(raw.get("modelVersion", "IMAGE-001")),
                prompt_version=self.prompt_version,
                raw_metadata={
                    "modelSha256": raw.get("modelSha256"),
                    "scoreType": raw.get("scoreType"),
                    "top1Score": top1_score,
                    "marginTop1Top2": margin,
                },
            )

        return PredictionRecord(
            case_id=case.case_id,
            arm="B",
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status="OK",
            abstained=False,
            predicted_label=top1_label,
            top3=top3,
            decision_kind="PREDICT",
            reason_code="NONE",
            latency_ms=latency_ms,
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
            model_id=str(raw.get("modelVersion", "IMAGE-001")),
            prompt_version=self.prompt_version,
            raw_metadata={
                "modelSha256": raw.get("modelSha256"),
                "scoreType": raw.get("scoreType"),
                "top1Score": top1_score,
                "marginTop1Top2": margin,
            },
        )

    def _error_record(
        self,
        case: ManifestCase,
        status: AttemptStatus,
        reason_code: str,
        error: str,
        latency_ms: float,
    ) -> PredictionRecord:
        return PredictionRecord(
            case_id=case.case_id,
            arm="B",
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status=status,
            abstained=True,
            predicted_label=None,
            top3=[],
            decision_kind="OPERATIONAL_FAILURE",
            reason_code=reason_code,
            latency_ms=round(latency_ms, 3),
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
            model_id=self.model_id,
            prompt_version=self.prompt_version,
            error=error,
        )


def _is_valid_prediction(rec: PredictionRecord) -> bool:
    return rec.status == "OK" and not rec.abstained and rec.predicted_label in CANONICAL_LABEL_SET


def _dedup_top3_labels(rec: PredictionRecord) -> list[str]:
    if rec.status in ("TIMEOUT", "INVALID_OUTPUT", "ERROR", "NOT_IMPLEMENTED"):
        return []
    seen: set[str] = set()
    out: list[str] = []
    for item in rec.top3:
        lbl = item.get("label") if isinstance(item, dict) else None
        if isinstance(lbl, str) and lbl in CANONICAL_LABEL_SET and lbl not in seen:
            seen.add(lbl)
            out.append(lbl)
            if len(out) == 3:
                break
    return out


def _percentile(sorted_vals: list[float], pct: float) -> float | None:
    if not sorted_vals:
        return None
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    pos = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = math.floor(pos)
    hi = math.ceil(pos)
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] + (pos - lo) * (sorted_vals[hi] - sorted_vals[lo])


def compute_arm_metrics(records: list[PredictionRecord]) -> dict[str, Any]:
    """Compute exact IMG-02/roadmap §4 metrics for one arm over a slice of PredictionRecords."""
    known = [r for r in records if r.evaluability == "KNOWN_IN_CATALOG"]
    ooc = [r for r in records if r.evaluability == "OUT_OF_CATALOG"]
    ambig = [r for r in records if r.evaluability in ("AMBIGUOUS", "UNREADABLE")]

    n_known = len(known)
    correct_top1 = sum(1 for r in known if _is_valid_prediction(r) and r.predicted_label == r.ground_truth)
    top3_hits = sum(1 for r in known if r.ground_truth in _dedup_top3_labels(r))
    covered_known = [r for r in known if _is_valid_prediction(r)]
    coverage = (len(covered_known) / n_known) if n_known > 0 else None
    selective_acc = (correct_top1 / len(covered_known)) if covered_known else None

    # 22-class Macro-F1 (abstentions and failures remain FN in denominator; 0 predictions -> F1=0)
    per_class_f1: dict[str, float] = {}
    per_class_metrics: dict[str, dict[str, Any]] = {}
    confusion: dict[str, dict[str, int]] = {lbl: {} for lbl in CANONICAL_LABELS_22}
    confusion_pairs: dict[tuple[str, str], int] = {}
    for r in known:
        gt = r.ground_truth
        assert gt in CANONICAL_LABEL_SET
        bucket = r.predicted_label if _is_valid_prediction(r) and r.predicted_label else "__ABSTAIN_OR_FAIL__"
        confusion[gt][bucket] = confusion[gt].get(bucket, 0) + 1
        if bucket != gt:
            confusion_pairs[(gt, bucket)] = confusion_pairs.get((gt, bucket), 0) + 1

    weighted_f1_sum = 0.0
    for lbl in CANONICAL_LABELS_22:
        cls_known = [r for r in known if r.ground_truth == lbl]
        support = len(cls_known)
        tp = sum(1 for r in cls_known if _is_valid_prediction(r) and r.predicted_label == lbl)
        fp = sum(1 for r in known if r.ground_truth != lbl and _is_valid_prediction(r) and r.predicted_label == lbl)
        fn = support - tp
        predicted_cnt = tp + fp
        precision = (tp / predicted_cnt) if predicted_cnt > 0 else 0.0
        recall = (tp / support) if support > 0 else 0.0
        if predicted_cnt == 0 or (2 * tp + fp + fn) == 0:
            f1_val = 0.0
        else:
            f1_val = (2.0 * tp) / (2.0 * tp + fp + fn)
        cls_top3_hits = sum(1 for r in cls_known if lbl in _dedup_top3_labels(r))
        per_class_f1[lbl] = f1_val
        weighted_f1_sum += f1_val * support
        per_class_metrics[lbl] = {
            "support": support,
            "predicted": predicted_cnt,
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "precision": precision,
            "recall": recall,
            "f1": f1_val,
            "top3_hits": cls_top3_hits,
            "top3_hit_rate": (cls_top3_hits / support) if support > 0 else None,
        }

    macro_f1 = (sum(per_class_f1.values()) / len(CANONICAL_LABELS_22)) if n_known > 0 else None
    weighted_f1 = (weighted_f1_sum / n_known) if n_known > 0 else None
    top_confusions = [
        {"ground_truth": gt, "predicted": pred, "count": cnt}
        for (gt, pred), cnt in sorted(confusion_pairs.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))
    ]

    ooc_false_accepts = sum(1 for r in ooc if _is_valid_prediction(r))
    ooc_far = (ooc_false_accepts / len(ooc)) if ooc else None

    ambig_defers = sum(1 for r in ambig if r.status == "ABSTAIN" and r.abstained)
    ambig_defer_rate = (ambig_defers / len(ambig)) if ambig else None

    latencies = sorted(float(r.latency_ms) for r in records)
    cost_values = [r.estimated_cost_usd for r in records]
    if any(c == "UNKNOWN" for c in cost_values):
        total_cost: float | str = "UNKNOWN"
    else:
        total_cost = round(sum(float(c) for c in cost_values), 6)

    in_tokens = "UNKNOWN" if any(r.input_tokens == "UNKNOWN" for r in records) else sum(int(r.input_tokens) for r in records)
    out_tokens = "UNKNOWN" if any(r.output_tokens == "UNKNOWN" for r in records) else sum(int(r.output_tokens) for r in records)

    return {
        "total_cases": len(records),
        "known_cases": n_known,
        "known_correct_top1_count": correct_top1,
        "known_top3_hit_count": top3_hits,
        "out_of_catalog_cases": len(ooc),
        "ambiguous_unreadable_cases": len(ambig),
        "known_top1_accuracy": (correct_top1 / n_known) if n_known > 0 else None,
        "known_top3_hit_rate": (top3_hits / n_known) if n_known > 0 else None,
        "known_macro_f1_22": macro_f1,
        "known_weighted_f1_22": weighted_f1,
        "per_class_f1": per_class_f1,
        "per_class_metrics": per_class_metrics,
        "confusion_matrix_known": confusion,
        "top_confusions": top_confusions,
        "out_of_catalog_false_acceptance_rate": ooc_far,
        "ambiguous_correct_defer_rate": ambig_defer_rate,
        "known_coverage": coverage,
        "known_selective_accuracy": selective_acc,
        "operational": {
            "ok_count": sum(1 for r in records if r.status == "OK"),
            "abstain_count": sum(1 for r in records if r.status == "ABSTAIN"),
            "timeout_count": sum(1 for r in records if r.status == "TIMEOUT"),
            "invalid_output_count": sum(1 for r in records if r.status == "INVALID_OUTPUT"),
            "error_count": sum(1 for r in records if r.status == "ERROR"),
            "not_implemented_count": sum(1 for r in records if r.status == "NOT_IMPLEMENTED"),
            "latency_ms_min": latencies[0] if latencies else None,
            "latency_ms_mean": (sum(latencies) / len(latencies)) if latencies else None,
            "latency_ms_p50": _percentile(latencies, 50.0),
            "latency_ms_p95": _percentile(latencies, 95.0),
            "latency_ms_p99": _percentile(latencies, 99.0),
            "latency_ms_max": latencies[-1] if latencies else None,
            "total_input_tokens": in_tokens,
            "total_output_tokens": out_tokens,
            "total_estimated_cost_usd": total_cost,
        },
    }


def compute_paired_comparison(
    baseline_a: list[PredictionRecord],
    candidate_x: list[PredictionRecord],
    *,
    bootstrap_seed: int = 20261201,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    """Compare candidate arm (B or C-text) against Arm A on paired KNOWN_IN_CATALOG cases."""
    a_by_id = {r.case_id: r for r in baseline_a if r.evaluability == "KNOWN_IN_CATALOG"}
    x_by_id = {r.case_id: r for r in candidate_x if r.evaluability == "KNOWN_IN_CATALOG"}
    if set(a_by_id.keys()) != set(x_by_id.keys()):
        raise ValueError("Paired comparison requires identical known case_id sets for Arm A and Arm X.")
    case_ids = sorted(a_by_id.keys())
    if not case_ids:
        raise ValueError("Paired comparison requires at least one KNOWN_IN_CATALOG case.")

    both_right = 0
    only_a = 0
    only_x = 0
    both_wrong = 0
    grouped_outcomes: dict[str, list[tuple[int, int]]] = {}

    for cid in case_ids:
        ra = a_by_id[cid]
        rx = x_by_id[cid]
        ca = 1 if (_is_valid_prediction(ra) and ra.predicted_label == ra.ground_truth) else 0
        cx = 1 if (_is_valid_prediction(rx) and rx.predicted_label == rx.ground_truth) else 0
        if ca == 1 and cx == 1:
            both_right += 1
        elif ca == 1 and cx == 0:
            only_a += 1
        elif ca == 0 and cx == 1:
            only_x += 1
        else:
            both_wrong += 1
        grouped_outcomes.setdefault(ra.source_group, []).append((ca, cx))

    n = len(case_ids)
    acc_a = (both_right + only_a) / n
    acc_x = (both_right + only_x) / n
    delta_pp = 100.0 * (acc_x - acc_a)
    if acc_a == 1.0:
        rer: float | str = "N/A"
    else:
        rer = 100.0 * (acc_x - acc_a) / (1.0 - acc_a)

    group_keys = sorted(grouped_outcomes.keys())
    rng = random.Random(bootstrap_seed)
    boot_deltas: list[float] = []
    n_groups = len(group_keys)
    for _ in range(bootstrap_iterations):
        sum_a = 0
        sum_x = 0
        total_items = 0
        for g in rng.choices(group_keys, k=n_groups):
            for ca, cx in grouped_outcomes[g]:
                sum_a += ca
                sum_x += cx
                total_items += 1
        boot_deltas.append(100.0 * ((sum_x / total_items) - (sum_a / total_items)))

    boot_deltas.sort()
    return {
        "n_known_paired": n,
        "acc_a": acc_a,
        "acc_x": acc_x,
        "delta_percentage_points": delta_pp,
        "relative_error_reduction_pct": rer,
        "paired_counts": {
            "both_right": both_right,
            "only_a": only_a,
            "only_x": only_x,
            "both_wrong": both_wrong,
        },
        "cluster_bootstrap": {
            "seed": bootstrap_seed,
            "bootstrap_iterations": bootstrap_iterations,
            "group_count": n_groups,
            "delta_pp_ci95_low": _percentile(boot_deltas, 2.5),
            "delta_pp_ci95_high": _percentile(boot_deltas, 97.5),
        },
    }


def _atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(content, encoding="utf-8")
    tmp.replace(path)


def _atomic_write_json(path: Path, obj: Any) -> None:
    _atomic_write_text(path, json.dumps(obj, indent=2, ensure_ascii=False) + "\n")


def _try_git_head() -> str:
    try:
        res = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=str(_REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip()
    except OSError:
        pass
    return "UNKNOWN"


def render_markdown_report(
    *,
    run_id: str,
    manifest_meta: dict[str, Any],
    summary: dict[str, Any],
) -> str:
    fixture_kind = manifest_meta.get("fixtureKind", "REAL_MANIFEST")
    is_synthetic = fixture_kind == "SYNTHETIC_FIXTURE_ONLY"
    is_internal_pilot = fixture_kind == "INTERNAL_PILOT_NOT_NEW_HOLDOUT"
    is_external_dev_pilot = fixture_kind == "EXTERNAL_DEV_PILOT_PROVISIONAL"
    arm_models = summary.get("arm_models") or {}
    lines = [
        f"# Exercise Image Benchmark Report ({run_id})",
        "",
        f"- **Fixture / Dataset Kind:** `{fixture_kind}`"
        + (" (**SYNTHETIC FIXTURE ONLY — DO NOT USE FOR PRODUCTION QUALITY CONCLUSIONS**)" if is_synthetic else "")
        + (" (**INTERNAL PILOT ON ALREADY-ANALYZED TEST SET — NOT A NEW INDEPENDENT HOLDOUT**)" if is_internal_pilot else "")
        + (
            " (**EXTERNAL DEV PILOT ON fitness.v1i.coco/train — PROVISIONAL SINGLE-REVIEWER LABELS; 2/22 KNOWN + 4 OOC; NOT FINAL HOLDOUT**)"
            if is_external_dev_pilot
            else ""
        ),
        f"- **Split Executed:** `{summary['split_filter']}` (`cases={summary['case_count']}`)",
        "- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)",
        f"- **Live Paid API Enabled:** `{summary['live_api_enabled']}`"
        + (" (**OFFLINE MOCK LLM ARMS ONLY — DO NOT USE MOCK NUMBERS FOR LLM QUALITY**)" if not summary["live_api_enabled"] else ""),
        "",
        "## Per-Arm Metrics",
        "",
        "| Arm (Model) | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Latency p50/p95 (ms) | Est Cost (USD) | Timeouts/Invalid/Err |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    def _fmt_pct(v: float | None) -> str:
        return "N/A" if v is None else f"{v * 100:.1f}%"

    for arm_name, m in summary["arms"].items():
        ops = m["operational"]
        fail_cnt = ops["timeout_count"] + ops["invalid_output_count"] + ops["error_count"]
        model_label = f"`{arm_name}` (`{arm_models.get(arm_name, 'unknown')}`)" if arm_name in arm_models else f"`{arm_name}`"
        p50 = "N/A" if ops["latency_ms_p50"] is None else f"{ops['latency_ms_p50']:.2f}"
        p95 = "N/A" if ops["latency_ms_p95"] is None else f"{ops['latency_ms_p95']:.2f}"
        cost_val = ops["total_estimated_cost_usd"]
        lines.append(
            f"| {model_label} | {_fmt_pct(m['known_top1_accuracy'])} | {_fmt_pct(m['known_top3_hit_rate'])} | "
            f"{_fmt_pct(m['known_macro_f1_22'])} | {_fmt_pct(m['out_of_catalog_false_acceptance_rate'])} | "
            f"{_fmt_pct(m['ambiguous_correct_defer_rate'])} | {_fmt_pct(m['known_coverage'])} | "
            f"{_fmt_pct(m['known_selective_accuracy'])} | {p50}/{p95} | `{cost_val}` | {fail_cnt} ({ops['timeout_count']}/{ops['invalid_output_count']}/{ops['error_count']}) |"
        )

    if summary.get("paired_vs_a"):
        lines.extend(["", "## Paired Comparisons vs Arm A", ""])
        for comp_name, c in summary["paired_vs_a"].items():
            ci = c["cluster_bootstrap"]
            pc = c["paired_counts"]
            rer = c["relative_error_reduction_pct"]
            rer_s = "N/A" if rer == "N/A" else f"{rer:.2f}%"
            lines.append(
                f"- **{comp_name}**: Delta={c['delta_percentage_points']:+.2f} pp, "
                f"95% Cluster Bootstrap CI=[{ci['delta_pp_ci95_low']:+.2f}, {ci['delta_pp_ci95_high']:+.2f}] pp "
                f"(seed={ci['seed']}, iterations={ci['bootstrap_iterations']}, groups={ci['group_count']}), "
                f"RER={rer_s}, paired_counts(both_right={pc['both_right']}, only_a={pc['only_a']}, only_x={pc['only_x']}, both_wrong={pc['both_wrong']})."
            )

    if summary.get("pilot_abd"):
        lines.extend(["", "## Pilot A vs B (IMAGE-001) vs D (LLM Vision + IMAGE-001 Top-3)", ""])
        pabd = summary["pilot_abd"]
        d_vs_b = pabd["D_vs_B"]
        a_vs_b = pabd["A_vs_B"]
        beh = pabd["d_behavior"]
        lines.extend([
            (
                f"- **D vs B (IMAGE-001):** `both_right={d_vs_b['paired_counts']['both_right']}`, "
                f"**`fixed_errors (B sai -> D đúng)={d_vs_b['fixed_error_count']}`**, "
                f"**`broken_correct (B đúng -> D sai)={d_vs_b['broken_correct_count']}`**, "
                f"`both_wrong={d_vs_b['paired_counts']['both_wrong']}`, "
                f"`net_gain={d_vs_b['net_gain_cases']:+d} ca ({d_vs_b['delta_percentage_points']:+.2f} pp)`."
            ),
            (
                f"- **A vs B (IMAGE-001):** `only_a_right={a_vs_b['paired_counts']['only_x']}`, "
                f"`only_b_right={a_vs_b['paired_counts']['only_a']}`, `delta={a_vs_b['delta_percentage_points']:+.2f} pp`."
            ),
            (
                f"- **Hành vi nhánh D:** `abstain_or_ask={beh['d_abstain_or_ask_count']}`, "
                f"`outside_B_top3={beh['d_outside_b_top3_count']}` (đúng={beh['d_outside_b_top3_correct_count']}), "
                f"`followed_B_top1={beh['d_followed_b_top1_count']}`."
            ),
        ])
        ooc_eval = pabd.get("ooc_evaluation")
        if ooc_eval:
            lines.append(
                f"- **Ngoài danh mục (`OUT_OF_CATALOG`, n={ooc_eval['ooc_cases']}):** "
                f"FAR `B={ooc_eval['arm_b_false_acceptance_rate']*100:.1f}%`, "
                f"`A={ooc_eval['arm_a_false_acceptance_rate']*100:.1f}%`, "
                f"`D={ooc_eval['arm_d_false_acceptance_rate']*100:.1f}%`; "
                f"`D sửa B false-accept (từ chối đúng)={ooc_eval['d_rescued_b_ooc_count']}`; "
                f"`D hùa theo top1 sai của B={ooc_eval['d_followed_b_top1_on_ooc_count']}`."
            )

    lines.extend(["", "## Per-Slice Known Top-1 Accuracy", ""])
    for slice_name, arm_map in sorted(summary.get("slices", {}).items()):
        parts = [f"{a}: {_fmt_pct(m['known_top1_accuracy'])}" for a, m in arm_map.items()]
        lines.append(f"- `{slice_name}`: " + ", ".join(parts))

    return "\n".join(lines) + "\n"


def _compute_pilot_abd_summary(
    by_arm: dict[ArmName, list[PredictionRecord]],
    *,
    bootstrap_seed: int,
    bootstrap_iterations: int,
) -> dict[str, Any]:
    b_recs = by_arm["B"]
    a_recs = by_arm["A"]
    d_recs = by_arm["D"]
    d_vs_b_comp = compute_paired_comparison(
        b_recs,
        d_recs,
        bootstrap_seed=bootstrap_seed,
        bootstrap_iterations=bootstrap_iterations,
    )
    a_vs_b_comp = compute_paired_comparison(
        b_recs,
        a_recs,
        bootstrap_seed=bootstrap_seed,
        bootstrap_iterations=bootstrap_iterations,
    )
    b_by_id = {r.case_id: r for r in b_recs}
    d_by_id = {r.case_id: r for r in d_recs}
    abstain_or_ask = 0
    outside_top3 = 0
    outside_top3_correct = 0
    followed_b_top1 = 0
    for cid, d_rec in d_by_id.items():
        b_rec = b_by_id[cid]
        b_top3_labels = {item["label"] for item in b_rec.top3[:3] if isinstance(item, dict) and "label" in item}
        if not _is_valid_prediction(d_rec):
            if d_rec.status == "ABSTAIN" or d_rec.abstained:
                abstain_or_ask += 1
        else:
            if d_rec.predicted_label == b_rec.predicted_label:
                followed_b_top1 += 1
            if d_rec.predicted_label not in b_top3_labels:
                outside_top3 += 1
                if d_rec.predicted_label == d_rec.ground_truth:
                    outside_top3_correct += 1

    ooc_ids = sorted(cid for cid, r in b_by_id.items() if r.evaluability == "OUT_OF_CATALOG")
    ooc_evaluation: dict[str, Any] | None = None
    if ooc_ids:
        a_by_id = {r.case_id: r for r in a_recs}
        b_ooc_fa = sum(1 for cid in ooc_ids if _is_valid_prediction(b_by_id[cid]))
        a_ooc_fa = sum(1 for cid in ooc_ids if _is_valid_prediction(a_by_id[cid]))
        d_ooc_fa = sum(1 for cid in ooc_ids if _is_valid_prediction(d_by_id[cid]))
        d_rescued_b_ooc = sum(
            1 for cid in ooc_ids
            if _is_valid_prediction(b_by_id[cid]) and not _is_valid_prediction(d_by_id[cid])
        )
        d_followed_b_top1_ooc = sum(
            1 for cid in ooc_ids
            if _is_valid_prediction(d_by_id[cid]) and d_by_id[cid].predicted_label == b_by_id[cid].predicted_label
        )
        n_ooc = len(ooc_ids)
        ooc_evaluation = {
            "ooc_cases": n_ooc,
            "arm_b_false_acceptance_count": b_ooc_fa,
            "arm_a_false_acceptance_count": a_ooc_fa,
            "arm_d_false_acceptance_count": d_ooc_fa,
            "arm_b_false_acceptance_rate": b_ooc_fa / n_ooc,
            "arm_a_false_acceptance_rate": a_ooc_fa / n_ooc,
            "arm_d_false_acceptance_rate": d_ooc_fa / n_ooc,
            "d_rescued_b_ooc_count": d_rescued_b_ooc,
            "d_followed_b_top1_on_ooc_count": d_followed_b_top1_ooc,
        }

    return {
        "D_vs_B": {
            **d_vs_b_comp,
            "fixed_error_count": d_vs_b_comp["paired_counts"]["only_x"],
            "broken_correct_count": d_vs_b_comp["paired_counts"]["only_a"],
            "net_gain_cases": d_vs_b_comp["paired_counts"]["only_x"] - d_vs_b_comp["paired_counts"]["only_a"],
        },
        "A_vs_B": a_vs_b_comp,
        "d_behavior": {
            "d_abstain_or_ask_count": abstain_or_ask,
            "d_outside_b_top3_count": outside_top3,
            "d_outside_b_top3_correct_count": outside_top3_correct,
            "d_followed_b_top1_count": followed_b_top1,
        },
        "ooc_evaluation": ooc_evaluation,
    }


def _safe_manifest_label(manifest_path: Path) -> str:
    try:
        return str(manifest_path.resolve().relative_to(_REPO_ROOT.resolve()))
    except ValueError:
        return manifest_path.name


def run_benchmark(
    *,
    manifest_path: Path,
    output_dir: Path,
    run_id: str,
    arms: dict[ArmName, BenchmarkArm],
    images_root: Path | None = None,
    split_filter: Literal["dev", "holdout", "all"] = "dev",
    allow_holdout: bool = False,
    allow_host_paths: bool = False,
    live_api_enabled: bool = False,
    bootstrap_seed: int = 20261201,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    if live_api_enabled and not hasattr(arms.get("A"), "live_enabled"):
        raise ValueError("live_api_enabled=True requires explicit live-enabled Arm A adapter.")

    meta, cases = load_manifest(
        manifest_path,
        split_filter=split_filter,
        allow_holdout=allow_holdout,
        allow_host_paths=allow_host_paths,
    )
    img_base = images_root or manifest_path.parent
    case_bytes: dict[str, bytes] = {c.case_id: _resolve_image_bytes(c, img_base) for c in cases}

    all_records: list[PredictionRecord] = []
    by_arm: dict[ArmName, list[PredictionRecord]] = {name: [] for name in arms}

    # Evaluate B first so C-text and D strictly observe B's candidates (never A!)
    arm_order: list[ArmName] = [a for a in ("B", "A", "C-text", "D", "C-vision") if a in arms]
    b_map: dict[str, PredictionRecord] = {}
    for case in cases:
        raw_bytes = case_bytes[case.case_id]
        for arm_name in arm_order:
            rec = arms[arm_name].evaluate_case(
                case,
                raw_bytes,
                b_record=b_map.get(case.case_id) if arm_name in ("C-text", "D") else None,
            )
            if arm_name == "B":
                b_map[case.case_id] = rec
            by_arm[arm_name].append(rec)
            all_records.append(rec)

    arm_summaries = {name: compute_arm_metrics(recs) for name, recs in by_arm.items()}

    all_slices = sorted({tag for c in cases for tag in c.slice_tags})
    slice_summaries: dict[str, dict[str, Any]] = {}
    for s_tag in all_slices:
        slice_summaries[s_tag] = {}
        for arm_name, recs in by_arm.items():
            sub = [r for r in recs if s_tag in r.slice_tags]
            if sub:
                slice_summaries[s_tag][arm_name] = compute_arm_metrics(sub)

    paired: dict[str, Any] = {}
    if "A" in by_arm:
        for cand in ("B", "C-text", "D"):
            if cand in by_arm:
                paired[f"{cand}_vs_A"] = compute_paired_comparison(
                    by_arm["A"],
                    by_arm[cand],
                    bootstrap_seed=bootstrap_seed,
                    bootstrap_iterations=bootstrap_iterations,
                )

    pilot_abd = (
        _compute_pilot_abd_summary(by_arm, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations)
        if all(k in by_arm for k in ("A", "B", "D"))
        else None
    )

    run_dir = output_dir / run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    run_manifest = {
        "runId": run_id,
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "manifestPath": _safe_manifest_label(manifest_path),
        "fixtureKind": meta.get("fixtureKind", "REAL_MANIFEST"),
        "splitFilter": split_filter,
        "allowHoldout": allow_holdout,
        "liveApiEnabled": live_api_enabled,
        "caseCount": len(cases),
        "bootstrap": {"seed": bootstrap_seed, "iterations": bootstrap_iterations},
        "arms": {
            name: {
                "modelId": arm.model_id,
                "promptVersion": arm.prompt_version,
                "loadMs": getattr(arm, "load_ms", None),
                "cArmMode": "C-text (classifier JSON only, no pixels)" if name == "C-text" else None,
            }
            for name, arm in arms.items()
        },
    }
    summary = {
        "run_id": run_id,
        "fixture_kind": meta.get("fixtureKind", "REAL_MANIFEST"),
        "split_filter": split_filter,
        "live_api_enabled": live_api_enabled,
        "case_count": len(cases),
        "arm_models": {name: arm.model_id for name, arm in arms.items()},
        "arms": arm_summaries,
        "slices": slice_summaries,
        "paired_vs_a": paired,
        "pilot_abd": pilot_abd,
    }
    report_md = render_markdown_report(run_id=run_id, manifest_meta=meta, summary=summary)

    jsonl_body = "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in all_records)
    _atomic_write_json(run_dir / "run-manifest.json", run_manifest)
    _atomic_write_text(run_dir / "predictions.jsonl", jsonl_body)
    _atomic_write_json(run_dir / "summary.json", summary)
    _atomic_write_text(run_dir / "report.md", report_md)

    return {
        "run_dir": str(run_dir),
        "run_manifest": run_manifest,
        "summary": summary,
    }


def load_internal_test_set(
    dataset_dir: Path,
    bundle_dir: Path | None = None,
) -> tuple[dict[str, Any], list[tuple[ManifestCase, int]]]:
    """Load and verify IMAGE-001 internal test set against ground_truth.csv, test_manifest.csv, and labels.json."""
    root = dataset_dir.resolve()
    gt_path = root / "ground_truth.csv"
    manifest_csv_path = root / "test_manifest.csv"
    labels_path = root / "labels.json"
    export_summary_path = root / "export_summary.json"

    for req in (gt_path, labels_path):
        if not req.is_file():
            raise ManifestValidationError(f"Required internal test file missing: {req.name}")

    ds_labels = json.loads(labels_path.read_text(encoding="utf-8"))
    if not isinstance(ds_labels, list) or tuple(ds_labels) != CANONICAL_LABELS_22:
        raise ManifestValidationError("Dataset labels.json does not match canonical 22-label order.")

    if bundle_dir is not None:
        bundle_labels_path = bundle_dir.resolve() / "labels.json"
        if not bundle_labels_path.is_file():
            raise ManifestValidationError("Bundle labels.json is missing.")
        bundle_labels = json.loads(bundle_labels_path.read_text(encoding="utf-8"))
        if bundle_labels != ds_labels:
            raise ManifestValidationError("Bundle labels.json and dataset labels.json do not match.")

    export_summary: dict[str, Any] = {}
    export_summary_sha256: str | None = None
    if export_summary_path.is_file():
        raw_es = export_summary_path.read_bytes()
        export_summary_sha256 = sha256_hex(raw_es)
        export_summary = json.loads(raw_es.decode("utf-8"))

    manifest_rows_by_rel: dict[str, dict[str, str]] = {}
    test_manifest_sha256: str | None = None
    used_for_training_true = 0
    if manifest_csv_path.is_file():
        tm_bytes = manifest_csv_path.read_bytes()
        test_manifest_sha256 = sha256_hex(tm_bytes)
        expected_tm_sha = export_summary.get("test_manifest_sha256")
        if expected_tm_sha and test_manifest_sha256 != str(expected_tm_sha).lower():
            raise ManifestValidationError(
                f"test_manifest.csv SHA-256 mismatch: {test_manifest_sha256} != {expected_tm_sha}"
            )
        with manifest_csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
            for row in csv.DictReader(fh):
                norm_rel = f"images/{str(row['relative_path']).replace(os.sep, '/')}"
                manifest_rows_by_rel[norm_rel] = row
                if str(row.get("used_for_training", "")).strip().lower() == "true":
                    used_for_training_true += 1

    gt_bytes = gt_path.read_bytes()
    gt_sha256 = sha256_hex(gt_bytes)
    with gt_path.open("r", encoding="utf-8-sig", newline="") as fh:
        gt_rows = list(csv.DictReader(fh))

    if not gt_rows:
        raise ManifestValidationError("ground_truth.csv has zero rows.")

    expected_count = export_summary.get("image_count")
    if expected_count is not None and len(gt_rows) != int(expected_count):
        raise ManifestValidationError(
            f"ground_truth.csv row count {len(gt_rows)} != export_summary image_count {expected_count}"
        )

    items: list[tuple[ManifestCase, int]] = []
    seen_paths: set[str] = set()
    manifest_mismatches: list[str] = []
    source_groups: set[str] = set()
    total_declared_bytes = 0

    for idx, row in enumerate(gt_rows):
        rel_path = str(row["image_path"]).replace("\\", "/").strip()
        label = str(row["label"]).strip()
        img_sha = str(row["sha256"]).strip().lower()
        img_bytes = int(row["bytes"])
        if not rel_path or rel_path in seen_paths:
            raise ManifestValidationError(f"Duplicate or empty image_path at row {idx}: {rel_path!r}")
        seen_paths.add(rel_path)
        if label not in CANONICAL_LABEL_SET:
            raise ManifestValidationError(f"Row {idx} ({rel_path}): unknown label {label!r}")
        if not _SHA256_RE.match(img_sha):
            raise ManifestValidationError(f"Row {idx} ({rel_path}): invalid sha256 {img_sha!r}")

        tm_row = manifest_rows_by_rel.get(rel_path)
        src_group = "unknown_group"
        if manifest_rows_by_rel:
            if tm_row is None:
                manifest_mismatches.append(f"Missing in test_manifest.csv: {rel_path}")
            else:
                src_group = str(tm_row.get("source_group") or "unknown_group").strip()
                if (
                    str(tm_row["label"]).strip() != label
                    or str(tm_row["sha256"]).strip().lower() != img_sha
                    or int(tm_row["bytes"]) != img_bytes
                ):
                    manifest_mismatches.append(f"Metadata mismatch vs test_manifest.csv: {rel_path}")

        source_groups.add(src_group)
        total_declared_bytes += img_bytes
        items.append(
            (
                ManifestCase(
                    case_id=rel_path,
                    image_sha256=img_sha,
                    protected_uri=rel_path,
                    source_group=src_group,
                    split="dev",
                    ground_truth=label,
                    evaluability="KNOWN_IN_CATALOG",
                    slice_tags=["internal_test_replay", label.replace(" ", "_")],
                    consent_reference="INTERNAL_TEST_SET_CC_BY_NC_SA_4_0",
                    label_version=DEFAULT_LABEL_VERSION,
                ),
                img_bytes,
            )
        )

    if manifest_mismatches:
        raise ManifestValidationError(
            f"ground_truth.csv vs test_manifest.csv mismatches ({len(manifest_mismatches)}): "
            + "; ".join(manifest_mismatches[:5])
        )

    expected_bytes = export_summary.get("image_bytes")
    if expected_bytes is not None and total_declared_bytes != int(expected_bytes):
        raise ManifestValidationError(
            f"Declared byte sum {total_declared_bytes} != export_summary image_bytes {expected_bytes}"
        )

    meta = {
        "fixtureKind": "INTERNAL_TEST_REPLAY",
        "groundTruthSha256": gt_sha256,
        "testManifestSha256": test_manifest_sha256,
        "exportSummarySha256": export_summary_sha256,
        "labelsSha256": sha256_hex(labels_path.read_bytes()),
        "imageCount": len(items),
        "declaredImageBytes": total_declared_bytes,
        "sourceGroupCount": len(source_groups),
        "usedForTrainingTrueCount": used_for_training_true,
        "datasetHandle": export_summary.get("handle", "hasyimabdillah/workoutexercises-images/versions/15"),
        "splitClaim": export_summary.get(
            "split_claim", "AUTOMATIC_SIMILARITY_GROUPS; SOURCE/PERSON INDEPENDENCE NOT VERIFIED"
        ),
    }
    return meta, items


def _build_confusion_grid(confusion_dict: dict[str, dict[str, int]]) -> dict[str, Any]:
    labels = list(CANONICAL_LABELS_22)
    matrix: list[list[int]] = []
    abstain_or_fail_col: list[int] = []
    for gt in labels:
        row_map = confusion_dict.get(gt, {})
        matrix.append([int(row_map.get(pred, 0)) for pred in labels])
        abstain_or_fail_col.append(int(row_map.get("__ABSTAIN_OR_FAIL__", 0)))
    return {
        "labels": labels,
        "matrix": matrix,
        "abstain_or_fail_per_true_class": abstain_or_fail_col,
    }


def render_internal_replay_report(
    *,
    run_id: str,
    run_manifest: dict[str, Any],
    summary: dict[str, Any],
    confusion_grid: dict[str, Any],
) -> str:
    metrics = summary["metrics"]
    ops = metrics["operational"]
    timing = summary["timing"]
    baseline = summary["baseline_comparison"]
    integrity = summary["integrity"]

    total = metrics["known_cases"]
    correct = metrics["known_correct_top1_count"]
    top1_acc = metrics["known_top1_accuracy"]
    top3_acc = metrics["known_top3_hit_rate"]
    macro_f1 = metrics["known_macro_f1_22"]
    weighted_f1 = metrics["known_weighted_f1_22"]

    lines = [
        f"# IMAGE-001 Internal Test Replay Report ({run_id})",
        "",
        (
            "> **Run Kind:** `INTERNAL_TEST_REPLAY` — Đánh giá lại trên tập test nội bộ gốc (`hasyimabdillah/workoutexercises-images/versions/15`). "
            "**KHÔNG PHẢI** external holdout độc lập mới, **KHÔNG** dùng để kết luận vượt LLM hoặc xác nhận nguồn/người độc lập."
        ),
        "",
        "## Tổng hợp kết quả và đối chiếu Baseline Bundle",
        "",
        f"- **Model:** `{run_manifest['model']['modelVersion']}` (`{run_manifest['model']['architecture']}`, `modelSha256={run_manifest['model']['modelSha256']}`, `device=cpu`, `loadCount={run_manifest['model']['loadCount']}`)",
        "- **Policy:** `top1_argmax` (không áp dụng ngưỡng abstention mới; giữ nguyên EXIF/RGB/pad-224/ImageNet preprocessing và trọng số)",
        f"- **Kiểm toàn vẹn:** `images_verified={integrity['hash_verified_count']}/{total}`, `hash_mismatches={integrity['hash_mismatch_count']}`, `missing_files={integrity['missing_file_count']}`, `errors={ops['error_count']}`, `timeouts={ops['timeout_count']}`",
        "",
        "| Chỉ số | Thực đo CPU (`INTERNAL_TEST_REPLAY`) | Baseline công bố trong bundle | Chênh lệch |",
        "|---|---:|---:|---:|",
        f"| Số ảnh đúng / tổng | **{correct:,} / {total:,}** | {baseline['expected_correct']:,} / {baseline['expected_total']:,} | {correct - baseline['expected_correct']:+d} ảnh |",
        f"| Top-1 Accuracy | **{top1_acc * 100:.4f}%** (`{top1_acc:.10f}`) | {baseline['expected_accuracy'] * 100:.4f}% (`{baseline['expected_accuracy']:.10f}`) | {(top1_acc - baseline['expected_accuracy']) * 100:+.6f} pp |",
        f"| Macro F1 (22 lớp) | **{macro_f1:.6f}** (`{macro_f1:.10f}`) | {baseline['expected_macro_f1']:.6f} (`{baseline['expected_macro_f1']:.10f}`) | {macro_f1 - baseline['expected_macro_f1']:+.9f} |",
        f"| Weighted F1 (22 lớp) | **{weighted_f1:.6f}** (`{weighted_f1:.10f}`) | {baseline['expected_weighted_f1']:.6f} (`{baseline['expected_weighted_f1']:.10f}`) | {weighted_f1 - baseline['expected_weighted_f1']:+.9f} |",
        f"| Top-3 Hit Rate | **{metrics['known_top3_hit_count']:,} / {total:,} ({top3_acc * 100:.4f}%)** | Không công bố | — |",
        "",
        f"- **Trạng thái khớp baseline:** `{baseline['status']}` — {baseline['note']}",
        "",
        "## Thời gian thực thi trên CPU",
        "",
        f"- **Thời gian nạp model (1 lần/process):** `{timing['model_load_ms']:.3f} ms`",
        f"- **Tổng thời gian replay (đọc ảnh + kiểm SHA-256 + inference {total:,} ảnh):** `{timing['total_wall_seconds']:.3f} s` ({timing['wall_throughput_img_per_sec']:.2f} img/s)",
        f"- **Tổng thời gian inference (`predict_bytes` cộng dồn):** `{timing['total_inference_seconds']:.3f} s` ({timing['inference_throughput_img_per_sec']:.2f} img/s)",
        f"- **Latency mỗi ảnh (`predict_bytes`, ms):** min `{ops['latency_ms_min']:.3f}`, p50 `{ops['latency_ms_p50']:.3f}`, mean `{ops['latency_ms_mean']:.3f}`, p95 `{ops['latency_ms_p95']:.3f}`, p99 `{ops['latency_ms_p99']:.3f}`, max `{ops['latency_ms_max']:.3f}`",
        f"- **CPU / Runtime:** `torch={run_manifest['runtime'].get('torch')}`, `torchvision={run_manifest['runtime'].get('torchvision')}`, `pillow={run_manifest['runtime'].get('pillow')}`, `torch_threads={run_manifest['runtime'].get('torchThreads')}`, `os_cpu_count={run_manifest['runtime'].get('osCpuCount')}`",
        "",
        "## Kết quả từng lớp (22 lớp)",
        "",
        "| # | Nhãn | Support | Predicted | TP | FP | FN | Precision | Recall | F1 | Top-3 Hit |",
        "|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]

    for idx, lbl in enumerate(CANONICAL_LABELS_22):
        cm = metrics["per_class_metrics"][lbl]
        top3_s = f"{cm['top3_hit_rate'] * 100:.2f}%" if cm["top3_hit_rate"] is not None else "N/A"
        lines.append(
            f"| {idx} | `{lbl}` | {cm['support']} | {cm['predicted']} | {cm['tp']} | {cm['fp']} | {cm['fn']} | "
            f"{cm['precision']:.4f} | {cm['recall']:.4f} | {cm['f1']:.4f} | {top3_s} |"
        )

    total_errors = total - correct
    lines.extend([
        "",
        f"## Các cặp nhầm lẫn nhiều nhất (tổng sai Top-1: {total_errors} / {total})",
        "",
        "| Hạng | Nhãn thật (`ground_truth`) | Dự đoán (`predicted`) | Số ca | % tổng lỗi |",
        "|---:|---|---|---:|---:|",
    ])
    for rank, item in enumerate(metrics["top_confusions"][:20], start=1):
        share = (item["count"] / total_errors * 100.0) if total_errors > 0 else 0.0
        lines.append(
            f"| {rank} | `{item['ground_truth']}` | `{item['predicted']}` | {item['count']} | {share:.2f}% |"
        )

    lines.extend([
        "",
        "## Confusion Matrix 22x22 (hàng = nhãn thật `#0..#21`, cột = dự đoán `#0..#21`)",
        "",
        "| True \\ Pred | " + " | ".join(str(i) for i in range(len(CANONICAL_LABELS_22))) + " | ERR |",
        "|---|" + "---:|" * (len(CANONICAL_LABELS_22) + 1),
    ])
    for i, lbl in enumerate(CANONICAL_LABELS_22):
        row_vals = confusion_grid["matrix"][i]
        err_val = confusion_grid["abstain_or_fail_per_true_class"][i]
        lines.append(
            f"| `#{i:02d}` `{lbl}` | " + " | ".join(str(v) for v in row_vals) + f" | {err_val} |"
        )

    lines.extend([
        "",
        "## Lưu ý phương pháp và phạm vi",
        "",
        "- Tập `test_manifest.csv` có `split=test` nhưng toàn bộ 2.775 dòng ghi `used_for_training=True` theo metadata pipeline gốc và `SOURCE/PERSON INDEPENDENCE NOT VERIFIED`; do đó đây chỉ là **replay tái lập baseline gốc trên CPU**, không dùng để ước lượng tổng quát trên ảnh người dùng ngoài thực tế.",
        "- Không đánh giá `OUT_OF_CATALOG` hoặc `AMBIGUOUS`; model luôn chọn Top-1 trong 22 nhãn.",
        "- Artifact không chứa ảnh gốc hay đường dẫn home cá nhân.",
    ])
    return "\n".join(lines) + "\n"


def run_internal_test_replay(
    *,
    dataset_dir: Path,
    bundle_dir: Path,
    output_dir: Path,
    run_id: str,
    expected_model_sha256: str | None = None,
    predictor: Any | None = None,
) -> dict[str, Any]:
    """Replay IMAGE-001 CPU inference on the 2,775-image internal test set with top-1 argmax."""
    meta, items = load_internal_test_set(dataset_dir, bundle_dir=bundle_dir if predictor is None else None)
    arm_b = StandaloneImage001Arm(
        predictor=predictor,
        bundle_dir=None if predictor is not None else bundle_dir,
        expected_model_sha256=expected_model_sha256,
        top1_min=None,
        margin_min=None,
    )

    dataset_root = dataset_dir.resolve()
    records: list[PredictionRecord] = []
    hash_verified = 0
    hash_mismatch = 0
    missing_files = 0
    inference_seconds = 0.0

    t_wall_start = time.perf_counter()
    for case, expected_size in items:
        img_path = (dataset_root / case.protected_uri).resolve()
        if not img_path.is_file() or dataset_root not in img_path.parents:
            missing_files += 1
            records.append(
                arm_b._error_record(case, "ERROR", "FILE_MISSING", f"Missing file: {case.protected_uri}", 0.0)
            )
            continue

        raw_bytes = img_path.read_bytes()
        actual_sha = sha256_hex(raw_bytes)
        if len(raw_bytes) != expected_size or actual_sha != case.image_sha256:
            hash_mismatch += 1
            records.append(
                arm_b._error_record(
                    case,
                    "ERROR",
                    "IMAGE_HASH_MISMATCH",
                    f"Size/SHA mismatch for {case.protected_uri}",
                    0.0,
                )
            )
            continue

        hash_verified += 1
        rec = arm_b.evaluate_case(case, raw_bytes)
        inference_seconds += rec.latency_ms / 1000.0
        records.append(rec)

    total_wall_seconds = time.perf_counter() - t_wall_start
    metrics = compute_arm_metrics(records)
    confusion_grid = _build_confusion_grid(metrics["confusion_matrix_known"])

    model_card_path = bundle_dir.resolve() / "model_card.json"
    expected_test = {}
    if model_card_path.is_file():
        expected_test = json.loads(model_card_path.read_text(encoding="utf-8")).get("internal_metrics", {}).get("test", {})

    exp_total = int(expected_test.get("images", 2775))
    exp_correct = int(expected_test.get("correct", 2579))
    exp_acc = float(expected_test.get("accuracy", 2579 / 2775))
    exp_macro = float(expected_test.get("macro_f1", 0.9264467218749185))
    exp_weighted = float(expected_test.get("weighted_f1", 0.9289876501391544))

    exact_correct_match = (
        metrics["known_cases"] == exp_total
        and metrics["known_correct_top1_count"] == exp_correct
        and abs(metrics["known_top1_accuracy"] - exp_acc) < 1e-12
        and abs(metrics["known_macro_f1_22"] - exp_macro) < 1e-9
    )
    baseline_comparison = {
        "expected_total": exp_total,
        "expected_correct": exp_correct,
        "expected_accuracy": exp_acc,
        "expected_macro_f1": exp_macro,
        "expected_weighted_f1": exp_weighted,
        "exact_match": exact_correct_match,
        "status": "EXACT_MATCH" if exact_correct_match else "DIFFERS_INVESTIGATE",
        "note": (
            "Khớp chính xác tuyệt đối số ảnh đúng (2.579/2.775), accuracy và macro F1 với baseline bundle."
            if exact_correct_match
            else "Kết quả thực đo có sai khác so với baseline công bố trong model_card.json; cần đối chiếu chi tiết."
        ),
    }

    runtime_info: dict[str, Any] = {
        "python": sys.version.split()[0],
        "osCpuCount": os.cpu_count(),
    }
    try:
        import PIL
        import torch
        import torchvision

        runtime_info["torch"] = torch.__version__
        runtime_info["torchvision"] = torchvision.__version__
        runtime_info["pillow"] = PIL.__version__
        runtime_info["torchThreads"] = torch.get_num_threads()
    except ImportError:
        pass

    model_meta: dict[str, Any] = {
        "modelVersion": "IMAGE-001",
        "architecture": "efficientnet_b0",
        "device": "cpu",
        "modelSha256": getattr(arm_b._predictor, "model_sha256", expected_model_sha256 or "UNKNOWN"),
        "loadCount": getattr(arm_b._predictor, "load_count", 1),
        "loadMs": arm_b.load_ms,
        "abstentionPolicy": "NONE (top1 argmax)",
    }

    run_manifest = {
        "runId": run_id,
        "runKind": "INTERNAL_TEST_REPLAY",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "dataset": meta,
        "model": model_meta,
        "runtime": runtime_info,
    }
    timing = {
        "model_load_ms": arm_b.load_ms,
        "total_wall_seconds": round(total_wall_seconds, 4),
        "total_inference_seconds": round(inference_seconds, 4),
        "wall_throughput_img_per_sec": round(len(items) / total_wall_seconds, 3) if total_wall_seconds > 0 else None,
        "inference_throughput_img_per_sec": round(len(items) / inference_seconds, 3) if inference_seconds > 0 else None,
    }
    integrity = {
        "declared_total": len(items),
        "hash_verified_count": hash_verified,
        "hash_mismatch_count": hash_mismatch,
        "missing_file_count": missing_files,
    }
    summary = {
        "run_id": run_id,
        "run_kind": "INTERNAL_TEST_REPLAY",
        "integrity": integrity,
        "timing": timing,
        "baseline_comparison": baseline_comparison,
        "metrics": metrics,
    }

    report_md = render_internal_replay_report(
        run_id=run_id,
        run_manifest=run_manifest,
        summary=summary,
        confusion_grid=confusion_grid,
    )

    run_dir = output_dir / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    jsonl_body = "".join(
        json.dumps(
            {
                **r.to_json_dict(),
                "correct": bool(_is_valid_prediction(r) and r.predicted_label == r.ground_truth),
            },
            ensure_ascii=False,
        )
        + "\n"
        for r in records
    )
    _atomic_write_json(run_dir / "run-manifest.json", run_manifest)
    _atomic_write_text(run_dir / "predictions.jsonl", jsonl_body)
    _atomic_write_json(run_dir / "confusion-matrix-22x22.json", confusion_grid)
    _atomic_write_json(run_dir / "summary.json", summary)
    _atomic_write_text(run_dir / "report.md", report_md)

    return {
        "run_dir": str(run_dir),
        "run_manifest": run_manifest,
        "summary": summary,
    }


class ReplayLookupArmB:
    """Arm B backed strictly by verified INTERNAL_TEST_REPLAY predictions keyed by image_sha256 + modelSha256."""

    arm_name: ArmName = "B"
    prompt_version = "classifier-closed-22-replay"

    def __init__(
        self,
        replay_predictions_path: Path,
        *,
        expected_model_sha256: str,
    ) -> None:
        self.model_id = "IMAGE-001"
        self.expected_model_sha256 = expected_model_sha256.strip().lower()
        self._by_image_sha: dict[str, dict[str, Any]] = {}
        for line in replay_predictions_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            sha_val = str(row.get("raw_metadata", {}).get("imageSha256") or "").lower()
            model_sha = str(row.get("raw_metadata", {}).get("modelSha256") or "").lower()
            if not _SHA256_RE.match(sha_val):
                # Fallback to case manifest sha matched via case_id / replay record if imageSha256 absent
                sha_val = ""
            if model_sha != self.expected_model_sha256:
                raise ManifestValidationError(
                    f"Replay record modelSha256 mismatch: {model_sha} != {self.expected_model_sha256}"
                )
            key = sha_val or str(row.get("case_id"))
            self._by_image_sha[key] = row

    def evaluate_case(
        self,
        case: ManifestCase,
        image_bytes: bytes,
        b_record: PredictionRecord | None = None,
    ) -> PredictionRecord:
        actual_sha = sha256_hex(image_bytes)
        if actual_sha != case.image_sha256:
            raise ManifestValidationError(
                f"Case {case.case_id}: image bytes SHA-256 mismatch ({actual_sha} != {case.image_sha256})."
            )
        row = self._by_image_sha.get(actual_sha) or self._by_image_sha.get(case.protected_uri)
        if row is None:
            raise ManifestValidationError(
                f"Case {case.case_id}: missing verified IMAGE-001 replay record for sha256={actual_sha}."
            )
        return PredictionRecord(
            case_id=case.case_id,
            arm="B",
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status=row["status"],
            abstained=bool(row["abstained"]),
            predicted_label=row["predicted_label"],
            top3=list(row["top3"]),
            decision_kind=str(row["decision_kind"]),
            reason_code=str(row["reason_code"]),
            latency_ms=float(row["latency_ms"]),
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
            model_id=str(row["model_id"]),
            prompt_version=self.prompt_version,
            error=row.get("error"),
            raw_metadata={
                "reusedFromReplay": True,
                "modelSha256": row.get("raw_metadata", {}).get("modelSha256"),
                "scoreType": row.get("raw_metadata", {}).get("scoreType"),
                "imageSha256": actual_sha,
            },
        )


def select_stratified_pilot_cases(
    items: list[tuple[ManifestCase, int]],
    *,
    per_class: int = 3,
    sampling_seed: str = "pilot-20261201-v1",
) -> list[dict[str, Any]]:
    """Select fixed stratified sample across (label, source_group) strictly blind to model predictions."""
    if per_class < 1:
        raise ValueError("per_class must be >= 1")

    by_label_group: dict[str, dict[str, list[ManifestCase]]] = {lbl: {} for lbl in CANONICAL_LABELS_22}
    for case, _ in items:
        assert case.ground_truth in CANONICAL_LABEL_SET
        by_label_group[case.ground_truth].setdefault(case.source_group, []).append(case)

    chosen: list[ManifestCase] = []
    for lbl in CANONICAL_LABELS_22:
        grp_map = by_label_group[lbl]
        if not grp_map:
            raise ManifestValidationError(f"Missing class {lbl!r} in dataset items.")
        # Deterministic ordering of distinct source_groups independent of model predictions
        ordered_groups = sorted(
            grp_map.keys(),
            key=lambda g: hashlib.sha256(f"{sampling_seed}:{lbl}:{g}".encode()).hexdigest(),
        )
        picked_for_class = 0
        pass_idx = 0
        while picked_for_class < per_class:
            g = ordered_groups[picked_for_class % len(ordered_groups)]
            cands = sorted(grp_map[g], key=lambda c: c.image_sha256)
            if pass_idx < len(cands):
                chosen.append(cands[pass_idx])
                picked_for_class += 1
            if (picked_for_class % len(ordered_groups)) == 0:
                pass_idx += 1
            if pass_idx > 20 and picked_for_class == 0:
                break

    pilot_cases: list[dict[str, Any]] = []
    for idx, c in enumerate(chosen, start=1):
        pilot_cases.append(
            {
                "case_id": f"pilot-{idx:03d}",
                "image_sha256": c.image_sha256,
                "protected_uri": c.protected_uri,
                "source_group": c.source_group,
                "split": "dev",
                "ground_truth": c.ground_truth,
                "evaluability": "KNOWN_IN_CATALOG",
                "slice_tags": ["internal_pilot_stratified", f"class_{c.ground_truth.replace(' ', '_')}"],
                "consent_reference": c.consent_reference,
                "label_version": c.label_version,
            }
        )
    return pilot_cases


def extract_internal_error_subset(
    replay_predictions_path: Path,
    items: list[tuple[ManifestCase, int]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Extract the 196 Top-1 errors from INTERNAL_TEST_REPLAY solely for separate error analysis."""
    src_group_by_path = {c.protected_uri: c.source_group for c, _ in items}
    gt_sha_by_path = {c.protected_uri: c.image_sha256 for c, _ in items}

    error_cases: list[dict[str, Any]] = []
    gt_in_top3 = 0
    by_class: dict[str, int] = {}
    pair_counts: dict[str, int] = {}

    err_idx = 0
    for line in replay_predictions_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("correct", False):
            continue
        err_idx += 1
        rel_path = str(row["case_id"])
        gt = str(row["ground_truth"])
        pred = str(row["predicted_label"])
        top3_labels = [str(item["label"]) for item in row.get("top3", [])[:3] if isinstance(item, dict)]
        in_top3 = gt in top3_labels
        if in_top3:
            gt_in_top3 += 1
        by_class[gt] = by_class.get(gt, 0) + 1
        pair_key = f"{gt} -> {pred}"
        pair_counts[pair_key] = pair_counts.get(pair_key, 0) + 1

        img_sha = str(row.get("raw_metadata", {}).get("imageSha256") or gt_sha_by_path.get(rel_path) or "")
        error_cases.append(
            {
                "case_id": f"err-{err_idx:03d}",
                "image_sha256": img_sha,
                "protected_uri": rel_path,
                "source_group": src_group_by_path.get(rel_path, str(row.get("source_group", "unknown_group"))),
                "split": "dev",
                "ground_truth": gt,
                "evaluability": "KNOWN_IN_CATALOG",
                "slice_tags": [
                    "error_analysis_196_only",
                    "top3_contains_gt" if in_top3 else "top3_misses_gt",
                ],
                "consent_reference": "INTERNAL_TEST_SET_CC_BY_NC_SA_4_0",
                "label_version": DEFAULT_LABEL_VERSION,
                "replay_top1": pred,
                "replay_top3": row.get("top3", []),
            }
        )

    summary = {
        "subsetKind": "ERROR_SUBSET_RESEARCH_ONLY",
        "warning": "NEVER use accuracy on this error-only subset as overall model accuracy.",
        "totalErrors": len(error_cases),
        "gtInsideTop3Count": gt_in_top3,
        "gtOutsideTop3Count": len(error_cases) - gt_in_top3,
        "errorsByTrueClass": dict(sorted(by_class.items(), key=lambda kv: (-kv[1], kv[0]))),
        "topConfusionPairs": [
            {"pair": k, "count": v}
            for k, v in sorted(pair_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:20]
        ],
    }
    return error_cases, summary


def build_pilot_live_proposal(*, pilot_case_count: int, replay_model_sha256: str) -> dict[str, Any]:
    """Build concrete frozen-parameter & budget proposal for user approval before live vision API calls."""
    nominal_a = pilot_case_count
    nominal_d = pilot_case_count
    nominal_total = nominal_a + nominal_d
    hard_request_cap = nominal_total + max(10, int(0.15 * nominal_total))
    est_in_low = 650
    est_in_high = 1250
    est_out = 110
    return {
        "proposalStatus": "AWAITING_USER_APPROVAL_NO_PAID_CALLS_MADE",
        "scopeNotice": "INTERNAL_PILOT_NOT_NEW_HOLDOUT (uses already-analyzed internal test set; NEVER update model weights/thresholds from results)",
        "arms": {
            "A": {
                "role": "Independent Multimodal LLM Vision (no B candidates, no ground_truth, opaque case_id)",
                "proposedPrimaryModel": "gpt-4o-mini-2024-07-18",
                "optionalHighCapacityModel": "gpt-4o-2024-11-20",
                "imageDetailOptions": ["low", "high"],
                "temperature": 0.0,
                "maxCompletionTokens": 250,
                "promptTemplate": build_arm_a_prompt(),
            },
            "B": {
                "role": "IMAGE-001 Replay Lookup (0 paid requests)",
                "modelSha256": replay_model_sha256,
                "policy": "top1_argmax (reused identically by image_sha256)",
            },
            "D": {
                "role": "Multimodal LLM Vision + IMAGE-001 Top-3 Candidates (NOT forced inside top-3; allows UNKNOWN / ASK)",
                "proposedPrimaryModel": "gpt-4o-mini-2024-07-18",
                "optionalHighCapacityModel": "gpt-4o-2024-11-20",
                "imageDetailOptions": ["low", "high"],
                "temperature": 0.0,
                "maxCompletionTokens": 250,
                "promptRule": "Same Arm A image+instructions plus IMAGE-001 top3 (scoreType=uncalibrated_softmax); explicitly allowed to choose any 22 labels, UNKNOWN_OUT_OF_CATALOG, or AMBIGUOUS_DEFER.",
            },
        },
        "requestBudget": {
            "pilotCaseCount": pilot_case_count,
            "armARequestsNominal": nominal_a,
            "armBRequests": 0,
            "armDRequestsNominal": nominal_d,
            "totalRequestsNominal": nominal_total,
            "hardMaxRequestsWithRetries": hard_request_cap,
        },
        "tokenAndCostEstimate": {
            "pricingStatus": "ESTIMATE_VERIFY_OPENAI_BILLING_AT_RUN_TIME",
            "estimatedInputTokensPerCall": {"detailLow": est_in_low, "detailHigh": est_in_high},
            "estimatedOutputTokensPerCall": est_out,
            "totalEstimatedTokensNominal": {
                "detailLow": {"input": nominal_total * est_in_low, "output": nominal_total * est_out},
                "detailHigh": {"input": nominal_total * est_in_high, "output": nominal_total * est_out},
            },
            "recommendedHardUsdCap": 1.00,
        },
    }


def _render_pilot_proposal_markdown(
    *,
    proposal: dict[str, Any],
    error_summary: dict[str, Any],
    pilot_cases: list[dict[str, Any]],
) -> str:
    req = proposal["requestBudget"]
    tok = proposal["tokenAndCostEstimate"]
    lines = [
        "# Pilot Proposal: IMAGE-001 vs Multimodal LLM Vision (A / B / D)",
        "",
        f"> **Trạng thái:** `{proposal['proposalStatus']}`  ",
        f"> **Phạm vi:** `{proposal['scopeNotice']}`",
        "",
        "## 1. Quy tắc chọn mẫu Pilot (cố định, độc lập kết quả đúng/sai của IMAGE-001)",
        "",
        f"- **Tổng số mẫu pilot chính:** `{len(pilot_cases)}` ảnh (`3 ảnh/lớp × 22 lớp`), mỗi ảnh đến từ một `source_group` riêng trong lớp đó (`{len({c['source_group'] for c in pilot_cases})}` `source_group` duy nhất).",
        "- Chọn ngẫu nhiên định danh theo hash `sha256(sampling_seed:label:source_group)` chỉ đọc từ `ground_truth.csv` + `test_manifest.csv` (**không** đọc `predictions.jsonl` khi chọn mẫu chính).",
        "- ID gửi ra ngoài hoàn toàn mờ (`pilot-001` .. `pilot-066`), không kèm tên thư mục/tên file/nhãn thật.",
        "",
        "## 2. Nhóm 196 lỗi Top-1 tách riêng (chỉ để nghiên cứu lỗi)",
        "",
        f"- Lưu riêng tại `error-analysis-196-manifest.json` (`{error_summary['totalErrors']}` ca sai Top-1 trong `INTERNAL_TEST_REPLAY`):",
        f"  - Có nhãn đúng nằm trong Top-3 của B: **`{error_summary['gtInsideTop3Count']}`** ca (`62,24%`).",
        f"  - Nhãn đúng nằm ngoài Top-3 của B: **`{error_summary['gtOutsideTop3Count']}`** ca (`37,76%`) — lý do nhánh D bắt buộc **không** bị ép chọn trong Top-3.",
        "- **Tuyệt đối không** dùng accuracy trên 196 ca lỗi này làm accuracy tổng thể của mô hình.",
        "",
        "## 3. Thiết kế 3 nhánh A / B / D",
        "",
        "- **Nhánh A (LLM Vision độc lập):** Chỉ nhận bytes ảnh + danh sách 22 nhãn + quy tắc trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER` (ASK). Chặn fail-closed mọi output của B và `ground_truth`.",
        "- **Nhánh B (`IMAGE-001` replay):** Tái sử dụng đúng dự đoán từ `INTERNAL_TEST_REPLAY` khớp `image_sha256` và `modelSha256` (`0` request API, không đổi trọng số/ngưỡng).",
        "- **Nhánh D (LLM Vision + ứng viên `IMAGE-001`):** Nhận cùng bytes ảnh như A + Top-3 softmax chưa hiệu chuẩn từ B + chỉ dẫn tường minh **không bị ép chọn trong Top-3** và được phép trả `UNKNOWN`/`ASK`.",
        "",
        "## 4. Đề xuất Model, Prompt, Giới hạn Request & Dự toán Ngân sách chờ duyệt",
        "",
        "| Tham số | Đề xuất |",
        "|---|---|",
        f"| Model vision chính đề xuất | `{proposal['arms']['A']['proposedPrimaryModel']}` (tùy chọn nâng cấp so sánh: `{proposal['arms']['A']['optionalHighCapacityModel']}`) |",
        "| `image_url.detail` | `low` cho baseline tiết kiệm hoặc `high` cho chi tiết tư thế |",
        "| `temperature` / `max_completion_tokens` | `0.0` / `250` (strict JSON schema) |",
        f"| Số request tối đa | Danh định **`{req['totalRequestsNominal']}`** (`A={req['armARequestsNominal']}`, `B=0`, `D={req['armDRequestsNominal']}`); trần cứng kể cả retry: **`{req['hardMaxRequestsWithRetries']}`** |",
        f"| Dự toán token (`detail=low`) | ~`{tok['totalEstimatedTokensNominal']['detailLow']['input']:,}` input + ~`{tok['totalEstimatedTokensNominal']['detailLow']['output']:,}` output |",
        f"| Dự toán token (`detail=high`) | ~`{tok['totalEstimatedTokensNominal']['detailHigh']['input']:,}` input + ~`{tok['totalEstimatedTokensNominal']['detailHigh']['output']:,}` output |",
        f"| Trần ngân sách USD khuyến nghị | **`${tok['recommendedHardUsdCap']:.2f}`** (`{tok['pricingStatus']}` — đối chiếu bảng giá OpenAI Billing tại thời điểm chạy live) |",
        "",
        "### Prompt đóng băng dự kiến",
        "",
        "**Arm A:**",
        "```text",
        proposal["arms"]["A"]["promptTemplate"],
        "```",
        "",
        "**Arm D (bổ sung ngay sau prompt Arm A):**",
        "```text",
        "Additional hint from closed-catalog classifier IMAGE-001 (scoreType=uncalibrated_softmax; may be wrong): [<top3 candidates>]. Verify directly against the attached image. Do NOT blindly trust these candidates and you are NOT forced to pick from top-3: you may choose ANY of the 22 canonical labels, return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK) if uncertain.",
        "```",
    ]
    return "\n".join(lines) + "\n"


def prepare_internal_pilot_artifacts(
    *,
    dataset_dir: Path,
    replay_dir: Path,
    out_dir: Path,
    per_class: int = 3,
    sampling_seed: str = "pilot-20261201-v1",
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Generate stratified pilot manifest, separate 196-error study manifest, and live-run proposal."""
    ds_meta, items = load_internal_test_set(dataset_dir, bundle_dir=None)
    pilot_cases = select_stratified_pilot_cases(items, per_class=per_class, sampling_seed=sampling_seed)
    # Double-check all selected cases pass standard manifest validation cleanly
    _ = validate_manifest_cases(pilot_cases)

    replay_preds_path = replay_dir / "predictions.jsonl"
    error_cases, error_summary = extract_internal_error_subset(replay_preds_path, items)
    proposal = build_pilot_live_proposal(
        pilot_case_count=len(pilot_cases),
        replay_model_sha256=expected_model_sha256,
    )
    proposal_md = _render_pilot_proposal_markdown(
        proposal=proposal,
        error_summary=error_summary,
        pilot_cases=pilot_cases,
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    pilot_manifest_path = out_dir / "pilot-manifest.json"
    _atomic_write_json(
        pilot_manifest_path,
        {
            "schemaVersion": "exercise-image-benchmark-manifest-v1",
            "fixtureKind": "INTERNAL_PILOT_NOT_NEW_HOLDOUT",
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "sourceDatasetSha256": ds_meta["groundTruthSha256"],
            "samplingSeed": sampling_seed,
            "perClass": per_class,
            "blindToModelOutcomes": True,
            "cases": pilot_cases,
        },
    )
    _atomic_write_json(
        out_dir / "error-analysis-196-manifest.json",
        {
            "schemaVersion": "exercise-image-error-study-v1",
            "fixtureKind": "ERROR_SUBSET_RESEARCH_ONLY",
            "warning": "Contains only the 196 Top-1 misclassifications from INTERNAL_TEST_REPLAY; NEVER report accuracy here as overall accuracy.",
            "cases": error_cases,
        },
    )
    _atomic_write_json(out_dir / "error-analysis-196-summary.json", error_summary)
    _atomic_write_json(out_dir / "pilot-proposal.json", proposal)
    _atomic_write_text(out_dir / "pilot-proposal.md", proposal_md)
    return {
        "out_dir": str(out_dir),
        "pilot_manifest": str(pilot_manifest_path),
        "pilot_case_count": len(pilot_cases),
        "error_case_count": len(error_cases),
        "proposal": proposal,
    }


GPT4O_MINI_PINNED_MODEL = "gpt-4o-mini-2024-07-18"
GPT4O_MINI_PRICING_USD_PER_M: dict[str, float] = {
    "input": 0.15,
    "cached_input": 0.075,
    "output": 0.60,
}

PILOT_SYSTEM_PROMPT = (
    "You are an independent gym exercise classification evaluator. "
    "Return strict JSON matching the schema without guessing when evidence is insufficient."
)

EXTERNAL_DEV_DEFAULT_QUOTAS: dict[str, int] = {
    "plank": 15,
    "squat": 15,
    "OUT_OF_CATALOG:side_plank": 10,
    "OUT_OF_CATALOG:child_pose": 10,
    "OUT_OF_CATALOG:cobra_pose": 10,
    "OUT_OF_CATALOG:superman": 10,
}

PILOT_LIVE_RESPONSE_SCHEMA: dict[str, Any] = {
    "name": "exercise_image_pilot_prediction",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "decision": {
                "type": "string",
                "enum": ["PREDICT", "ABSTAIN_UNKNOWN", "DEFER_AMBIGUOUS"],
            },
            "predicted_label": {"type": ["string", "null"]},
            "top3": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "label": {"type": "string"},
                        "score": {"type": "number"},
                    },
                    "required": ["label", "score"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["decision", "predicted_label", "top3"],
        "additionalProperties": False,
    },
}


def detect_image_mime(image_bytes: bytes) -> str:
    """Detect JPEG or PNG magic bytes without external dependencies."""
    if image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if image_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    raise ManifestValidationError("Image payload is neither valid PNG nor JPEG.")


def read_jpeg_png_dimensions(image_bytes: bytes) -> tuple[int, int]:
    """Extract (width, height) from PNG or JPEG header bytes cleanly."""
    mime = detect_image_mime(image_bytes)
    if mime == "image/png" and len(image_bytes) >= 24:
        w, h = struct.unpack(">II", image_bytes[16:24])
        if w > 0 and h > 0:
            return int(w), int(h)
    if mime == "image/jpeg":
        i = 2
        n = len(image_bytes)
        while i + 4 < n:
            if image_bytes[i] != 0xFF:
                i += 1
                continue
            marker = image_bytes[i + 1]
            while marker == 0xFF and i + 2 < n:
                i += 1
                marker = image_bytes[i + 1]
            if marker in (0xD8, 0xD9) or (0xD0 <= marker <= 0xD7):
                i += 2
                continue
            if i + 4 > n:
                break
            seg_len = struct.unpack(">H", image_bytes[i + 2 : i + 4])[0]
            if (0xC0 <= marker <= 0xCF) and marker not in (0xC4, 0xC8, 0xCC):
                if i + 9 <= n:
                    h, w = struct.unpack(">HH", image_bytes[i + 5 : i + 9])
                    if w > 0 and h > 0:
                        return int(w), int(h)
                break
            i += 2 + seg_len
    raise ManifestValidationError("Could not parse image dimensions from PNG/JPEG payload.")


def compute_gpt4o_mini_image_tokens(width: int, height: int, *, detail: Literal["low", "high"] = "high") -> int:
    """Compute official OpenAI gpt-4o-mini vision tokens (base=2833, tile=5667)."""
    if detail == "low":
        return 2833
    w, h = float(width), float(height)
    if max(w, h) > 2048.0:
        ratio = 2048.0 / max(w, h)
        w, h = w * ratio, h * ratio
    scale = 768.0 / min(w, h)
    ws = round(w * scale)
    hs = round(h * scale)
    tiles = math.ceil(ws / 512.0) * math.ceil(hs / 512.0)
    return 2833 + tiles * 5667


def compute_gpt4o_mini_cost_usd(
    *,
    prompt_tokens: int,
    completion_tokens: int,
    cached_tokens: int = 0,
) -> float:
    uncached = max(0, prompt_tokens - max(0, cached_tokens))
    return (
        uncached * GPT4O_MINI_PRICING_USD_PER_M["input"]
        + max(0, cached_tokens) * GPT4O_MINI_PRICING_USD_PER_M["cached_input"]
        + completion_tokens * GPT4O_MINI_PRICING_USD_PER_M["output"]
    ) / 1_000_000.0


def compute_call_reserve_usd(width: int, height: int, *, detail: Literal["low", "high"] = "high") -> float:
    """Conservative per-request USD reserve used before sending and when API usage is unknown."""
    img_toks = compute_gpt4o_mini_image_tokens(width, height, detail=detail)
    worst_prompt_tokens = img_toks + 500
    worst_completion_tokens = 250
    return compute_gpt4o_mini_cost_usd(
        prompt_tokens=worst_prompt_tokens,
        completion_tokens=worst_completion_tokens,
        cached_tokens=0,
    )


def _resolve_openai_api_key() -> str:
    """Load OPENAI_API_KEY from environment or services/ai-service/.env without printing it."""
    key = (os.environ.get("OPENAI_API_KEY") or "").strip()
    if key:
        return key
    for candidate in (_REPO_ROOT / ".env", _REPO_ROOT / "services" / "ai-service" / ".env"):
        if candidate.is_file():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                stripped = line.strip()
                if stripped.startswith("OPENAI_API_KEY="):
                    val = stripped.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
    raise LiveApiDisabledError("OPENAI_API_KEY is missing in environment and .env files.")


class PersistentBudgetLedger:
    """Disk-backed fail-closed request/USD counter supporting safe resume without double-billing gaps."""

    def __init__(
        self,
        *,
        run_dir: Path,
        max_requests: int,
        max_budget_usd: float,
        model_id: str,
        image_detail: Literal["low", "high"],
    ) -> None:
        self.run_dir = run_dir
        self.attempts_path = run_dir / "attempts.jsonl"
        self.state_path = run_dir / "budget-state.json"
        self.max_requests = max_requests
        self.max_budget_usd = max_budget_usd
        self.model_id = model_id
        self.image_detail = image_detail
        self.total_requests = 0
        self.measured_usage_cost_usd = 0.0
        self.conservative_spent_usd = 0.0
        self.unknown_cost_attempts = 0
        self.attempts_by_key: dict[tuple[str, str], list[dict[str, Any]]] = {}

    @classmethod
    def load_or_create(
        cls,
        *,
        run_dir: Path,
        max_requests: int,
        max_budget_usd: float,
        model_id: str,
        image_detail: Literal["low", "high"],
        resume: bool,
    ) -> PersistentBudgetLedger:
        run_dir.mkdir(parents=True, exist_ok=True)
        ledger = cls(
            run_dir=run_dir,
            max_requests=max_requests,
            max_budget_usd=max_budget_usd,
            model_id=model_id,
            image_detail=image_detail,
        )
        if not resume:
            if ledger.attempts_path.exists() or ledger.state_path.exists():
                raise FileExistsError(
                    f"Live run artifacts already exist in {run_dir.name}; pass --resume to continue or pick a new run-id."
                )
            ledger._flush_state()
            return ledger

        if ledger.attempts_path.is_file():
            for line in ledger.attempts_path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                rec = json.loads(line)
                ledger.total_requests += 1
                cons = float(rec.get("conservative_charge_usd") or 0.0)
                ledger.conservative_spent_usd += cons
                ucost = rec.get("usage_cost_usd")
                if isinstance(ucost, (int, float)):
                    ledger.measured_usage_cost_usd += float(ucost)
                else:
                    ledger.unknown_cost_attempts += 1
                key = (str(rec["case_id"]), str(rec["arm"]))
                ledger.attempts_by_key.setdefault(key, []).append(rec)
        ledger._flush_state()
        return ledger

    def check_pre_call(self, *, reserve_usd: float) -> None:
        if self.total_requests + 1 > self.max_requests:
            raise LiveBudgetExhaustedError(
                f"Request cap reached ({self.total_requests}/{self.max_requests}); halting before overspend."
            )
        if self.conservative_spent_usd + reserve_usd > self.max_budget_usd + 1e-12:
            raise LiveBudgetExhaustedError(
                f"USD budget cap would be exceeded "
                f"(${self.conservative_spent_usd:.6f} + reserve ${reserve_usd:.6f} > cap ${self.max_budget_usd:.2f})."
            )

    def record_attempt(self, attempt_rec: dict[str, Any]) -> None:
        self.total_requests += 1
        cons = float(attempt_rec["conservative_charge_usd"])
        self.conservative_spent_usd += cons
        ucost = attempt_rec.get("usage_cost_usd")
        if isinstance(ucost, (int, float)):
            self.measured_usage_cost_usd += float(ucost)
        else:
            self.unknown_cost_attempts += 1
        key = (str(attempt_rec["case_id"]), str(attempt_rec["arm"]))
        self.attempts_by_key.setdefault(key, []).append(attempt_rec)

        with self.attempts_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(attempt_rec, ensure_ascii=False) + "\n")
            fh.flush()
            os.fsync(fh.fileno())
        self._flush_state()

    def _flush_state(self) -> None:
        completed = sorted(
            f"{cid}:{arm}"
            for (cid, arm), recs in self.attempts_by_key.items()
            if recs and recs[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT")
        )
        _atomic_write_json(
            self.state_path,
            {
                "modelId": self.model_id,
                "imageDetail": self.image_detail,
                "totalRequestsMade": self.total_requests,
                "maxRequests": self.max_requests,
                "measuredUsageCostUsd": round(self.measured_usage_cost_usd, 6),
                "conservativeSpentOrReservedUsd": round(self.conservative_spent_usd, 6),
                "maxBudgetUsd": self.max_budget_usd,
                "unknownCostAttempts": self.unknown_cost_attempts,
                "billingReconciledUsd": "NOT_RECONCILED_WITH_OPENAI_BILLING",
                "completedPairsCount": len(completed),
                "completedPairs": completed,
                "updatedAtUtc": datetime.now(UTC).isoformat(),
            },
        )


def _execute_openai_vision_call(
    *,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    prompt_text: str,
    image_bytes: bytes,
    timeout_seconds: float = 45.0,
    transport: Any | None = None,
    api_url: str = "https://api.openai.com/v1/chat/completions",
) -> dict[str, Any]:
    import httpx

    mime = detect_image_mime(image_bytes)
    b64 = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "model": model_id,
        "messages": [
            {
                "role": "system",
                "content": PILOT_SYSTEM_PROMPT,
            },
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt_text},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime};base64,{b64}", "detail": image_detail},
                    },
                ],
            },
        ],
        "response_format": {"type": "json_schema", "json_schema": PILOT_LIVE_RESPONSE_SCHEMA},
        "temperature": 0.0,
        "max_completion_tokens": 250,
        "store": False,
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout_seconds, transport=transport) as client:
            resp = client.post(api_url, headers=headers, json=payload)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    except httpx.TimeoutException as exc:
        return {
            "http_status": None,
            "terminal_status": "TIMEOUT",
            "retryable": True,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "error": f"timeout:{type(exc).__name__}",
        }
    except httpx.HTTPError as exc:
        return {
            "http_status": None,
            "terminal_status": "ERROR",
            "retryable": True,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "error": f"transport:{type(exc).__name__}",
        }

    req_id = resp.headers.get("x-request-id")
    if resp.status_code != 200:
        is_retryable = resp.status_code == 429 or resp.status_code >= 500
        return {
            "http_status": resp.status_code,
            "terminal_status": "ERROR",
            "retryable": is_retryable,
            "latency_ms": latency_ms,
            "openai_request_id": req_id,
            "error": f"http_{resp.status_code}",
        }

    body = resp.json()
    resp_model = body.get("model")
    usage = body.get("usage") or {}
    in_tok = usage.get("prompt_tokens")
    out_tok = usage.get("completion_tokens")
    cached_tok = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0)
    ucost: float | str = "UNKNOWN"
    if isinstance(in_tok, int) and isinstance(out_tok, int):
        ucost = compute_gpt4o_mini_cost_usd(
            prompt_tokens=in_tok,
            completion_tokens=out_tok,
            cached_tokens=int(cached_tok or 0),
        )

    msg = ((body.get("choices") or [{}])[0]).get("message") or {}
    if msg.get("refusal"):
        return {
            "http_status": 200,
            "terminal_status": "ABSTAIN",
            "abstained": True,
            "predicted_label": None,
            "top3": [],
            "decision_kind": "ABSTAIN_UNKNOWN",
            "reason_code": "MODEL_REFUSAL",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    raw_content = (msg.get("content") or "").strip()
    try:
        parsed = json.loads(raw_content)
        decision = parsed["decision"]
        pred_lbl = parsed["predicted_label"]
        raw_top3 = parsed.get("top3") or []
    except (ValueError, KeyError, TypeError) as exc:
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "abstained": True,
            "predicted_label": None,
            "top3": [],
            "decision_kind": "INVALID_OUTPUT",
            "reason_code": "INVALID_JSON",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "raw_content_excerpt": raw_content[:240],
            "error": f"json_parse_error:{type(exc).__name__}",
            "retryable": False,
        }

    clean_top3 = [
        {"label": str(item["label"]), "score": float(item["score"])}
        for item in raw_top3[:3]
        if isinstance(item, dict) and "label" in item and "score" in item
    ]

    if decision == "PREDICT":
        if pred_lbl not in CANONICAL_LABEL_SET:
            return {
                "http_status": 200,
                "terminal_status": "INVALID_OUTPUT",
                "abstained": True,
                "predicted_label": None,
                "top3": clean_top3,
                "decision_kind": "INVALID_OUTPUT",
                "reason_code": "UNKNOWN_LABEL_STRING",
                "latency_ms": latency_ms,
                "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
                "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
                "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
                "usage_cost_usd": ucost,
                "response_model": resp_model,
                "openai_request_id": req_id,
                "raw_content_excerpt": raw_content[:240],
                "error": f"label_not_in_catalog:{pred_lbl!r}",
                "retryable": False,
            }
        return {
            "http_status": 200,
            "terminal_status": "OK",
            "abstained": False,
            "predicted_label": pred_lbl,
            "top3": clean_top3 or [{"label": pred_lbl, "score": 1.0}],
            "decision_kind": "PREDICT",
            "reason_code": "NONE",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    if decision in ("ABSTAIN_UNKNOWN", "DEFER_AMBIGUOUS"):
        return {
            "http_status": 200,
            "terminal_status": "ABSTAIN",
            "abstained": True,
            "predicted_label": None,
            "top3": clean_top3,
            "decision_kind": decision,
            "reason_code": decision,
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    return {
        "http_status": 200,
        "terminal_status": "INVALID_OUTPUT",
        "abstained": True,
        "predicted_label": None,
        "top3": [],
        "decision_kind": "INVALID_OUTPUT",
        "reason_code": "UNKNOWN_DECISION_ENUM",
        "latency_ms": latency_ms,
        "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
        "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
        "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
        "usage_cost_usd": ucost,
        "response_model": resp_model,
        "openai_request_id": req_id,
        "error": f"invalid_decision:{decision!r}",
        "retryable": False,
    }


def run_live_pilot_abd(
    *,
    pilot_manifest_path: Path,
    images_root: Path,
    replay_predictions_path: Path,
    output_dir: Path,
    run_id: str,
    model_id: str = GPT4O_MINI_PINNED_MODEL,
    image_detail: Literal["low", "high"] = "high",
    max_budget_usd: float = 1.00,
    max_requests: int = 151,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    allow_live_api: bool = False,
    resume: bool = False,
    skip_model_check: bool = False,
    transport: Any | None = None,
    bootstrap_seed: int = 20261201,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    """Execute live A / B(replay) / D(vision+top3) pilot under strict fail-closed budget & resume."""
    if not allow_live_api:
        raise LiveApiDisabledError("Pass allow_live_api=True (--allow-live-api) after explicit approval.")
    if model_id != GPT4O_MINI_PINNED_MODEL:
        raise ValueError(f"Model must stay pinned to {GPT4O_MINI_PINNED_MODEL!r}; refusing auto-switch to {model_id!r}.")
    if max_budget_usd <= 0.0 or max_budget_usd > 1.00:
        raise ValueError("Refusing to exceed authorized $1.00 USD hard ceiling or non-positive budget.")

    api_key = _resolve_openai_api_key()
    meta, cases = load_manifest(pilot_manifest_path, split_filter="dev", allow_holdout=False)
    allowed_req_ceiling = max(151, 2 * len(cases) + max(21, math.ceil(0.15 * 2 * len(cases))))
    if max_requests <= 0 or max_requests > allowed_req_ceiling:
        raise ValueError(
            f"Refusing max_requests={max_requests} outside (0, {allowed_req_ceiling}] for {len(cases)} cases."
        )
    arm_b_replay = ReplayLookupArmB(replay_predictions_path, expected_model_sha256=expected_model_sha256)

    case_bytes: dict[str, bytes] = {}
    case_dims: dict[str, tuple[int, int]] = {}
    b_records: list[PredictionRecord] = []
    b_by_id: dict[str, PredictionRecord] = {}

    for c in cases:
        raw_bytes = _resolve_image_bytes(c, images_root)
        case_bytes[c.case_id] = raw_bytes
        case_dims[c.case_id] = read_jpeg_png_dimensions(raw_bytes)
        b_rec = arm_b_replay.evaluate_case(c, raw_bytes)
        b_records.append(b_rec)
        b_by_id[c.case_id] = b_rec

    model_check: dict[str, Any] = {"checked": False}
    if not skip_model_check:
        import httpx

        with httpx.Client(timeout=15.0, transport=transport) as client:
            m_resp = client.get(
                f"https://api.openai.com/v1/models/{model_id}",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        if m_resp.status_code != 200:
            raise LiveApiDisabledError(f"OpenAI model check returned HTTP {m_resp.status_code} for {model_id}.")
        model_info = m_resp.json()
        model_check = {"checked": True, "id": model_info.get("id"), "ownedBy": model_info.get("owned_by")}

    run_dir = output_dir / run_id
    ledger = PersistentBudgetLedger.load_or_create(
        run_dir=run_dir,
        max_requests=max_requests,
        max_budget_usd=max_budget_usd,
        model_id=model_id,
        image_detail=image_detail,
        resume=resume,
    )

    # Pre-check nominal cost estimate before making any inference calls
    nominal_reserve = sum(2.0 * compute_call_reserve_usd(*case_dims[c.case_id], detail=image_detail) for c in cases)

    def _run_pair_arm(case: ManifestCase, arm_name: Literal["A", "D"]) -> PredictionRecord:
        existing = ledger.attempts_by_key.get((case.case_id, arm_name), [])
        if existing and existing[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"):
            last = existing[-1]
        else:
            raw_bytes = case_bytes[case.case_id]
            w, h = case_dims[case.case_id]
            reserve_usd = compute_call_reserve_usd(w, h, detail=image_detail)
            b_rec = b_by_id[case.case_id]
            if arm_name == "A":
                payload_check = build_arm_a_input(case, raw_bytes, prompt_version="arm-a-v1")
                prompt_text = str(payload_check["prompt"])
            else:
                payload_check = build_arm_d_input(case, raw_bytes, b_rec, prompt_version="arm-d-v1")
                prompt_text = str(payload_check["prompt"])

            attempts_used = len(existing)
            max_attempts = 2
            while attempts_used < max_attempts:
                ledger.check_pre_call(reserve_usd=reserve_usd)
                res = _execute_openai_vision_call(
                    api_key=api_key,
                    model_id=model_id,
                    image_detail=image_detail,
                    prompt_text=prompt_text,
                    image_bytes=raw_bytes,
                    transport=transport,
                )
                attempts_used += 1
                ucost = res.get("usage_cost_usd", "UNKNOWN")
                cons_charge = float(ucost) if isinstance(ucost, (int, float)) else reserve_usd
                attempt_rec = {
                    "attempt_seq": ledger.total_requests + 1,
                    "case_id": case.case_id,
                    "arm": arm_name,
                    "attempt_num": attempts_used,
                    "timestamp_utc": datetime.now(UTC).isoformat(),
                    "model_id": model_id,
                    "response_model": res.get("response_model"),
                    "image_detail": image_detail,
                    "http_status": res.get("http_status"),
                    "terminal_status": res["terminal_status"],
                    "abstained": bool(res.get("abstained", True)),
                    "predicted_label": res.get("predicted_label"),
                    "top3": list(res.get("top3") or []),
                    "decision_kind": res.get("decision_kind", "OPERATIONAL_FAILURE"),
                    "reason_code": res.get("reason_code", res["terminal_status"]),
                    "latency_ms": float(res["latency_ms"]),
                    "input_tokens": res.get("input_tokens", "UNKNOWN"),
                    "cached_tokens": res.get("cached_tokens", "UNKNOWN"),
                    "output_tokens": res.get("output_tokens", "UNKNOWN"),
                    "usage_cost_usd": ucost,
                    "conservative_charge_usd": round(cons_charge, 8),
                    "openai_request_id": res.get("openai_request_id"),
                    "error": res.get("error"),
                }
                ledger.record_attempt(attempt_rec)
                last = attempt_rec
                if last["terminal_status"] in ("OK", "ABSTAIN", "INVALID_OUTPUT") or not res.get("retryable"):
                    break

        return PredictionRecord(
            case_id=case.case_id,
            arm=arm_name,
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status=last["terminal_status"],
            abstained=bool(last.get("abstained", True)),
            predicted_label=last.get("predicted_label"),
            top3=list(last.get("top3") or []),
            decision_kind=str(last.get("decision_kind", "OPERATIONAL_FAILURE")),
            reason_code=str(last.get("reason_code", last["terminal_status"])),
            latency_ms=float(last["latency_ms"]),
            input_tokens=last.get("input_tokens", "UNKNOWN"),
            output_tokens=last.get("output_tokens", "UNKNOWN"),
            estimated_cost_usd=last.get("usage_cost_usd", "UNKNOWN"),
            model_id=str(last.get("response_model") or model_id),
            prompt_version="arm-a-v1" if arm_name == "A" else "arm-d-v1",
            error=last.get("error"),
            raw_metadata={"attemptCount": len(ledger.attempts_by_key.get((case.case_id, arm_name), []))},
        )

    a_records: list[PredictionRecord] = []
    d_records: list[PredictionRecord] = []
    for c in cases:
        a_records.append(_run_pair_arm(c, "A"))
        d_records.append(_run_pair_arm(c, "D"))

    by_arm: dict[ArmName, list[PredictionRecord]] = {"B": b_records, "A": a_records, "D": d_records}
    arm_summaries = {name: compute_arm_metrics(recs) for name, recs in by_arm.items()}
    all_records = b_records + a_records + d_records

    paired = {
        "B_vs_A": compute_paired_comparison(
            a_records, b_records, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations
        ),
        "D_vs_A": compute_paired_comparison(
            a_records, d_records, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations
        ),
    }
    pilot_abd = _compute_pilot_abd_summary(by_arm, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations)

    all_slices = sorted({tag for c in cases for tag in c.slice_tags})
    slice_summaries: dict[str, dict[str, Any]] = {}
    for s_tag in all_slices:
        slice_summaries[s_tag] = {}
        for arm_name, recs in by_arm.items():
            sub = [r for r in recs if s_tag in r.slice_tags]
            if sub:
                slice_summaries[s_tag][arm_name] = compute_arm_metrics(sub)

    run_manifest = {
        "runId": run_id,
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "manifestPath": _safe_manifest_label(pilot_manifest_path),
        "manifestSha256": sha256_hex(pilot_manifest_path.read_bytes()),
        "replayPredictionsSha256": sha256_hex(replay_predictions_path.read_bytes()),
        "promptASha256": sha256_hex(build_arm_a_prompt().encode("utf-8")),
        "promptDTemplateSha256": sha256_hex(build_arm_d_template().encode("utf-8")),
        "responseSchemaSha256": sha256_hex(
            json.dumps(PILOT_LIVE_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ),
        "fixtureKind": meta.get("fixtureKind", "INTERNAL_PILOT_NOT_NEW_HOLDOUT"),
        "splitFilter": "dev",
        "allowHoldout": False,
        "liveApiEnabled": True,
        "caseCount": len(cases),
        "pinnedModel": model_id,
        "modelAvailabilityCheck": model_check,
        "modelDeprecationNotice": "Deprecated Oct 14, 2026; shutdown scheduled Jan 14, 2027",
        "imageDetail": image_detail,
        "pricingPerMillionTokensUsd": GPT4O_MINI_PRICING_USD_PER_M,
        "budget": {
            "maxBudgetUsd": max_budget_usd,
            "maxRequests": max_requests,
            "preflightNominalReserveUsd": round(nominal_reserve, 6),
            "totalRequestsMade": ledger.total_requests,
            "measuredUsageCostUsd": round(ledger.measured_usage_cost_usd, 6),
            "conservativeSpentOrReservedUsd": round(ledger.conservative_spent_usd, 6),
            "unknownCostAttempts": ledger.unknown_cost_attempts,
            "billingReconciledUsd": "NOT_RECONCILED_WITH_OPENAI_BILLING_DASHBOARD",
        },
        "bootstrap": {"seed": bootstrap_seed, "iterations": bootstrap_iterations},
    }
    summary = {
        "run_id": run_id,
        "fixture_kind": meta.get("fixtureKind", "INTERNAL_PILOT_NOT_NEW_HOLDOUT"),
        "split_filter": "dev",
        "live_api_enabled": True,
        "case_count": len(cases),
        "arm_models": {"B": "IMAGE-001", "A": model_id, "D": model_id},
        "arms": arm_summaries,
        "slices": slice_summaries,
        "paired_vs_a": paired,
        "pilot_abd": pilot_abd,
        "cost_and_budget": run_manifest["budget"],
    }
    report_md = render_markdown_report(run_id=run_id, manifest_meta=meta, summary=summary)
    report_md += (
        "\n## Chi phí thực đo từ API Usage vs Đối soát Billing\n\n"
        f"- **Số request thực hiện (gồm retry):** `{ledger.total_requests} / {max_requests}`\n"
        f"- **Chi phí tính từ `usage` API (`$0.15/1M` input, `$0.075/1M` cached, `$0.60/1M` output):** **`${ledger.measured_usage_cost_usd:.6f}` USD**\n"
        f"- **Mức trừ dự phòng bền vững (gồm call lỗi/chưa rõ usage):** **`${ledger.conservative_spent_usd:.6f}` / `${max_budget_usd:.2f}` USD**\n"
        "- **Số tiền đã đối soát Billing OpenAI Dashboard:** `CHƯA ĐỐI SOÁT` (cần người dùng đối chiếu hóa đơn/Usage dashboard sau khi kết thúc).\n"
    )

    jsonl_body = "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in all_records)
    _atomic_write_json(run_dir / "run-manifest.json", run_manifest)
    _atomic_write_text(run_dir / "predictions.jsonl", jsonl_body)
    _atomic_write_json(run_dir / "summary.json", summary)
    _atomic_write_text(run_dir / "report.md", report_md)

    return {
        "run_dir": str(run_dir),
        "run_manifest": run_manifest,
        "summary": summary,
    }


def _classify_controversy_bucket(row: dict[str, Any]) -> str:
    src = str(row.get("source_label") or "")
    ev = str(row.get("evaluability") or "")
    norm = str(row.get("normalized_label") or "")
    if src == "object" and norm == "plank":
        return "object_mislabeled_as_plank"
    if norm == "OUT_OF_CATALOG:cobra_pose" and (src == "object" or "cross_label" in str(row.get("review_note") or "")):
        return "object_or_snake_cobra_pose"
    if src == "Squat" and ev == "AMBIGUOUS":
        return "squat_ambiguous_special_frame"
    if src == "Plank" and ev == "KNOWN_IN_CATALOG":
        return "plank_diagram_text_overlay"
    return "ooc_diagram_illustration_overlay"


def select_external_dev_pilot_cases(
    audit_cases: list[dict[str, Any]],
    *,
    class_quotas: dict[str, int] | None = None,
    sampling_seed: str = "extdev-pilot-20261202-v1",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, dict[str, int]]]:
    """Select stratified external-dev pilot cases by (normalized_label, source_group) blind to model outcomes."""
    quotas = dict(class_quotas or EXTERNAL_DEV_DEFAULT_QUOTAS)
    forbidden_pred_keys = {
        "top1_label",
        "top1_score",
        "top2_label",
        "top2_score",
        "margin_top1_top2",
        "top3",
        "correct",
        "predicted_label",
    }

    clean_reps: list[dict[str, Any]] = []
    excluded_reps: list[dict[str, Any]] = []
    seen_clean_groups: set[str] = set()
    seen_excl_groups: set[str] = set()

    for row in audit_cases:
        leaked = forbidden_pred_keys & set(row.keys())
        if leaked:
            raise LeakageViolationError(
                f"External-dev pilot selection must be blind to IMAGE-001 outputs; forbidden keys found: {sorted(leaked)}"
            )
        if not row.get("is_group_representative", False):
            continue
        grp = str(row["source_group"])
        if row.get("review_status") == "PROVISIONAL_SINGLE_REVIEWER":
            if grp in seen_clean_groups:
                raise ManifestValidationError(f"Duplicate group representative in clean pool: {grp}")
            seen_clean_groups.add(grp)
            clean_reps.append(row)
        else:
            if grp in seen_excl_groups:
                raise ManifestValidationError(f"Duplicate group representative in excluded pool: {grp}")
            seen_excl_groups.add(grp)
            excluded_reps.append(row)

    group_overlap = seen_clean_groups & seen_excl_groups
    if group_overlap:
        raise ManifestValidationError(f"Clean and excluded pools share source_groups: {sorted(group_overlap)}")

    pool_by_class: dict[str, list[dict[str, Any]]] = {}
    for row in clean_reps:
        pool_by_class.setdefault(str(row["normalized_label"]), []).append(row)

    excl_by_class: dict[str, int] = {}
    for row in excluded_reps:
        lbl = str(row["normalized_label"])
        excl_by_class[lbl] = excl_by_class.get(lbl, 0) + 1

    picked_rows: list[dict[str, Any]] = []
    class_pool_counts: dict[str, dict[str, int]] = {}
    for cls_lbl, quota in quotas.items():
        if quota < 1:
            raise ValueError(f"Quota for {cls_lbl!r} must be >= 1")
        candidates = pool_by_class.get(cls_lbl, [])
        if len(candidates) < quota:
            raise ManifestValidationError(
                f"Class {cls_lbl!r} only has {len(candidates)} clean source_groups (< quota {quota})."
            )
        ordered = sorted(
            candidates,
            key=lambda r: hashlib.sha256(f"{sampling_seed}:{cls_lbl}:{r['source_group']}".encode()).hexdigest(),
        )
        picked = ordered[:quota]
        picked_rows.extend(picked)
        class_pool_counts[cls_lbl] = {
            "clean_provisional_pool": len(candidates),
            "excluded_controversial": excl_by_class.get(cls_lbl, 0),
            "selected_for_pilot": len(picked),
        }

    # Deterministic opaque case_id assignment independent of class order
    shuffled = sorted(
        picked_rows,
        key=lambda r: hashlib.sha256(f"{sampling_seed}:order:{r['source_group']}".encode()).hexdigest(),
    )
    pilot_cases: list[dict[str, Any]] = []
    selected_meta_rows: list[dict[str, Any]] = []
    for idx, row in enumerate(shuffled, start=1):
        case_id = f"extdev-{idx:03d}"
        norm_lbl = str(row["normalized_label"])
        ev = str(row["evaluability"])
        short_name = norm_lbl.split(":", 1)[-1].replace(" ", "_")
        ev_tag = "known_in_catalog" if ev == "KNOWN_IN_CATALOG" else "out_of_catalog"
        pilot_cases.append(
            {
                "case_id": case_id,
                "image_sha256": str(row["image_sha256"]),
                "protected_uri": str(row["relative_file"]),
                "source_group": str(row["source_group"]),
                "split": "dev",
                "ground_truth": norm_lbl,
                "evaluability": ev,
                "slice_tags": [
                    "external_dev_pilot_provisional",
                    ev_tag,
                    f"class_{short_name}",
                    f"source_{str(row['source_label']).lower()}",
                ],
                "consent_reference": str(row.get("source_provenance") or "ROBOFLOW_SCU_FITNESS_V1_TRAIN_ONLY_ORIGIN_UNVERIFIED"),
                "label_version": DEFAULT_LABEL_VERSION,
            }
        )
        selected_meta_rows.append(
            {
                "case_id": case_id,
                "audit_case_id": str(row["case_id"]),
                "source_group": str(row["source_group"]),
                "relative_file": str(row["relative_file"]),
                "base_prefix": str(row["base_prefix"]),
                "source_label": str(row["source_label"]),
                "provisional_label": norm_lbl,
                "evaluability": ev,
                "review_status": str(row["review_status"]),
                "review_note": str(row["review_note"]),
                "image_sha256": str(row["image_sha256"]),
                "width": int(row["width"]),
                "height": int(row["height"]),
                "bytes": int(row["bytes"]),
            }
        )

    return pilot_cases, selected_meta_rows, excluded_reps, class_pool_counts


def _render_extdev_contact_sheet(
    *,
    items: list[dict[str, Any]],
    train_dir: Path,
    title: str,
    out_path: Path,
    line1_fn: Any,
    line2_fn: Any,
) -> None:
    from PIL import Image, ImageDraw

    cols = 6
    cell_w, cell_h, thumb_sz = 215, 230, 180
    rows = max(1, math.ceil(len(items) / cols))
    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h + 40), (247, 247, 247))
    draw = ImageDraw.Draw(canvas)
    draw.text((10, 10), title, fill=(15, 15, 15))
    for idx, item in enumerate(items):
        r_idx, c_idx = idx // cols, idx % cols
        x0, y0 = c_idx * cell_w + 12, 40 + r_idx * cell_h + 6
        with Image.open(train_dir / item["relative_file"]) as im:
            thumb = im.convert("RGB").resize((thumb_sz, thumb_sz))
        canvas.paste(thumb, (x0, y0))
        draw.text((x0, y0 + thumb_sz + 3), line1_fn(idx, item)[:31], fill=(20, 30, 140))
        draw.text((x0, y0 + thumb_sz + 18), line2_fn(idx, item)[:31], fill=(40, 40, 40))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)


def _render_extdev_confirmation_markdown(
    *,
    class_pool_counts: dict[str, dict[str, int]],
    review_pilot_rows: list[dict[str, Any]],
    excluded_rows: list[dict[str, Any]],
    sampling_seed: str,
    has_sheets: bool,
) -> str:
    bucket_labels = {
        "object_mislabeled_as_plank": "1) Nhóm `object` nhìn giống `plank` (gán nhầm `object` trong COCO export)",
        "object_or_snake_cobra_pose": "2) Nhóm `object` / `Snake` trùng chéo nhãn → đề xuất `OUT_OF_CATALOG:cobra_pose`",
        "squat_ambiguous_special_frame": "3) Nhóm `Squat` khung hình đặc biệt → `AMBIGUOUS` (2 người / infographic / collage)",
        "plank_diagram_text_overlay": "4) Nhóm `Plank` có sơ đồ & chữ hướng dẫn phủ lên ảnh",
        "ooc_diagram_illustration_overlay": "5) Nhóm ngoài danh mục (`Baby`/`Snake`/`Sideplank`/`Superman`) dạng tranh vẽ / chữ phủ",
    }
    lines = [
        "# Bảng Xác Nhận Nhãn — External-Dev Pilot (`fitness.v1i.coco/train`)",
        "",
        "> **Phạm vi dữ liệu:** Chỉ đọc **`fitness.v1i.coco/train/`** (`valid/` và `test/` **CHƯA MỞ**).  ",
        "> **Trạng thái nhãn:** **`PROVISIONAL_SINGLE_REVIEWER`** (`reviewerCount=1`, `independentDualReviewCompleted=false`). Mọi nhãn trong tập đánh giá chính dưới đây mới qua **1 reviewer** rà soát trực quan, **KHÔNG** hiển thị dự đoán của `IMAGE-001` để phục vụ review độc lập.  ",
        f"> **Tách nhóm tranh cãi:** Toàn bộ **`{len(excluded_rows)}` `source_group`** gắn `NEEDS_USER_CONFIRMATION` đã được **tách hoàn toàn khỏi tập đánh giá chính** (lưu riêng tại `excluded-controversial-47-manifest.json` & `excluded-controversial-47.csv`).  ",
        "> **Giới hạn domain:** Chỉ có **`2/22` bài thuộc danh mục (`plank`, `squat`)** + **`4` nhóm ngoài danh mục (`side_plank`, `child_pose`, `cobra_pose`, `superman`)**; toàn bộ ảnh đã qua Roboflow `640×640 Stretch` + box brightness.",
        "",
        "## 1. Tóm tắt tách nhóm tranh cãi & quy tắc chọn mẫu cố định",
        "",
        f"- **Quy tắc chọn mẫu:** Lấy `1` ảnh đại diện cho mỗi `source_group` sạch (`PROVISIONAL_SINGLE_REVIEWER`), sắp thứ tự bằng `sha256('{sampling_seed}:' + normalized_label + ':' + source_group)` (hoàn toàn **mù** với đúng/sai của `IMAGE-001`), sau đó xáo trộn ID thành `extdev-001` .. `extdev-{len(review_pilot_rows):03d}`.",
        "",
        "| Nhãn chuẩn hóa (`provisional`) | Phân loại (`evaluability`) | Tổng `source_group` sạch (provisional) | Nhóm tranh cãi đã tách (`NEEDS_USER_CONFIRMATION`) | Số mẫu chọn vào Pilot |",
        "|---|---|---:|---:|---:|",
    ]
    total_clean = 0
    total_excl = 0
    total_sel = 0
    for cls_lbl, counts in class_pool_counts.items():
        ev = "KNOWN_IN_CATALOG" if not cls_lbl.startswith("OUT_OF_CATALOG:") else "OUT_OF_CATALOG"
        total_clean += counts["clean_provisional_pool"]
        total_excl += counts["excluded_controversial"]
        total_sel += counts["selected_for_pilot"]
        lines.append(
            f"| `{cls_lbl}` | `{ev}` | {counts['clean_provisional_pool']} | {counts['excluded_controversial']} | **{counts['selected_for_pilot']}** |"
        )
    ambig_excl = sum(1 for r in excluded_rows if r["proposed_evaluability"] == "AMBIGUOUS")
    total_excl += ambig_excl
    lines.append(f"| `AMBIGUOUS:squat_special_frame` | `AMBIGUOUS` (tách riêng) | 0 | {ambig_excl} | **0 (đã tách)** |")
    lines.append(f"| **Tổng cộng** | — | **{total_clean}** | **{total_excl}** | **{total_sel}** |")

    if has_sheets:
        lines.extend([
            "",
            "## 2. Contact Sheets trực quan (lưu ngoài repo để tránh copy ảnh bên thứ ba)",
            "",
            f"- **Tập Pilot chính (`{len(review_pilot_rows)}` ảnh, đánh số `[#01]`..`[#70]` khớp cột `#` bên dưới):** `contact-sheet-extdev-pilot-70.png` (trong thư mục scratch ngoài repo).",
            f"- **Tập tách riêng còn tranh cãi (`{len(excluded_rows)}` ảnh, đánh số `[#01]`..`[#47]`):** `contact-sheet-extdev-excluded-47.png` (trong thư mục scratch ngoài repo).",
        ])

    lines.extend([
        "",
        f"## 3. Bảng xác nhận nhãn Pilot chính (`{len(review_pilot_rows)}` ca — `PROVISIONAL_SINGLE_REVIEWER`, mù với `IMAGE-001`)",
        "",
        "Đề nghị Reviewer 2 / chủ dự án đối chiếu cột `#` với `contact-sheet-extdev-pilot-70.png` (hoặc `label-confirmation-pilot-70.csv`). Nếu đồng ý toàn bộ từng lớp có thể xác nhận theo lô; nếu nghi ngờ ca nào ghi rõ mã `extdev-XXX`.",
        "",
        "| `#` | `case_id` | `source_group` | `base_prefix` | `source_label` | Nhãn provisional | `evaluability` | Trạng thái | Xác nhận (`OK` / sửa) |",
        "|---:|---|---|---|---|---|---|---|---|",
    ])
    for r in review_pilot_rows:
        lines.append(
            f"| {r['sheet_index']} | `{r['case_id']}` | `{r['source_group']}` | `{r['base_prefix']}` | `{r['source_label']}` | "
            f"`{r['provisional_label']}` | `{r['evaluability']}` | `{r['review_status']}` | `[ ]` |"
        )

    lines.extend([
        "",
        f"## 4. Các nhóm còn tranh cãi đã tách khỏi tập đánh giá chính (`{len(excluded_rows)}` `source_group` — `NEEDS_USER_CONFIRMATION`)",
        "",
        "Các nhóm dưới đây **KHÔNG** có mặt trong `pilot-manifest.json` và **KHÔNG** đưa vào điểm đánh giá chính cho tới khi được user / reviewer 2 xác nhận chính thức.",
        "",
    ])
    by_bucket: dict[str, list[dict[str, Any]]] = {}
    for r in excluded_rows:
        by_bucket.setdefault(r["controversy_bucket"], []).append(r)
    for bucket_key, bucket_title in bucket_labels.items():
        items = by_bucket.get(bucket_key, [])
        if not items:
            continue
        lines.extend([
            f"### {bucket_title} (`{len(items)}` nhóm)",
            "",
            "| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |",
            "|---:|---|---|---|---|---|---|---|",
        ])
        for r in items:
            lines.append(
                f"| {r['sheet_index']} | `{r['original_case_id']}` | `{r['source_group']}` | `{r['base_prefix']}` | `{r['source_label']}` | "
                f"`{r['proposed_label']}` (`{r['proposed_evaluability']}`) | {r['review_note']} | `[ ]` |"
            )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def build_external_dev_pilot_proposal(
    *,
    pilot_cases: list[dict[str, Any]],
    class_pool_counts: dict[str, dict[str, int]],
    excluded_count: int,
    dims_by_case: dict[str, tuple[int, int]],
    frozen_hashes: dict[str, str],
    sampling_seed: str,
    expected_model_sha256: str,
) -> dict[str, Any]:
    """Build frozen config, request caps, and standalone budget request (zero inheritance from prior pilot)."""
    n_cases = len(pilot_cases)
    nominal_a = n_cases
    nominal_d = n_cases
    nominal_total = nominal_a + nominal_d
    hard_request_cap = nominal_total + max(21, math.ceil(0.15 * nominal_total))

    img_tokens_high = [compute_gpt4o_mini_image_tokens(w, h, detail="high") for w, h in dims_by_case.values()]
    img_tokens_low = [compute_gpt4o_mini_image_tokens(w, h, detail="low") for w, h in dims_by_case.values()]
    reserve_high_nominal = sum(2.0 * compute_call_reserve_usd(w, h, detail="high") for w, h in dims_by_case.values())
    reserve_low_nominal = sum(2.0 * compute_call_reserve_usd(w, h, detail="low") for w, h in dims_by_case.values())
    per_call_reserve_high = max(compute_call_reserve_usd(w, h, detail="high") for w, h in dims_by_case.values())
    per_call_reserve_low = max(compute_call_reserve_usd(w, h, detail="low") for w, h in dims_by_case.values())
    reserve_high_hard_cap = hard_request_cap * per_call_reserve_high
    reserve_low_hard_cap = hard_request_cap * per_call_reserve_low

    # Realistic expected usage based on measured prompt (~322 A / ~434 D text tokens) + observed ~65 completion tokens
    avg_text_in = 378
    avg_out = 65
    expected_in_high = sum(img_tokens_high) * 2 + nominal_total * avg_text_in
    expected_in_low = sum(img_tokens_low) * 2 + nominal_total * avg_text_in
    expected_out_total = nominal_total * avg_out
    expected_cost_high = compute_gpt4o_mini_cost_usd(prompt_tokens=expected_in_high, completion_tokens=expected_out_total)
    expected_cost_low = compute_gpt4o_mini_cost_usd(prompt_tokens=expected_in_low, completion_tokens=expected_out_total)

    return {
        "proposalStatus": "FROZEN_AWAITING_BUDGET_AND_LABEL_CONFIRMATION_NO_PAID_CALLS_MADE",
        "scopeNotice": (
            "EXTERNAL_DEV_PILOT_PROVISIONAL (fitness.v1i.coco/train ONLY; valid/test UNOPENED; "
            "provisional 1-reviewer labels; 47 NEEDS_USER_CONFIRMATION groups excluded)"
        ),
        "budgetInheritancePolicy": "NONE_SEPARATE_BUDGET_REQUIRED (does NOT inherit remaining balance from internal-pilot-20261201)",
        "samplingPolicy": {
            "samplingSeed": sampling_seed,
            "blindToImage001Outcomes": True,
            "oneRepresentativePerSourceGroup": True,
            "excludedControversialGroupCount": excluded_count,
            "classQuotasAndPools": class_pool_counts,
        },
        "frozenHashes": frozen_hashes,
        "arms": {
            "A": {
                "role": "Independent Multimodal LLM Vision (no B candidates, no ground_truth, opaque extdev-XXX ID)",
                "proposedPrimaryModel": GPT4O_MINI_PINNED_MODEL,
                "modelDeprecationNotice": "Deprecated Oct 14, 2026; shutdown scheduled Jan 14, 2027",
                "optionalHighCapacityAlternative": "gpt-4o-2024-11-20",
                "recommendedImageDetail": "high",
                "temperature": 0.0,
                "maxCompletionTokens": 250,
                "promptVersion": "arm-a-v1",
                "systemPrompt": PILOT_SYSTEM_PROMPT,
                "promptTemplate": build_arm_a_prompt(),
            },
            "B": {
                "role": "IMAGE-001 (top1_argmax, no threshold tuning, 0 API requests)",
                "modelSha256": expected_model_sha256,
                "policy": "top1_argmax (verified from existing train/ audit & CPU replay)",
            },
            "D": {
                "role": "Multimodal LLM Vision + IMAGE-001 Top-3 (NOT forced inside top-3; allows UNKNOWN / ASK)",
                "proposedPrimaryModel": GPT4O_MINI_PINNED_MODEL,
                "recommendedImageDetail": "high",
                "temperature": 0.0,
                "maxCompletionTokens": 250,
                "promptVersion": "arm-d-v1",
                "systemPrompt": PILOT_SYSTEM_PROMPT,
                "promptTemplate": build_arm_d_template(),
            },
        },
        "requestBudget": {
            "pilotCaseCount": n_cases,
            "knownCaseCount": sum(1 for c in pilot_cases if c["evaluability"] == "KNOWN_IN_CATALOG"),
            "oocCaseCount": sum(1 for c in pilot_cases if c["evaluability"] == "OUT_OF_CATALOG"),
            "armARequestsNominal": nominal_a,
            "armBRequests": 0,
            "armDRequestsNominal": nominal_d,
            "totalRequestsNominal": nominal_total,
            "hardMaxRequestsWithRetries": hard_request_cap,
        },
        "tokenAndCostEstimate": {
            "pricingStatus": "ESTIMATE_VERIFY_OPENAI_BILLING_AT_RUN_TIME",
            "pricingPerMillionTokensUsd": GPT4O_MINI_PRICING_USD_PER_M,
            "imageDimensions": sorted({f"{w}x{h}" for w, h in dims_by_case.values()}),
            "detailHigh": {
                "imageTokensPerCall": img_tokens_high[0],
                "expectedTotalInputTokensNominal": expected_in_high,
                "expectedTotalOutputTokensNominal": expected_out_total,
                "expectedActualCostUsdNominal": round(expected_cost_high, 6),
                "conservativeNominalReserveUsd": round(reserve_high_nominal, 6),
                "worstCaseAtHardRequestCapUsd": round(reserve_high_hard_cap, 6),
                "recommendedSeparateHardUsdCap": 1.00,
            },
            "detailLow": {
                "imageTokensPerCall": img_tokens_low[0],
                "expectedTotalInputTokensNominal": expected_in_low,
                "expectedTotalOutputTokensNominal": expected_out_total,
                "expectedActualCostUsdNominal": round(expected_cost_low, 6),
                "conservativeNominalReserveUsd": round(reserve_low_nominal, 6),
                "worstCaseAtHardRequestCapUsd": round(reserve_low_hard_cap, 6),
                "recommendedSeparateHardUsdCap": 0.25,
            },
        },
    }


def _render_extdev_proposal_markdown(proposal: dict[str, Any]) -> str:
    req = proposal["requestBudget"]
    tok = proposal["tokenAndCostEstimate"]
    dh = tok["detailHigh"]
    dl = tok["detailLow"]
    fh = proposal["frozenHashes"]
    lines = [
        "# Đề Xuất & Đóng Băng Pilot External-Dev A / B / D (`fitness.v1i.coco/train`)",
        "",
        f"> **Trạng thái:** `{proposal['proposalStatus']}`  ",
        f"> **Phạm vi:** `{proposal['scopeNotice']}`  ",
        f"> **Chính sách ngân sách:** `{proposal['budgetInheritancePolicy']}`",
        "",
        "## 1. Quy tắc chọn mẫu & tách nhóm tranh cãi",
        "",
        f"- **Tổng mẫu pilot:** **`{req['pilotCaseCount']}`** ảnh (`{req['knownCaseCount']}` Known [`15` `plank` + `15` `squat`] + `{req['oocCaseCount']}` Out-of-Catalog [`10` `side_plank` + `10` `child_pose` + `10` `cobra_pose` + `10` `superman`]).",
        f"- **Độc lập nguồn:** Đúng `1` đại diện / `source_group` (`{req['pilotCaseCount']}` `source_group` duy nhất).",
        "- **Tách nhóm tranh cãi:** `47` nhóm `NEEDS_USER_CONFIRMATION` đã tách riêng khỏi tập đánh giá chính (`excluded-controversial-47-manifest.json`).",
        f"- **Không chọn theo kết quả `IMAGE-001`:** Chọn bằng hash cố định `sha256('{proposal['samplingPolicy']['samplingSeed']}:' + class + ':' + source_group)` chỉ từ manifest cấu trúc (`dev-manifest-full-851.json`, không chứa prediction).",
        "- **Trạng thái nhãn:** `PROVISIONAL_SINGLE_REVIEWER` (mời review thêm qua [label-confirmation-table.md](label-confirmation-table.md) trước khi mở live run).",
        "",
        "## 2. Cấu hình A / B / D & Hash đã đóng băng trước Live Run",
        "",
        "| Thành phần | SHA-256 đóng băng |",
        "|---|---|",
        f"| `pilot-manifest.json` (`{req['pilotCaseCount']}` ca) | `{fh['pilotManifestSha256']}` |",
        f"| `excluded-controversial-47-manifest.json` (`47` nhóm tách riêng) | `{fh.get('excludedControversialManifestSha256', 'CARRIED_FROM_V1')}` |",
        f"| `arm-b-replay-predictions.jsonl` (`IMAGE-001` CPU verified) | `{fh['armBReplayPredictionsSha256']}` |",
        f"| `prompt_a` (`arm-a-v1`) | `{fh['promptASha256']}` |",
        f"| `prompt_d_template` (`arm-d-v1`) | `{fh['promptDTemplateSha256']}` |",
        f"| `system_prompt` | `{fh['systemPromptSha256']}` |",
        f"| `response_format` (`PILOT_LIVE_RESPONSE_SCHEMA`) | `{fh['responseSchemaSha256']}` |",
        f"| `IMAGE-001` model weights | `{fh['bundleModelSha256']}` |",
        "",
        "- **Nhánh A (LLM Vision độc lập):** Nhận bytes ảnh + 22 nhãn + quyền trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER`; chặn fail-closed `ground_truth`, tên file và output B.",
        "- **Nhánh B (`IMAGE-001`):** Tái sử dụng đúng dự đoán `top1_argmax` đã kiểm chứng parity/SHA-256 (0 request API, không chỉnh threshold hay retrain).",
        "- **Nhánh D (LLM Vision + Top-3 `IMAGE-001`):** Nhận cùng bytes ảnh như A + Top-3 softmax chưa hiệu chuẩn từ B; **không bị ép chọn trong Top-3** và được phép trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER` (`ASK`).",
        "",
        "## 3. Dự toán chi phí & giới hạn Request (Xin ngân sách riêng — Không kế thừa pilot trước)",
        "",
        "| Tham số | Giá trị đề xuất |",
        "|---|---|",
        f"| Model vision chính đề xuất | `{proposal['arms']['A']['proposedPrimaryModel']}` *(lưu ý: deprecated 14/10/2026, shutdown 14/01/2027; khớp pilot nội bộ để so sánh trực tiếp)* |",
        "| `temperature` / `max_completion_tokens` | `0.0` / `250` (`strict json_schema`, `store=false`) |",
        f"| Kích thước ảnh đầu vào | `{', '.join(tok['imageDimensions'])}` |",
        f"| Số request danh định | **`{req['totalRequestsNominal']}`** (`A={req['armARequestsNominal']}`, `B=0`, `D={req['armDRequestsNominal']}`) |",
        f"| **Trần request cứng (gồm retry <=15%)** | **`{req['hardMaxRequestsWithRetries']}`** |",
        f"| **Dự toán `detail=high` (Khuyến nghị)** | `{dh['imageTokensPerCall']:,}` image tok/call; danh định ~`{dh['expectedTotalInputTokensNominal']:,}` in + ~`{dh['expectedTotalOutputTokensNominal']:,}` out → kỳ vọng **`~${dh['expectedActualCostUsdNominal']:.4f}`**, reserve danh định **`${dh['conservativeNominalReserveUsd']:.4f}`**, trần tuyệt đối tại `{req['hardMaxRequestsWithRetries']}` req = **`${dh['worstCaseAtHardRequestCapUsd']:.4f}`** |",
        f"| **Ngân sách riêng đề xuất (`detail=high`)** | **`${dh['recommendedSeparateHardUsdCap']:.2f}` USD** *(xin cấp mới hoàn toàn, không kế thừa số dư pilot trước)* |",
        f"| Phương án tiết kiệm `detail=low` | `{dl['imageTokensPerCall']:,}` image tok/call → kỳ vọng **`~${dl['expectedActualCostUsdNominal']:.4f}`**, tối đa `{req['hardMaxRequestsWithRetries']}` req = **`${dl['worstCaseAtHardRequestCapUsd']:.4f}`** (trần đề xuất **`${dl['recommendedSeparateHardUsdCap']:.2f}` USD**) |",
        "",
        "### Prompt đóng băng Arm A (`arm-a-v1`)",
        "```text",
        proposal["arms"]["A"]["promptTemplate"],
        "```",
        "",
        "### Prompt đóng băng Arm D (`arm-d-v1`)",
        "```text",
        proposal["arms"]["D"]["promptTemplate"],
        "```",
    ]
    return "\n".join(lines) + "\n"


def prepare_external_dev_pilot_artifacts(
    *,
    coco_root: Path,
    dev_manifest_path: Path,
    dev_predictions_path: Path,
    out_dir: Path,
    sheets_dir: Path | None = None,
    class_quotas: dict[str, int] | None = None,
    sampling_seed: str = "extdev-pilot-20261202-v1",
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Prepare frozen external-dev A/B/D pilot artifacts strictly from train/ and existing audit (no paid calls)."""
    train_dir = coco_root.resolve() / "train"
    if not train_dir.is_dir():
        raise FileNotFoundError(f"Missing train/ directory under COCO root: {train_dir}")

    dev_manifest = json.loads(dev_manifest_path.read_text(encoding="utf-8"))
    if dev_manifest.get("scope") != "TRAIN_SPLIT_ONLY":
        raise ManifestValidationError(f"Expected TRAIN_SPLIT_ONLY scope in dev manifest, got {dev_manifest.get('scope')!r}")

    audit_cases = dev_manifest.get("cases") or []
    pilot_cases, selected_meta_rows, excluded_reps, class_pool_counts = select_external_dev_pilot_cases(
        audit_cases,
        class_quotas=class_quotas,
        sampling_seed=sampling_seed,
    )
    _ = validate_manifest_cases(pilot_cases)

    # Verify disk SHA-256 and dimensions strictly inside train/ (never touch valid/ or test/)
    dims_by_case: dict[str, tuple[int, int]] = {}
    for case in pilot_cases:
        img_path = (train_dir / case["protected_uri"]).resolve()
        if train_dir not in img_path.parents or not img_path.is_file():
            raise FileNotFoundError(f"Pilot image missing or escapes train/: {case['protected_uri']}")
        raw = img_path.read_bytes()
        if sha256_hex(raw) != case["image_sha256"]:
            raise ManifestValidationError(f"SHA-256 mismatch on disk for {case['case_id']}")
        dims_by_case[case["case_id"]] = read_jpeg_png_dimensions(raw)

    # Look up verified IMAGE-001 predictions ONLY AFTER selection is complete
    preds_by_sha: dict[str, dict[str, Any]] = {}
    for line in dev_predictions_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        m_sha = str(rec.get("modelSha256") or "").lower()
        if m_sha != expected_model_sha256.lower():
            raise ManifestValidationError(f"Audit prediction modelSha256 mismatch: {m_sha} != {expected_model_sha256}")
        preds_by_sha[str(rec["image_sha256"]).lower()] = rec

    replay_lines: list[str] = []
    for case in pilot_cases:
        sha = case["image_sha256"].lower()
        pred_row = preds_by_sha.get(sha)
        if pred_row is None:
            raise ManifestValidationError(f"Missing existing IMAGE-001 audit prediction for {case['case_id']} ({sha})")
        top3 = [{"label": str(item["label"]), "score": float(item["score"])} for item in pred_row["top3"][:3]]
        top1_lbl = top3[0]["label"]
        replay_lines.append(
            json.dumps(
                {
                    "case_id": case["protected_uri"],
                    "arm": "B",
                    "split": "dev",
                    "source_group": case["source_group"],
                    "evaluability": case["evaluability"],
                    "ground_truth": case["ground_truth"],
                    "slice_tags": case["slice_tags"],
                    "status": "OK",
                    "abstained": False,
                    "predicted_label": top1_lbl,
                    "top3": top3,
                    "decision_kind": "PREDICT",
                    "reason_code": "NONE",
                    "latency_ms": 21.922,
                    "input_tokens": 0,
                    "output_tokens": 0,
                    "estimated_cost_usd": 0.0,
                    "model_id": "IMAGE-001",
                    "prompt_version": "classifier-closed-22-replay",
                    "error": None,
                    "raw_metadata": {
                        "reusedFromAudit": True,
                        "modelSha256": expected_model_sha256,
                        "scoreType": str(pred_row.get("scoreType") or "uncalibrated_softmax"),
                        "imageSha256": sha,
                    },
                },
                ensure_ascii=False,
            )
        )

    # Order pilot review rows by class & source_group for easy human scanning (blind to IMAGE-001!)
    review_pilot_ordered = sorted(
        selected_meta_rows,
        key=lambda r: (
            0 if r["evaluability"] == "KNOWN_IN_CATALOG" else 1,
            r["provisional_label"],
            r["source_group"],
        ),
    )
    for idx, row in enumerate(review_pilot_ordered, start=1):
        row["sheet_index"] = idx

    bucket_order = {
        "object_mislabeled_as_plank": 0,
        "object_or_snake_cobra_pose": 1,
        "squat_ambiguous_special_frame": 2,
        "plank_diagram_text_overlay": 3,
        "ooc_diagram_illustration_overlay": 4,
    }
    excluded_structured: list[dict[str, Any]] = []
    for row in excluded_reps:
        img_path = (train_dir / row["relative_file"]).resolve()
        if train_dir not in img_path.parents or not img_path.is_file():
            raise FileNotFoundError(f"Excluded group image missing or escapes train/: {row['relative_file']}")
        bucket = _classify_controversy_bucket(row)
        excluded_structured.append(
            {
                "original_case_id": str(row["case_id"]),
                "source_group": str(row["source_group"]),
                "relative_file": str(row["relative_file"]),
                "controversy_bucket": bucket,
                "base_prefix": str(row["base_prefix"]),
                "source_label": str(row["source_label"]),
                "proposed_label": str(row["normalized_label"]),
                "proposed_evaluability": str(row["evaluability"]),
                "review_status": str(row["review_status"]),
                "excluded_from_main_pilot": True,
                "review_note": str(row["review_note"]),
                "image_sha256": str(row["image_sha256"]),
            }
        )
    excluded_structured.sort(key=lambda r: (bucket_order.get(r["controversy_bucket"], 9), r["source_group"]))
    for idx, row in enumerate(excluded_structured, start=1):
        row["sheet_index"] = idx

    out_dir.mkdir(parents=True, exist_ok=True)
    pilot_manifest_path = out_dir / "pilot-manifest.json"
    excluded_manifest_path = out_dir / "excluded-controversial-47-manifest.json"
    replay_path = out_dir / "arm-b-replay-predictions.jsonl"

    _atomic_write_json(
        pilot_manifest_path,
        {
            "schemaVersion": "exercise-image-benchmark-manifest-v1",
            "fixtureKind": "EXTERNAL_DEV_PILOT_PROVISIONAL",
            "scope": "TRAIN_SPLIT_ONLY (valid and test UNOPENED)",
            "provisionalLabelStatus": "PROVISIONAL_SINGLE_REVIEWER",
            "independentDualReviewCompleted": False,
            "excludedControversialGroupCount": len(excluded_structured),
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "sourceDevManifestSha256": sha256_hex(dev_manifest_path.read_bytes()),
            "samplingSeed": sampling_seed,
            "blindToModelOutcomes": True,
            "classQuotasAndPools": class_pool_counts,
            "cases": pilot_cases,
        },
    )
    _atomic_write_json(
        excluded_manifest_path,
        {
            "schemaVersion": "exercise-image-excluded-controversial-v1",
            "fixtureKind": "EXCLUDED_CONTROVERSIAL_GROUPS_NOT_IN_MAIN_EVAL",
            "scope": "TRAIN_SPLIT_ONLY (valid and test UNOPENED)",
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "excludedFromMainPilot": True,
            "reason": "NEEDS_USER_CONFIRMATION (object mislabels, collages, multi-person, diagrams/text overlays)",
            "groups": excluded_structured,
        },
    )
    _atomic_write_text(replay_path, "\n".join(replay_lines) + "\n")

    # Write blind human-review CSVs (no IMAGE-001 predictions!)
    pilot_csv_fields = [
        "sheet_index",
        "case_id",
        "source_group",
        "base_prefix",
        "source_label",
        "provisional_label",
        "evaluability",
        "review_status",
        "review_note",
        "image_sha256",
        "user_confirmed_label",
        "user_confirmed_evaluability",
        "include_in_pilot",
        "reviewer2_note",
    ]
    with (out_dir / "label-confirmation-pilot-70.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=pilot_csv_fields, extrasaction="ignore")
        w.writeheader()
        for r in review_pilot_ordered:
            w.writerow({**r, "user_confirmed_label": "", "user_confirmed_evaluability": "", "include_in_pilot": "", "reviewer2_note": ""})

    excl_csv_fields = [
        "sheet_index",
        "original_case_id",
        "source_group",
        "controversy_bucket",
        "base_prefix",
        "source_label",
        "proposed_label",
        "proposed_evaluability",
        "review_status",
        "excluded_from_main_pilot",
        "review_note",
        "image_sha256",
        "user_confirmed_label",
        "user_confirmed_evaluability",
        "include_after_confirm",
        "reviewer2_note",
    ]
    with (out_dir / "excluded-controversial-47.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=excl_csv_fields, extrasaction="ignore")
        w.writeheader()
        for r in excluded_structured:
            w.writerow({**r, "user_confirmed_label": "", "user_confirmed_evaluability": "", "include_after_confirm": "", "reviewer2_note": ""})

    has_sheets = sheets_dir is not None
    if sheets_dir is not None:
        _render_extdev_contact_sheet(
            items=review_pilot_ordered,
            train_dir=train_dir,
            title=f"External-Dev Pilot ({len(review_pilot_ordered)} clean provisional groups; NO IMAGE-001 preds; train/ only)",
            out_path=sheets_dir / "contact-sheet-extdev-pilot-70.png",
            line1_fn=lambda _i, it: f"[#{it['sheet_index']:02d}] {it['case_id']} {it['source_group'].replace('fitcoco_src_', 'sg')}",
            line2_fn=lambda _i, it: f"{it['source_label']} -> {it['provisional_label'].split(':', 1)[-1]}",
        )
        _render_extdev_contact_sheet(
            items=excluded_structured,
            train_dir=train_dir,
            title=f"EXCLUDED Controversial Groups ({len(excluded_structured)} NEEDS_USER_CONFIRMATION; NOT in main pilot)",
            out_path=sheets_dir / "contact-sheet-extdev-excluded-47.png",
            line1_fn=lambda _i, it: f"[#{it['sheet_index']:02d}] {it['original_case_id']} {it['source_group'].replace('fitcoco_src_', 'sg')}",
            line2_fn=lambda _i, it: f"{it['source_label']} -> {it['proposed_label'].split(':', 1)[-1]}",
        )

    confirm_md = _render_extdev_confirmation_markdown(
        class_pool_counts=class_pool_counts,
        review_pilot_rows=review_pilot_ordered,
        excluded_rows=excluded_structured,
        sampling_seed=sampling_seed,
        has_sheets=has_sheets,
    )
    _atomic_write_text(out_dir / "label-confirmation-table.md", confirm_md)

    frozen_hashes = {
        "pilotManifestSha256": sha256_hex(pilot_manifest_path.read_bytes()),
        "excludedControversialManifestSha256": sha256_hex(excluded_manifest_path.read_bytes()),
        "armBReplayPredictionsSha256": sha256_hex(replay_path.read_bytes()),
        "sourceDevManifestSha256": sha256_hex(dev_manifest_path.read_bytes()),
        "sourceDevAuditPredictionsSha256": sha256_hex(dev_predictions_path.read_bytes()),
        "promptASha256": sha256_hex(build_arm_a_prompt().encode("utf-8")),
        "promptDTemplateSha256": sha256_hex(build_arm_d_template().encode("utf-8")),
        "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
        "responseSchemaSha256": sha256_hex(
            json.dumps(PILOT_LIVE_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ),
        "bundleModelSha256": expected_model_sha256,
    }
    proposal = build_external_dev_pilot_proposal(
        pilot_cases=pilot_cases,
        class_pool_counts=class_pool_counts,
        excluded_count=len(excluded_structured),
        dims_by_case=dims_by_case,
        frozen_hashes=frozen_hashes,
        sampling_seed=sampling_seed,
        expected_model_sha256=expected_model_sha256,
    )
    frozen_config = {
        "schemaVersion": "exercise-image-pilot-freeze-v1",
        "freezeStatus": "FROZEN_BEFORE_LIVE_RUN_NO_PAID_CALLS_MADE",
        "frozenAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "fixtureKind": "EXTERNAL_DEV_PILOT_PROVISIONAL",
        "budgetInheritance": proposal["budgetInheritancePolicy"],
        "frozenHashes": frozen_hashes,
        "arms": proposal["arms"],
        "requestBudget": proposal["requestBudget"],
        "tokenAndCostEstimate": proposal["tokenAndCostEstimate"],
    }
    _atomic_write_json(out_dir / "frozen-config.json", frozen_config)
    _atomic_write_json(out_dir / "pilot-proposal.json", proposal)
    _atomic_write_text(out_dir / "pilot-proposal.md", _render_extdev_proposal_markdown(proposal))

    return {
        "out_dir": str(out_dir),
        "pilot_manifest": str(pilot_manifest_path),
        "replay_predictions": str(replay_path),
        "pilot_case_count": len(pilot_cases),
        "excluded_controversial_count": len(excluded_structured),
        "frozen_hashes": frozen_hashes,
        "proposal": proposal,
    }


def _split_pilot_cases_into_review_pages(
    rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Group the 70 pilot items into 8 class-coherent pages (max 10 images/page) for easy large-image review."""
    by_label: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_label.setdefault(str(row["provisional_label"]), []).append(row)

    page_specs: list[tuple[str, str, list[dict[str, Any]]]] = []
    ordered_labels = [
        ("plank", "Known: Plank"),
        ("squat", "Known: Squat"),
        ("OUT_OF_CATALOG:child_pose", "Out-of-Catalog: Child's Pose (Baby)"),
        ("OUT_OF_CATALOG:cobra_pose", "Out-of-Catalog: Cobra Pose (Snake)"),
        ("OUT_OF_CATALOG:side_plank", "Out-of-Catalog: Side Plank"),
        ("OUT_OF_CATALOG:superman", "Out-of-Catalog: Superman"),
    ]
    for lbl, title in ordered_labels:
        items = by_label.pop(lbl, [])
        if not items:
            continue
        if len(items) > 10:
            mid = math.ceil(len(items) / 2)
            page_specs.append((f"{lbl.split(':', 1)[-1].replace('_', '-')}-1", f"{title} (1/2)", items[:mid]))
            page_specs.append((f"{lbl.split(':', 1)[-1].replace('_', '-')}-2", f"{title} (2/2)", items[mid:]))
        else:
            prefix = "ooc-" if lbl.startswith("OUT_OF_CATALOG:") else ""
            slug = prefix + lbl.split(":", 1)[-1].replace("_", "-")
            page_specs.append((slug, title, items))

    for extra_lbl in sorted(by_label):
        items = by_label[extra_lbl]
        for start in range(0, len(items), 10):
            part = start // 10 + 1
            page_specs.append((f"{extra_lbl.replace(':', '-')}-{part}", f"{extra_lbl} ({part})", items[start : start + 10]))

    pages: list[dict[str, Any]] = []
    for p_idx, (slug, title, items) in enumerate(page_specs, start=1):
        pages.append(
            {
                "page_number": p_idx,
                "slug": slug,
                "file_name": f"page-{p_idx:02d}-{slug}.png",
                "title": title,
                "items": items,
            }
        )
    return pages


def _render_paged_review_sheet(
    *,
    page_info: dict[str, Any],
    total_pages: int,
    train_dir: Path,
    manifest_sha256: str,
    out_path: Path,
) -> None:
    from PIL import Image, ImageDraw

    items = page_info["items"]
    cols = 4 if len(items) > 6 else 3
    thumb_sz = 360
    cell_w = 392
    cell_h = 448
    header_h = 56
    rows_cnt = max(1, math.ceil(len(items) / cols))
    canvas_w = cols * cell_w + 16
    canvas_h = header_h + rows_cnt * cell_h + 16

    canvas = Image.new("RGB", (canvas_w, canvas_h), (248, 249, 251))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([(0, 0), (canvas_w, header_h - 4)], fill=(25, 38, 66))
    draw.text(
        (16, 10),
        f"Trang {page_info['page_number']}/{total_pages}: {page_info['title']} ({len(items)} anh) | Manifest {manifest_sha256[:12]}",
        fill=(255, 255, 255),
    )
    draw.text(
        (16, 31),
        "PROVISIONAL (CHUA XAC NHAN) | AN TOAN BO DU DOAN & DIEM SO IMAGE-001 | Lua chon: [ ] Dong y  [ ] Sua nhan  [ ] Khong xac dinh",
        fill=(254, 240, 138),
    )

    for idx, item in enumerate(items):
        r_idx, c_idx = idx // cols, idx % cols
        x0 = 16 + c_idx * cell_w
        y0 = header_h + r_idx * cell_h + 8
        card_w = cell_w - 16
        card_h = cell_h - 14
        draw.rectangle([(x0, y0), (x0 + card_w, y0 + card_h)], fill=(255, 255, 255), outline=(203, 213, 225), width=2)

        img_x = x0 + (card_w - thumb_sz) // 2
        img_y = y0 + 8
        with Image.open(train_dir / item["protected_uri"]) as im:
            thumb = im.convert("RGB").resize((thumb_sz, thumb_sz))
        canvas.paste(thumb, (img_x, img_y))

        lbl = str(item["provisional_label"])
        ev = str(item["evaluability"])
        sg_short = str(item["source_group"]).replace("fitcoco_src_", "sg")
        lbl_color = (22, 101, 52) if ev == "KNOWN_IN_CATALOG" else (154, 52, 18)
        draw.text((img_x, img_y + thumb_sz + 8), f"[#{item['sheet_index']:02d}] {item['case_id']} | {sg_short}", fill=(15, 23, 42))
        draw.text((img_x, img_y + thumb_sz + 26), f"De xuat: {lbl} ({ev})"[:47], fill=lbl_color)
        draw.text((img_x, img_y + thumb_sz + 44), f"COCO: {item['source_label']} | [ ] OK  [ ] Sua  [ ] Khong XD", fill=(71, 85, 105))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)


def _build_external_dev_review_html(
    *,
    manifest_sha256: str,
    pages: list[dict[str, Any]],
    items_for_ui: list[dict[str, Any]],
    ui_title: str = "Review Nhan 70 Anh External-Dev Pilot",
    manifest_label: str = "external-dev-pilot-20261202",
    csv_export_filename: str = "label-confirmation-pilot-70-reviewed.csv",
    storage_prefix: str = "extdev_review_",
    scope_notice_html: str = "",
    extra_ooc_labels: list[str] | None = None,
) -> str:
    n_cases = len(items_for_ui)
    base_ooc = [
        "OUT_OF_CATALOG:child_pose",
        "OUT_OF_CATALOG:cobra_pose",
        "OUT_OF_CATALOG:side_plank",
        "OUT_OF_CATALOG:superman",
        "OUT_OF_CATALOG:other",
    ]
    merged_ooc = list(dict.fromkeys([*base_ooc, *(extra_ooc_labels or [])]))
    payload = {
        "manifestSha256": manifest_sha256,
        "manifestLabel": manifest_label,
        "fixtureKind": "EXTERNAL_DEV_PILOT_PROVISIONAL",
        "csvExportFilename": csv_export_filename,
        "storagePrefix": storage_prefix,
        "canonicalLabels22": list(CANONICAL_LABELS_22),
        "oocLabels": merged_ooc,
        "pages": [
            {"pageNumber": p["page_number"], "title": p["title"], "caseIds": [it["case_id"] for it in p["items"]]}
            for p in pages
        ],
        "cases": items_for_ui,
    }
    embedded_json = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
    safe_title = html.escape(ui_title)
    safe_manifest_label = html.escape(manifest_label)
    extra_notice_block = (
        f'<div class="banner" style="background:#eff6ff;color:#1e3a8a;border-bottom-color:#93c5fd;">{scope_notice_html}</div>'
        if scope_notice_html
        else ""
    )
    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{safe_title}</title>
<style>
  :root {{ --bg:#f4f6f9; --card:#fff; --ink:#0f172a; --muted:#475569; --border:#cbd5e1; --blue:#1d4ed8; --green:#15803d; --amber:#b45309; --red:#b91c1c; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--ink); }}
  header {{ position:sticky; top:0; z-index:20; background:#0f172a; color:#fff; padding:12px 20px; box-shadow:0 2px 8px rgba(0,0,0,.15); }}
  .banner {{ background:#fef3c7; color:#78350f; border-bottom:1px solid #f59e0b; padding:8px 20px; font-size:13px; }}
  .toolbar {{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; padding:10px 20px; background:#fff; border-bottom:1px solid var(--border); }}
  .tabs {{ display:flex; flex-wrap:wrap; gap:6px; }}
  .tab {{ border:1px solid var(--border); background:#fff; padding:6px 10px; border-radius:6px; cursor:pointer; font-size:13px; }}
  .tab.active {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn {{ border:1px solid var(--border); background:#fff; padding:7px 12px; border-radius:6px; cursor:pointer; font-size:13px; font-weight:600; }}
  .btn.primary {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn.danger {{ color:var(--red); border-color:#fecaca; }}
  .grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(360px, 1fr)); gap:16px; padding:18px 20px; }}
  .card {{ background:var(--card); border:2px solid var(--border); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }}
  .card.state-AGREE {{ border-color:#22c55e; }}
  .card.state-EDIT_LABEL {{ border-color:#f59e0b; }}
  .card.state-UNCERTAIN {{ border-color:#ef4444; }}
  .img-wrap {{ background:#111827; display:flex; align-items:center; justify-content:center; height:360px; cursor:zoom-in; }}
  .img-wrap img {{ width:100%; height:100%; object-fit:contain; }}
  .meta {{ padding:12px; display:flex; flex-direction:column; gap:8px; font-size:13px; }}
  .row-top {{ display:flex; justify-content:space-between; align-items:center; font-weight:700; }}
  .pill {{ font-size:11px; padding:2px 7px; border-radius:999px; font-weight:700; }}
  .pill.known {{ background:#dcfce7; color:#166534; }}
  .pill.ooc {{ background:#ffedd5; color:#9a3412; }}
  .choices {{ display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; }}
  .choice-btn {{ border:1px solid var(--border); background:#f8fafc; padding:7px 4px; border-radius:6px; cursor:pointer; font-size:12px; font-weight:600; text-align:center; }}
  .choice-btn.sel-AGREE {{ background:#16a34a; color:#fff; border-color:#16a34a; }}
  .choice-btn.sel-EDIT_LABEL {{ background:#d97706; color:#fff; border-color:#d97706; }}
  .choice-btn.sel-UNCERTAIN {{ background:#dc2626; color:#fff; border-color:#dc2626; }}
  .edit-box {{ display:none; flex-direction:column; gap:6px; background:#fffbeb; border:1px solid #fde68a; padding:8px; border-radius:6px; }}
  .edit-box.open {{ display:flex; }}
  select, input[type="text"] {{ width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:5px; font-size:12px; }}
  .modal {{ position:fixed; inset:0; background:rgba(0,0,0,.85); display:none; align-items:center; justify-content:center; z-index:50; padding:24px; }}
  .modal.open {{ display:flex; }}
  .modal img {{ max-width:92vw; max-height:88vh; background:#fff; border-radius:8px; }}
</style>
</head>
<body>
<header>
  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
    <div>
      <strong>{safe_title}</strong>
      <span style="opacity:.8;font-size:12px;margin-left:8px;">Manifest ({safe_manifest_label}) SHA: {manifest_sha256[:12]} | Trang thai: PROVISIONAL (chua xac nhan)</span>
    </div>
    <div id="progressText" style="font-size:13px;font-weight:700;">Da chon: 0 / {n_cases}</div>
  </div>
</header>
<div class="banner">
  <strong>Che do review doc lap (Blind):</strong> An toan bo du doan, diem so va ket qua dung/sai cua <code>IMAGE-001</code>.
  Tat ca {n_cases} ca dang o trang thai PROVISIONAL (chua chon san, chua co xac nhan cua nguoi dung). Sau khi review xong, nhan <strong>Xuat CSV da review</strong> de luu ket qua; giu nguyen manifest goc, version va dong bang lai truoc live run.
</div>
{extra_notice_block}
<div class="toolbar">
  <div class="tabs" id="pageTabs"></div>
  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
    <select id="statusFilter" style="width:auto;">
      <option value="ALL">Hien tat ca trang thai</option>
      <option value="UNREVIEWED">Chi chua review</option>
      <option value="AGREE">Chi Dong y</option>
      <option value="EDIT_LABEL">Chi Sua nhan</option>
      <option value="UNCERTAIN">Chi Khong xac dinh</option>
    </select>
    <button class="btn primary" id="exportCsvBtn">Xuat CSV da review</button>
    <button class="btn" id="exportJsonBtn">Xuat JSON</button>
    <button class="btn danger" id="resetBtn">Dat lai</button>
  </div>
</div>
<main class="grid" id="cardGrid"></main>
<div class="modal" id="zoomModal"><img id="zoomImg" alt="zoom"></div>
<script>
const DATA = {embedded_json};
const STORE_KEY = (DATA.storagePrefix || "extdev_review_") + DATA.manifestSha256;
let state = {{}};
try {{ state = JSON.parse(localStorage.getItem(STORE_KEY) || "{{}}"); }} catch {{ state = {{}}; }}
let activePage = 1;
let activeFilter = "ALL";

function saveState() {{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }}
function getRec(cid) {{ return state[cid] || {{ decision: "", label: "", evaluability: "", note: "" }}; }}
function esc(s) {{ return String(s || "").replace(/[&<>"]/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}}[c])); }}

function updateProgress() {{
  let done = 0, edited = 0, uncertain = 0;
  for (const c of DATA.cases) {{
    const r = getRec(c.case_id);
    if (r.decision) done++;
    if (r.decision === "EDIT_LABEL") edited++;
    if (r.decision === "UNCERTAIN") uncertain++;
  }}
  document.getElementById("progressText").textContent =
    `Da chon: ${{done}} / ${{DATA.cases.length}} (Sua: ${{edited}}, Khong XD: ${{uncertain}})`;
}}

function renderTabs() {{
  const el = document.getElementById("pageTabs");
  el.innerHTML = "";
  for (const p of DATA.pages) {{
    const b = document.createElement("button");
    b.className = "tab" + (activePage === p.pageNumber ? " active" : "");
    b.textContent = `Trang ${{p.pageNumber}}: ${{p.title}}`;
    b.onclick = () => {{ activePage = p.pageNumber; renderTabs(); renderGrid(); }};
    el.appendChild(b);
  }}
  const allBtn = document.createElement("button");
  allBtn.className = "tab" + (activePage === 0 ? " active" : "");
  allBtn.textContent = "Tat ca " + DATA.cases.length;
  allBtn.onclick = () => {{ activePage = 0; renderTabs(); renderGrid(); }};
  el.appendChild(allBtn);
}}

function setDecision(cid, decision) {{
  const item = DATA.cases.find(x => x.case_id === cid);
  const cur = getRec(cid);
  cur.decision = decision;
  if (decision === "AGREE") {{
    cur.label = item.provisional_label;
    cur.evaluability = item.evaluability;
  }} else if (decision === "EDIT_LABEL") {{
    cur.label = cur.label || item.provisional_label;
    cur.evaluability = cur.evaluability || item.evaluability;
  }} else if (decision === "UNCERTAIN") {{
    cur.label = "AMBIGUOUS:reviewer_uncertain";
    cur.evaluability = "AMBIGUOUS";
  }}
  state[cid] = cur;
  saveState();
  updateProgress();
  renderGrid();
}}

function renderGrid() {{
  const grid = document.getElementById("cardGrid");
  grid.innerHTML = "";
  const pageObj = DATA.pages.find(p => p.pageNumber === activePage);
  const pageIds = pageObj ? new Set(pageObj.caseIds) : null;
  const visible = DATA.cases.filter(c => {{
    if (pageIds && !pageIds.has(c.case_id)) return false;
    const dec = getRec(c.case_id).decision || "UNREVIEWED";
    if (activeFilter !== "ALL" && dec !== activeFilter) return false;
    return true;
  }});
  const labelOptions = [...DATA.canonicalLabels22, ...DATA.oocLabels];

  for (const c of visible) {{
    const rec = getRec(c.case_id);
    const card = document.createElement("div");
    card.className = "card" + (rec.decision ? " state-" + rec.decision : "");
    const pillCls = c.evaluability === "KNOWN_IN_CATALOG" ? "known" : "ooc";
    const optsHtml = labelOptions.map(l => `<option value="${{esc(l)}}" ${{ (rec.label || c.provisional_label) === l ? "selected" : "" }}>${{esc(l)}}</option>`).join("");
    const evOpts = ["KNOWN_IN_CATALOG", "OUT_OF_CATALOG", "AMBIGUOUS", "UNREADABLE"]
      .map(e => `<option value="${{e}}" ${{ (rec.evaluability || c.evaluability) === e ? "selected" : "" }}>${{e}}</option>`).join("");

    card.innerHTML = `
      <div class="img-wrap" data-img="${{esc(c.ui_image_rel)}}">
        <img src="${{esc(c.ui_image_rel)}}" alt="${{esc(c.case_id)}}" loading="lazy">
      </div>
      <div class="meta">
        <div class="row-top">
          <span>[#${{String(c.sheet_index).padStart(2, "0")}}] ${{esc(c.case_id)}} &bull; ${{esc(c.source_group.replace("fitcoco_src_", "sg"))}}</span>
          <span class="pill ${{pillCls}}">${{esc(c.evaluability)}}</span>
        </div>
        <div><strong>Nhan de xuat:</strong> <code>${{esc(c.provisional_label)}}</code> <span style="color:var(--muted)">(Source: ${{esc(c.source_label)}})</span></div>
        ${{c.review_flag ? `<div style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;padding:4px 7px;border-radius:5px;font-size:11.5px;"><strong>Can review:</strong> ${{esc(c.review_flag)}}</div>` : ""}}
        <div class="choices">
          <button class="choice-btn ${{rec.decision === "AGREE" ? "sel-AGREE" : ""}}" data-cid="${{esc(c.case_id)}}" data-dec="AGREE">Dong y</button>
          <button class="choice-btn ${{rec.decision === "EDIT_LABEL" ? "sel-EDIT_LABEL" : ""}}" data-cid="${{esc(c.case_id)}}" data-dec="EDIT_LABEL">Sua nhan</button>
          <button class="choice-btn ${{rec.decision === "UNCERTAIN" ? "sel-UNCERTAIN" : ""}}" data-cid="${{esc(c.case_id)}}" data-dec="UNCERTAIN">Khong xac dinh</button>
        </div>
        <div class="edit-box ${{rec.decision === "EDIT_LABEL" ? "open" : ""}}">
          <label style="font-size:11px;font-weight:700;">Chon nhan moi:</label>
          <select class="edit-lbl" data-cid="${{esc(c.case_id)}}">${{optsHtml}}</select>
          <select class="edit-ev" data-cid="${{esc(c.case_id)}}">${{evOpts}}</select>
        </div>
        <input type="text" class="note-in" data-cid="${{esc(c.case_id)}}" placeholder="Ghi chu reviewer (tuy chon)" value="${{esc(rec.note)}}">
      </div>
    `;
    grid.appendChild(card);
  }}

  grid.querySelectorAll(".img-wrap").forEach(el => {{
    el.onclick = () => {{
      document.getElementById("zoomImg").src = el.dataset.img;
      document.getElementById("zoomModal").classList.add("open");
    }};
  }});
  grid.querySelectorAll(".choice-btn").forEach(btn => {{
    btn.onclick = () => setDecision(btn.dataset.cid, btn.dataset.dec);
  }});
  grid.querySelectorAll(".edit-lbl").forEach(sel => {{
    sel.onchange = () => {{
      const r = getRec(sel.dataset.cid);
      r.label = sel.value;
      if (sel.value.startsWith("OUT_OF_CATALOG:")) r.evaluability = "OUT_OF_CATALOG";
      else if (DATA.canonicalLabels22.includes(sel.value)) r.evaluability = "KNOWN_IN_CATALOG";
      state[sel.dataset.cid] = r; saveState(); renderGrid();
    }};
  }});
  grid.querySelectorAll(".edit-ev").forEach(sel => {{
    sel.onchange = () => {{
      const r = getRec(sel.dataset.cid);
      r.evaluability = sel.value;
      state[sel.dataset.cid] = r; saveState();
    }};
  }});
  grid.querySelectorAll(".note-in").forEach(inp => {{
    inp.oninput = () => {{
      const r = getRec(inp.dataset.cid);
      r.note = inp.value;
      state[inp.dataset.cid] = r; saveState();
    }};
  }});
}}

function csvCell(v) {{ return '"' + String(v ?? "").replace(/"/g, '""') + '"'; }}
function downloadBlob(name, mime, text) {{
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], {{ type: mime }}));
  a.download = name;
  a.click();
}}

document.getElementById("exportCsvBtn").onclick = () => {{
  const cols = ["sheet_index","case_id","source_group","source_label","provisional_label","evaluability","user_decision","user_confirmed_label","user_confirmed_evaluability","include_in_pilot","reviewer2_note"];
  const lines = [cols.join(",")];
  for (const c of DATA.cases) {{
    const r = getRec(c.case_id);
    const inc = r.decision === "AGREE" || r.decision === "EDIT_LABEL" ? "YES" : (r.decision === "UNCERTAIN" ? "NO" : "");
    const lbl = r.decision === "AGREE" ? c.provisional_label : (r.decision ? r.label : "");
    const ev = r.decision === "AGREE" ? c.evaluability : (r.decision ? r.evaluability : "");
    lines.push([c.sheet_index, c.case_id, c.source_group, c.source_label, c.provisional_label, c.evaluability, r.decision || "", lbl, ev, inc, r.note || ""].map(csvCell).join(","));
  }}
  downloadBlob(DATA.csvExportFilename || "label-confirmation-pilot-70-reviewed.csv", "text/csv;charset=utf-8", lines.join("\\n") + "\\n");
}};
document.getElementById("exportJsonBtn").onclick = () => {{
  downloadBlob("review-decisions.json", "application/json;charset=utf-8", JSON.stringify({{ manifestSha256: DATA.manifestSha256, decisions: state }}, null, 2) + "\\n");
}};
document.getElementById("resetBtn").onclick = () => {{
  if (confirm("Dat lai toan bo lua chon ve chua review?")) {{ state = {{}}; saveState(); updateProgress(); renderGrid(); }}
}};
document.getElementById("statusFilter").onchange = e => {{ activeFilter = e.target.value; renderGrid(); }};
document.getElementById("zoomModal").onclick = () => document.getElementById("zoomModal").classList.remove("open");

renderTabs();
updateProgress();
renderGrid();
</script>
</body>
</html>
"""


def generate_external_dev_review_package(
    *,
    pilot_manifest_path: Path,
    review_csv_path: Path,
    images_root: Path,
    out_dir: Path,
    repo_guide_path: Path | None = None,
    is_p2_cohort1: bool = False,
) -> dict[str, Any]:
    """Generate easy-to-open paged PNG contact sheets and blind interactive HTML review UI outside git repo."""
    manifest = json.loads(pilot_manifest_path.read_text(encoding="utf-8"))
    manifest_sha = sha256_hex(pilot_manifest_path.read_bytes())
    case_by_id = {str(c["case_id"]): c for c in manifest.get("cases", [])}
    train_dir = images_root.resolve()
    if train_dir.name.lower() != "train":
        raise ManifestValidationError(f"images_root must point strictly to train/ directory, got {train_dir}")

    with review_csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        csv_rows = list(csv.DictReader(fh))
    if len(csv_rows) != len(case_by_id):
        raise ManifestValidationError(f"Review CSV count ({len(csv_rows)}) != manifest cases ({len(case_by_id)}).")

    items: list[dict[str, Any]] = []
    images_out = out_dir / "images"
    images_out.mkdir(parents=True, exist_ok=True)
    for row in csv_rows:
        cid = str(row["case_id"])
        mc = case_by_id.get(cid)
        if mc is None:
            raise ManifestValidationError(f"Case {cid} in review CSV missing from pilot-manifest.json")
        if str(row["image_sha256"]).lower() != str(mc["image_sha256"]).lower():
            raise ManifestValidationError(f"SHA mismatch for {cid} between CSV and pilot-manifest.json")
        src_img = (train_dir / str(mc["protected_uri"])).resolve()
        if train_dir not in src_img.parents or not src_img.is_file():
            raise FileNotFoundError(f"Image missing or escapes train/: {mc['protected_uri']}")
        raw = src_img.read_bytes()
        if sha256_hex(raw) != str(mc["image_sha256"]).lower():
            raise ManifestValidationError(f"Disk SHA-256 mismatch for {cid}")

        ext = src_img.suffix.lower() or ".jpg"
        ui_rel = f"images/{cid}{ext}"
        (out_dir / ui_rel).write_bytes(raw)
        items.append(
            {
                "sheet_index": int(row["sheet_index"]),
                "case_id": cid,
                "source_group": str(mc["source_group"]),
                "source_label": str(row["source_label"]),
                "provisional_label": str(mc["ground_truth"]),
                "evaluability": str(mc["evaluability"]),
                "protected_uri": str(mc["protected_uri"]),
                "ui_image_rel": ui_rel,
            }
        )

    items.sort(key=lambda r: r["sheet_index"])
    pages = _split_pilot_cases_into_review_pages(items)
    pages_dir = out_dir / "pages"
    page_paths: list[str] = []
    for p in pages:
        p_path = pages_dir / p["file_name"]
        _render_paged_review_sheet(
            page_info=p,
            total_pages=len(pages),
            train_dir=train_dir,
            manifest_sha256=manifest_sha,
            out_path=p_path,
        )
        page_paths.append(str(p_path))

    if is_p2_cohort1:
        ui_title = f"Review Nhan {len(items)} Case P2 Cohort 1 (Dev Bo Sung)"
        manifest_label = pilot_manifest_path.name
        csv_export_filename = "review-checklist-75-reviewed.csv"
        storage_prefix = "p2_cohort1_review_"
        scope_notice_html = (
            "<strong>Tap dev bo sung — KHONG phai holdout chua xem:</strong> "
            f"{len(items)} ca nay lay tu <code>fitness.v1i.coco/train/</code> "
            "(tach <code>source_group</code> &amp; SHA khoi 183 ca da gui LLM; "
            "<code>IMAGE-001</code> CPU da tung suy luan tong hop tren <code>train/</code>; "
            "<code>valid/</code> va <code>test/</code> van dong).<br>"
            "<strong>Tach bach xac nhan:</strong> Xac nhan nhan tren 75 anh nay chi la "
            "<u>nhan anh Cohort 1 duoc nguoi dung xac nhan</u> — "
            "<strong>KHONG</strong> co nghia toan bo taxonomy <code>IMAGE-001-tax-v2-proposed</code> (22 lop) da duoc phe duyet."
        )
    else:
        ui_title = f"Review Nhan {len(items)} Anh External-Dev Pilot"
        manifest_label = "external-dev-pilot-20261202"
        csv_export_filename = "label-confirmation-pilot-70-reviewed.csv"
        storage_prefix = "extdev_review_"
        scope_notice_html = ""

    html_path = out_dir / "review-ui.html"
    _atomic_write_text(
        html_path,
        _build_external_dev_review_html(
            manifest_sha256=manifest_sha,
            pages=pages,
            items_for_ui=items,
            ui_title=ui_title,
            manifest_label=manifest_label,
            csv_export_filename=csv_export_filename,
            storage_prefix=storage_prefix,
            scope_notice_html=scope_notice_html,
        ),
    )

    readme_lines = [
        f"# Huong dan {ui_title}",
        "",
        f"- **Manifest:** `{manifest_label}` (`manifestSha256={manifest_sha}`)",
        "- **Trang thai hien tai:** `PROVISIONAL_SINGLE_REVIEWER` (chua chon san, chua ghi user confirmed; an toan bo du doan va diem so `IMAGE-001`).",
        f"- **Giao dien tuong tac (mo bang trinh duyet):** `{html_path}`",
        "- **Cac trang contact sheet anh lon (`360x360` px):**",
    ]
    if is_p2_cohort1:
        readme_lines.extend([
            "- **Pham vi tap anh:** Tap dev bo sung (`fitness.v1i.coco/train/`, tach `source_group`/`sha256` khoi 183 ca da gui LLM); KHONG phai holdout chua xem (`valid/`/`test/` van dong; `IMAGE-001` CPU da chay tren `train/`).",
            "- **Tach bach xac nhan:** Xac nhan nhan 75 anh nay KHONG dong nghia phe duyet toan bo taxonomy `IMAGE-001-tax-v2-proposed`.",
        ])
    for p, p_str in zip(pages, page_paths):
        readme_lines.append(f"  - Trang {p['page_number']}/{len(pages)} ({p['title']}, {len(p['items'])} anh): `{p_str}`")
    _atomic_write_text(out_dir / "README-REVIEW.md", "\n".join(readme_lines) + "\n")

    if repo_guide_path is not None:
        if is_p2_cohort1:
            guide_lines = [
                f"# Hướng dẫn Review Nhãn {len(items)} Case P2 Cohort 1 (`{manifest_label}`)",
                "",
                f"> **Manifest gốc (giữ nguyên):** [{manifest_label}]({manifest_label}) (`SHA-256: {manifest_sha}`)  ",
                "> **Trạng thái hiện tại:** `PROVISIONAL_SINGLE_REVIEWER` (**CHƯA** chọn sẵn; **CHƯA** ghi `user confirmed`).  ",
                "> **Bản chất tập dữ liệu:** Đây là **tập dev bổ sung** (lấy từ `fitness.v1i.coco/train/`, disjoint `source_group` + `image_sha256` khỏi 183 ca đã gửi LLM), **KHÔNG phải holdout chưa xem** (`IMAGE-001` CPU từng chạy trên `train/`; `valid/` và `test/` vẫn đóng).  ",
                "> **Tách bạch xác nhận:** Xác nhận nhãn cho 75 ảnh này **chỉ xác nhận nhãn ảnh Cohort 1** — **KHÔNG** đồng nghĩa toàn bộ taxonomy `IMAGE-001-tax-v2-proposed` (22 lớp) đã được phê duyệt sản phẩm.  ",
                "> **Chống thiên lệch:** Đã **ẩn toàn bộ** dự đoán, điểm số và kết quả đúng/sai của `IMAGE-001` trên HTML lẫn PNG.",
                "",
                "## 1. Đường dẫn mở nhanh (ngoài `~/.gemini` và ngoài repo Git)",
                "",
                f"- **Giao diện review tương tác (mở bằng Edge/Chrome):** `{html_path}`",
                f"- **Thư mục các trang Contact Sheet ảnh lớn (`360×360` px):** `{pages_dir}`",
                f"- **Bảng CSV gốc trong repo (giữ nguyên):** [{review_csv_path.name}]({review_csv_path.name})",
                "",
                f"## 2. Danh sách {len(pages)} trang Contact Sheet (chia theo lớp, tối đa 10 ảnh/trang)",
                "",
                "| Trang | Nhóm lớp | Số ảnh | Phạm vi `#` | Đường dẫn tuyệt đối |",
                "|---:|---|---:|---|---|",
            ]
            for p, p_str in zip(pages, page_paths):
                first_idx = p["items"][0]["sheet_index"]
                last_idx = p["items"][-1]["sheet_index"]
                guide_lines.append(
                    f"| {p['page_number']} | {p['title']} | {len(p['items'])} | `#{first_idx:02d}`–`#{last_idx:02d}` | `{p_str}` |"
                )
            guide_lines.extend([
                "",
                "## 3. Quy trình sau khi bạn review xong",
                "",
                f"1. Mở giao diện HTML, kiểm tra đủ {len(items)} ảnh (click ảnh để phóng to), chọn **Đồng ý / Sửa nhãn / Không xác định** và bấm **Xuất CSV đã review** (`{csv_export_filename}`).",
                f"2. **Giữ nguyên manifest gốc** [{manifest_label}]({manifest_label}). Sau khi nhận CSV của bạn, chạy lệnh `apply-p2-cohort1-review` để **version lại manifest (`v2-reviewed`) và đóng băng lại SHA-256** trước mọi quyết định chạy live:",
                "",
                "```powershell",
                "D:\\Projects\\image-001-inference-env\\Scripts\\python.exe tools\\exercise_image_benchmark.py apply-p2-cohort1-review `",
                f"  --pilot-manifest reports\\evaluation\\exercise-image\\p2-dev-experiment-20261202\\{manifest_label} `",
                f"  --reviewed-csv <duong-dan-toi-{csv_export_filename}> `",
                "  --dev-predictions reports\\evaluation\\exercise-image\\fitness-coco-dev-20261201\\provisional-cpu-predictions-264-reps.jsonl `",
                "  --images-root \"C:\\Users\\Admin\\Downloads\\fitness.v1i.coco\\train\" `",
                "  --out-dir reports\\evaluation\\exercise-image\\p2-dev-experiment-20261202-v2-reviewed",
                "```",
            ])
        else:
            guide_lines = [
                f"# Hướng dẫn Review Nhãn {len(items)} Ảnh External-Dev Pilot (`{manifest_label}`)",
                "",
                f"> **Manifest gốc:** [pilot-manifest.json](pilot-manifest.json) (`SHA-256: {manifest_sha}`)  ",
                "> **Trạng thái hiện tại:** `PROVISIONAL_SINGLE_REVIEWER` (**CHƯA** có xác nhận của người dùng; chưa thay đổi bất kỳ nhãn nào).  ",
                "> **Chống thiên lệch:** Đã **ẩn toàn bộ** dự đoán, điểm số softmax và kết quả đúng/sai của `IMAGE-001` trên mọi trang ảnh và giao diện review.",
                "",
                "## 1. Đường dẫn mở nhanh (ngoài `~/.gemini` và ngoài repo Git)",
                "",
                f"- **Giao diện review tương tác (mở bằng Edge/Chrome):** `{html_path}`",
                f"- **Thư mục các trang Contact Sheet ảnh lớn (`360×360` px):** `{pages_dir}`",
                "- **Tài liệu bảng Markdown/CSV trong repo:** [label-confirmation-table.md](label-confirmation-table.md) · [label-confirmation-pilot-70.csv](label-confirmation-pilot-70.csv)",
                "",
                f"## 2. Danh sách {len(pages)} trang Contact Sheet (chia theo lớp, tối đa 10 ảnh/trang)",
                "",
                "| Trang | Nhóm lớp | Số ảnh | Phạm vi `#` | Đường dẫn tuyệt đối |",
                "|---:|---|---:|---|---|",
            ]
            for p, p_str in zip(pages, page_paths):
                first_idx = p["items"][0]["sheet_index"]
                last_idx = p["items"][-1]["sheet_index"]
                guide_lines.append(
                    f"| {p['page_number']} | {p['title']} | {len(p['items'])} | `#{first_idx:02d}`–`#{last_idx:02d}` | `{p_str}` |"
                )
            guide_lines.extend([
                "",
                "## 3. Quy trình sau khi bạn review xong",
                "",
                "1. Nếu **đồng ý toàn bộ 70 nhãn** trên giao diện hoặc CSV: lưu file `label-confirmation-pilot-70-reviewed.csv` rồi chạy lệnh xác nhận giữ nguyên manifest `v1`.",
                "2. Nếu có **sửa nhãn** hoặc chọn **Không xác định** cho bất kỳ ca nào: **không** chạy live run trên `v1`; chạy `apply-external-dev-review` để **version lại manifest (`v2`) và đóng băng lại toàn bộ SHA-256** trước khi xin chạy live.",
                "",
                "```powershell",
                "D:\\Projects\\image-001-inference-env\\Scripts\\python.exe tools\\exercise_image_benchmark.py apply-external-dev-review `",
                "  --pilot-manifest reports\\evaluation\\exercise-image\\external-dev-pilot-20261202\\pilot-manifest.json `",
                "  --reviewed-csv <duong-dan-toi-label-confirmation-pilot-70-reviewed.csv> `",
                "  --dev-predictions reports\\evaluation\\exercise-image\\fitness-coco-dev-20261201\\provisional-cpu-predictions-264-reps.jsonl `",
                "  --images-root \"C:\\Users\\Admin\\Downloads\\fitness.v1i.coco\\train\" `",
                "  --out-dir reports\\evaluation\\exercise-image\\external-dev-pilot-20261202-v2",
                "```",
            ])
        _atomic_write_text(repo_guide_path, "\n".join(guide_lines) + "\n")

    return {
        "out_dir": str(out_dir),
        "html_ui": str(html_path),
        "pages": page_paths,
        "case_count": len(items),
        "manifest_sha256": manifest_sha,
    }


def _estimate_p2_cohort_budget(
    n_cases: int,
    w: int,
    h: int,
    *,
    reuse_stage1_as_a_v2: bool = False,
) -> dict[str, Any]:
    """Estimate standalone GPT-4o-mini request caps & USD budget for P2 dev cohorts."""
    if reuse_stage1_as_a_v2:
        # Shared Stage-1 (= A-v2, N calls) + P2-Stage2 (0..N calls on disagreements); B = 0 LLM calls
        nom_min = n_cases
        nom_max = 2 * n_cases
        exp_calls = round(1.75 * n_cases)  # N Stage-1 + ~0.75N Stage-2
        exp_stage2_calls = max(0, exp_calls - n_cases)
        protocol_mode = "SHARED_STAGE1_AS_A_V2"
    else:
        # Independent A-v2 (N) + P2-Stage1 (N) + P2-Stage2 (0..N); B = 0 LLM calls
        nom_min = 2 * n_cases
        nom_max = 3 * n_cases
        exp_calls = round(2.75 * n_cases)
        exp_stage2_calls = max(0, exp_calls - 2 * n_cases)
        protocol_mode = "INDEPENDENT_A_V2_AND_STAGE1"

    hard_req_cap = nom_max + max(15, math.ceil(0.15 * nom_max))
    img_hi = compute_gpt4o_mini_image_tokens(w, h, detail="high")
    img_lo = compute_gpt4o_mini_image_tokens(w, h, detail="low")
    res_hi = compute_gpt4o_mini_cost_usd(prompt_tokens=img_hi + 800, completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS)
    res_lo = compute_gpt4o_mini_cost_usd(prompt_tokens=img_lo + 800, completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS)
    one_call_exp_hi = compute_gpt4o_mini_cost_usd(prompt_tokens=img_hi + 650, completion_tokens=85)
    one_call_exp_lo = compute_gpt4o_mini_cost_usd(prompt_tokens=img_lo + 650, completion_tokens=85)
    exp_hi = exp_calls * one_call_exp_hi
    exp_lo = exp_calls * one_call_exp_lo
    return {
        "protocolMode": protocol_mode,
        "reuseStage1AsAv2": reuse_stage1_as_a_v2,
        "caseCount": n_cases,
        "baselineStage1Requests": n_cases,
        "nominalRequestsMinConsensus100Pct": nom_min,
        "nominalRequestsMaxDisagreement100Pct": nom_max,
        "hardMaxRequestsWithRetries": hard_req_cap,
        "detailHigh": {
            "imageTokensPerCall": img_hi,
            "expectedBaselineStage1UsdApprox": round(n_cases * one_call_exp_hi, 4),
            "expectedIncrementalStage2UsdApprox": round(exp_stage2_calls * one_call_exp_hi, 4),
            "expectedActualCostUsdApprox": round(exp_hi, 4),
            "worstCaseAtHardCapUsd": round(hard_req_cap * res_hi, 4),
            "recommendedSeparateHardUsdCap": round(math.ceil((hard_req_cap * res_hi + 0.15) * 4) / 4, 2),
        },
        "detailLow": {
            "imageTokensPerCall": img_lo,
            "expectedBaselineStage1UsdApprox": round(n_cases * one_call_exp_lo, 4),
            "expectedIncrementalStage2UsdApprox": round(exp_stage2_calls * one_call_exp_lo, 4),
            "expectedActualCostUsdApprox": round(exp_lo, 4),
            "worstCaseAtHardCapUsd": round(hard_req_cap * res_lo, 4),
            "recommendedSeparateHardUsdCap": round(math.ceil((hard_req_cap * res_lo + 0.10) * 10) / 10, 2),
        },
    }


def _resolve_reviewed_cases_and_replay(
    *,
    pilot_manifest_path: Path,
    reviewed_csv_path: Path,
    dev_predictions_path: Path,
    images_root: Path,
    expected_model_sha256: str,
    tag_prefix: str = "external_dev_pilot_reviewed",
) -> dict[str, Any]:
    """Shared validation & Arm B replay regeneration after human label review (leaves input manifest unchanged)."""
    manifest = json.loads(pilot_manifest_path.read_text(encoding="utf-8"))
    orig_manifest_sha = sha256_hex(pilot_manifest_path.read_bytes())
    orig_cases = manifest.get("cases", [])

    with reviewed_csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        rev_rows = {str(r["case_id"]): r for r in csv.DictReader(fh)}
    if set(rev_rows.keys()) != {str(c["case_id"]) for c in orig_cases}:
        raise ManifestValidationError("Reviewed CSV case_ids do not match source manifest.")

    updated_cases: list[dict[str, Any]] = []
    changed_cases: list[dict[str, Any]] = []
    excluded_by_review: list[dict[str, Any]] = []
    dims_by_case: dict[str, tuple[int, int]] = {}
    train_dir = images_root.resolve()

    for c in orig_cases:
        cid = str(c["case_id"])
        rr = rev_rows[cid]
        dec = str(rr.get("user_decision") or "").strip().upper()
        if dec not in ("AGREE", "EDIT_LABEL", "UNCERTAIN"):
            raise ManifestValidationError(f"Case {cid} has incomplete user_decision={dec!r}; finish review first.")

        img_path = (train_dir / str(c["protected_uri"])).resolve()
        raw = img_path.read_bytes()
        if sha256_hex(raw) != str(c["image_sha256"]).lower():
            raise ManifestValidationError(f"Disk SHA mismatch for {cid}")

        if dec == "UNCERTAIN" or str(rr.get("include_in_pilot") or "").strip().upper() == "NO":
            excluded_by_review.append({
                "case_id": cid,
                "source_group": c["source_group"],
                "decision": dec,
                "note": str(rr.get("reviewer2_note") or ""),
            })
            continue

        new_lbl = str(c["ground_truth"]) if dec == "AGREE" else str(rr.get("user_confirmed_label") or "").strip()
        new_ev = str(c["evaluability"]) if dec == "AGREE" else str(rr.get("user_confirmed_evaluability") or "").strip()
        if not new_lbl or new_ev not in ("KNOWN_IN_CATALOG", "OUT_OF_CATALOG"):
            raise ManifestValidationError(f"Case {cid} invalid confirmed label/evaluability: {new_lbl!r} / {new_ev!r}")

        if new_lbl != c["ground_truth"] or new_ev != c["evaluability"]:
            changed_cases.append({
                "case_id": cid,
                "old_label": c["ground_truth"],
                "new_label": new_lbl,
                "old_evaluability": c["evaluability"],
                "new_evaluability": new_ev,
            })

        short_name = new_lbl.split(":", 1)[-1].replace(" ", "_")
        ev_tag = "known_in_catalog" if new_ev == "KNOWN_IN_CATALOG" else "out_of_catalog"
        updated_cases.append({
            **c,
            "ground_truth": new_lbl,
            "evaluability": new_ev,
            "slice_tags": [tag_prefix, ev_tag, f"class_{short_name}"],
        })
        dims_by_case[cid] = read_jpeg_png_dimensions(raw)

    _ = validate_manifest_cases(updated_cases)

    preds_by_sha: dict[str, dict[str, Any]] = {}
    for line in dev_predictions_path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rec = json.loads(line)
            preds_by_sha[str(rec["image_sha256"]).lower()] = rec

    replay_lines: list[str] = []
    for c in updated_cases:
        sha = str(c["image_sha256"]).lower()
        pred_row = preds_by_sha[sha]
        top3 = [{"label": str(it["label"]), "score": float(it["score"])} for it in pred_row["top3"][:3]]
        replay_lines.append(json.dumps({
            "case_id": c["protected_uri"],
            "arm": "B",
            "split": "dev",
            "source_group": c["source_group"],
            "evaluability": c["evaluability"],
            "ground_truth": c["ground_truth"],
            "slice_tags": c["slice_tags"],
            "status": "OK",
            "abstained": False,
            "predicted_label": top3[0]["label"],
            "top3": top3,
            "decision_kind": "PREDICT",
            "reason_code": "NONE",
            "latency_ms": 21.922,
            "input_tokens": 0,
            "output_tokens": 0,
            "estimated_cost_usd": 0.0,
            "model_id": "IMAGE-001",
            "prompt_version": "classifier-closed-22-replay",
            "error": None,
            "raw_metadata": {
                "reusedFromAudit": True,
                "modelSha256": expected_model_sha256,
                "scoreType": str(pred_row.get("scoreType") or "uncalibrated_softmax"),
                "imageSha256": sha,
            },
        }, ensure_ascii=False))

    return {
        "manifest": manifest,
        "orig_manifest_sha": orig_manifest_sha,
        "updated_cases": updated_cases,
        "changed_cases": changed_cases,
        "excluded_by_review": excluded_by_review,
        "dims_by_case": dims_by_case,
        "replay_lines": replay_lines,
    }


def apply_external_dev_review(
    *,
    pilot_manifest_path: Path,
    reviewed_csv_path: Path,
    dev_predictions_path: Path,
    images_root: Path,
    out_dir: Path,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Apply completed user review; if any label/inclusion changes, emit a new versioned & re-frozen manifest."""
    parsed = _resolve_reviewed_cases_and_replay(
        pilot_manifest_path=pilot_manifest_path,
        reviewed_csv_path=reviewed_csv_path,
        dev_predictions_path=dev_predictions_path,
        images_root=images_root,
        expected_model_sha256=expected_model_sha256,
        tag_prefix="external_dev_pilot_reviewed",
    )
    manifest = parsed["manifest"]
    orig_manifest_sha = parsed["orig_manifest_sha"]
    updated_cases = parsed["updated_cases"]
    changed_cases = parsed["changed_cases"]
    excluded_by_review = parsed["excluded_by_review"]
    dims_by_case = parsed["dims_by_case"]
    replay_lines = parsed["replay_lines"]

    out_dir.mkdir(parents=True, exist_ok=True)
    new_manifest_path = out_dir / "pilot-manifest.json"
    new_replay_path = out_dir / "arm-b-replay-predictions.jsonl"
    _atomic_write_json(new_manifest_path, {
        **manifest,
        "manifestVersion": "v2-reviewed",
        "previousManifestSha256": orig_manifest_sha,
        "provisionalLabelStatus": "DUAL_REVIEWED_USER_CONFIRMED",
        "independentDualReviewCompleted": True,
        "reviewSummary": {
            "changedLabelCount": len(changed_cases),
            "excludedByReviewCount": len(excluded_by_review),
            "changedCases": changed_cases,
            "excludedByReview": excluded_by_review,
        },
        "cases": updated_cases,
    })
    _atomic_write_text(new_replay_path, "\n".join(replay_lines) + "\n")

    frozen_hashes = {
        "pilotManifestSha256": sha256_hex(new_manifest_path.read_bytes()),
        "previousManifestSha256": orig_manifest_sha,
        "armBReplayPredictionsSha256": sha256_hex(new_replay_path.read_bytes()),
        "promptASha256": sha256_hex(build_arm_a_prompt().encode("utf-8")),
        "promptDTemplateSha256": sha256_hex(build_arm_d_template().encode("utf-8")),
        "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
        "responseSchemaSha256": sha256_hex(
            json.dumps(PILOT_LIVE_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ),
        "bundleModelSha256": expected_model_sha256,
    }
    proposal = build_external_dev_pilot_proposal(
        pilot_cases=updated_cases,
        class_pool_counts=manifest.get("classQuotasAndPools", {}),
        excluded_count=int(manifest.get("excludedControversialGroupCount", 47)) + len(excluded_by_review),
        dims_by_case=dims_by_case,
        frozen_hashes=frozen_hashes,
        sampling_seed=str(manifest.get("samplingSeed", "extdev-pilot-20261202-v1")),
        expected_model_sha256=expected_model_sha256,
    )
    _atomic_write_json(out_dir / "frozen-config.json", {
        "schemaVersion": "exercise-image-pilot-freeze-v1",
        "manifestVersion": "v2-reviewed",
        "freezeStatus": "RE_FROZEN_AFTER_USER_REVIEW_NO_PAID_CALLS_MADE",
        "frozenAtUtc": datetime.now(UTC).isoformat(),
        "frozenHashes": frozen_hashes,
        "arms": proposal["arms"],
        "requestBudget": proposal["requestBudget"],
        "tokenAndCostEstimate": proposal["tokenAndCostEstimate"],
    })
    _atomic_write_json(out_dir / "pilot-proposal.json", proposal)
    _atomic_write_text(out_dir / "pilot-proposal.md", _render_extdev_proposal_markdown(proposal))

    return {
        "out_dir": str(out_dir),
        "manifest_version": "v2-reviewed",
        "labels_or_membership_changed": bool(changed_cases or excluded_by_review),
        "changed_count": len(changed_cases),
        "excluded_count": len(excluded_by_review),
        "case_count": len(updated_cases),
        "frozen_hashes": frozen_hashes,
    }


def apply_p2_cohort1_review(
    *,
    cohort1_manifest_path: Path,
    reviewed_csv_path: Path,
    dev_predictions_path: Path,
    images_root: Path,
    out_dir: Path,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    reuse_stage1_as_a_v2: bool = True,
) -> dict[str, Any]:
    """Version & re-freeze P2 Cohort 1 after human review; original manifest stays intact and taxonomy remains dev-only."""
    parsed = _resolve_reviewed_cases_and_replay(
        pilot_manifest_path=cohort1_manifest_path,
        reviewed_csv_path=reviewed_csv_path,
        dev_predictions_path=dev_predictions_path,
        images_root=images_root,
        expected_model_sha256=expected_model_sha256,
        tag_prefix="p2_cohort1_reviewed",
    )
    manifest = parsed["manifest"]
    orig_manifest_sha = parsed["orig_manifest_sha"]
    updated_cases = parsed["updated_cases"]
    changed_cases = parsed["changed_cases"]
    excluded_by_review = parsed["excluded_by_review"]
    replay_lines = parsed["replay_lines"]

    out_dir.mkdir(parents=True, exist_ok=True)
    new_manifest_path = out_dir / "unseen-train-holdaside-75-manifest-v2-reviewed.json"
    new_replay_path = out_dir / "arm-b-replay-75-v2-reviewed.jsonl"
    taxonomy_path = out_dir / "taxonomy-v2.json"
    reviewed_csv_copy_path = out_dir / "review-checklist-75-reviewed.csv"
    _atomic_write_text(reviewed_csv_copy_path, reviewed_csv_path.read_text(encoding="utf-8-sig"))
    _atomic_write_json(taxonomy_path, EXERCISE_TAXONOMY_V2)
    protocol_mode = "SHARED_STAGE1_AS_A_V2" if reuse_stage1_as_a_v2 else "INDEPENDENT_A_V2_AND_STAGE1"
    _atomic_write_json(new_manifest_path, {
        **manifest,
        "manifestVersion": "v2-reviewed",
        "previousManifestSha256": orig_manifest_sha,
        "reviewedCsvSha256": sha256_hex(reviewed_csv_copy_path.read_bytes()),
        "datasetRole": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT",
        "isUnseenHoldout": False,
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "imageLabelsConfirmedByUser": True,
        "independentDualSpecialistReviewCompleted": False,
        "fullTaxonomySpecialistApproved": False,
        "taxonomyApprovalStatus": "PROPOSED_DEV_ONLY_UNAPPROVED_FOR_PRODUCTION",
        "note": (
            "Supplemental dev set (fitness.v1i.coco/train/ disjoint from 183 prior LLM cases; NOT unseen holdout; "
            "valid/test remain UNOPENED; user image label confirmation applies ONLY to these reviewed images and "
            "does NOT approve full IMAGE-001-tax-v2-proposed for production)."
        ),
        "reviewSummary": {
            "changedLabelCount": len(changed_cases),
            "excludedByReviewCount": len(excluded_by_review),
            "changedCases": changed_cases,
            "excludedByReview": excluded_by_review,
        },
        "cases": updated_cases,
    })
    _atomic_write_text(new_replay_path, "\n".join(replay_lines) + "\n")

    frozen_hashes = {
        "taxonomySha256": sha256_hex(taxonomy_path.read_bytes()),
        "cohort1ReviewedManifestSha256": sha256_hex(new_manifest_path.read_bytes()),
        "previousCohort1ManifestSha256": orig_manifest_sha,
        "reviewedCsvSha256": sha256_hex(reviewed_csv_copy_path.read_bytes()),
        "armBReplayReviewedSha256": sha256_hex(new_replay_path.read_bytes()),
        "promptAv2Sha256": sha256_hex(build_arm_a_v2_prompt().encode("utf-8")),
        "promptP2Stage1Sha256": sha256_hex(build_arm_a_v2_prompt().encode("utf-8")),
        "promptP2ReconcileTemplateSha256": sha256_hex(build_p2_reconcile_template().encode("utf-8")),
        "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
        "responseSchemaV2Sha256": sha256_hex(json.dumps(PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")),
        "bundleModelSha256": expected_model_sha256,
    }
    active_budget = _estimate_p2_cohort_budget(
        len(updated_cases), 640, 640, reuse_stage1_as_a_v2=reuse_stage1_as_a_v2
    )
    cohort2_shared = _estimate_p2_cohort_budget(280, 640, 640, reuse_stage1_as_a_v2=reuse_stage1_as_a_v2)
    independent_ref = _estimate_p2_cohort_budget(len(updated_cases), 640, 640, reuse_stage1_as_a_v2=False)

    _atomic_write_json(out_dir / "frozen-config-v2-reviewed.json", {
        "schemaVersion": "exercise-image-p2-experiment-freeze-v2",
        "manifestVersion": "v2-reviewed",
        "freezeStatus": "RE_FROZEN_AFTER_USER_REVIEW_NO_PAID_CALLS_MADE",
        "frozenAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "datasetRole": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT",
        "isUnseenHoldout": False,
        "imageLabelsConfirmedByUser": True,
        "fullTaxonomySpecialistApproved": False,
        "taxonomyApprovalStatus": "PROPOSED_DEV_ONLY_UNAPPROVED_FOR_PRODUCTION",
        "taxonomyVersion": TAXONOMY_V2_VERSION,
        "protocolMode": protocol_mode,
        "reuseStage1AsAv2": reuse_stage1_as_a_v2,
        "costAccountingRule": (
            "Shared Stage-1 (= A-v2) + Stage-2 Reconcile (disagreements only): Stage-1 output is saved once "
            "BEFORE seeing IMAGE-001 and reused as A-v2; baseline=Stage-1 (N calls), incremental=Stage-2 (0..N calls), "
            "total P2=Stage-1+Stage-2 (N..2N calls, never double-counting Stage-1)."
            if reuse_stage1_as_a_v2
            else "Independent A-v2 (N) + P2-Stage1 (N) + P2-Stage2 (0..N) = 2N..3N LLM calls."
        ),
        "sharedModelParams": {
            "modelId": GPT4O_MINI_PINNED_MODEL,
            "imageDetail": "high",
            "temperature": 0.0,
            "maxCompletionTokens": DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
        },
        "frozenHashes": frozen_hashes,
        "budgetEstimate": active_budget,
        "cohort2SharedStage1Estimate": cohort2_shared,
        "independentModeReferenceBudget": independent_ref,
    })

    summary_md = "\n".join([
        "# P2 Cohort 1 (`v2-reviewed`) — Protocol Dùng Chung Stage 1 & Dự Toán Đóng Băng Lại",
        "",
        "> **Trạng thái:** `RE_FROZEN_AFTER_USER_REVIEW_NO_PAID_CALLS_MADE`  ",
        "> **Bản chất dữ liệu:** **Dev bổ sung** (`SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT` — `fitness.v1i.coco/train/`, **KHÔNG** phải holdout chưa xem; `valid/` & `test/` vẫn đóng; `IMAGE-001` CPU từng chạy trên `train/`).  ",
        f"> **Tách bạch xác nhận:** Đã xác nhận `{len(updated_cases)}/{len(manifest.get('cases', []))}` nhãn ảnh (`changed={len(changed_cases)}`, `excluded={len(excluded_by_review)}`); **KHÔNG** đồng nghĩa toàn bộ taxonomy `{TAXONOMY_V2_VERSION}` đã được chuyên gia phê duyệt.",
        "",
        "## 1. Mode dùng chung P2 Stage 1 làm baseline A-v2",
        "",
        f"- **Protocol active:** `{protocol_mode}` (`reuse_stage1_as_a_v2={reuse_stage1_as_a_v2}`)",
        "- **Thứ tự thực thi:** `Stage 1` gọi LLM Vision độc lập **một lần** trước khi xem `IMAGE-001` → lưu ra `p2_stage1_predictions.jsonl` → tái sử dụng chính output đó làm baseline `A-v2` → chỉ gọi `Stage 2 (Reconcile)` khi `Stage 1` bất đồng (`ABSTAIN_UNKNOWN`, `DEFER_AMBIGUOUS`, hoặc `stage1 != B.top1`).",
        "- **Hạch toán chi phí (không tính trùng Stage 1):**",
        "  - `Baseline (A-v2 = Stage 1)`: `N` calls",
        "  - `Chi phí tăng thêm (Reconcile)`: `D` calls (`0..N` tùy số ca bất đồng)",
        "  - `Tổng chi phí P2 (= tổng thực tế thí nghiệm)`: `N + D` calls (`Stage 1 + Stage 2`)",
        "",
        f"## 2. Dự toán & Request Cap đóng băng lại (`N = {len(updated_cases)}`, `gpt-4o-mini-2024-07-18`)",
        "",
        "| Mode | Request (`min–max` / **Hard cap**) | `detail=high` Baseline / Tăng thêm / **Tổng kỳ vọng** / Trần / **Cap xin cấp** | `detail=low` Tổng kỳ vọng / Trần / **Cap xin cấp** |",
        "|---|---:|---|---|",
        (
            f"| **`SHARED_STAGE1_AS_A_V2` (Active)** | `{active_budget['nominalRequestsMinConsensus100Pct']}–{active_budget['nominalRequestsMaxDisagreement100Pct']}` / **`{active_budget['hardMaxRequestsWithRetries']}`** | "
            f"`~${active_budget['detailHigh']['expectedBaselineStage1UsdApprox']:.4f}` + `~${active_budget['detailHigh']['expectedIncrementalStage2UsdApprox']:.4f}` = **`~${active_budget['detailHigh']['expectedActualCostUsdApprox']:.4f}`** / `${active_budget['detailHigh']['worstCaseAtHardCapUsd']:.4f}` / **`${active_budget['detailHigh']['recommendedSeparateHardUsdCap']:.2f}`** | "
            f"`~${active_budget['detailLow']['expectedActualCostUsdApprox']:.4f}` / `${active_budget['detailLow']['worstCaseAtHardCapUsd']:.4f}` / **`${active_budget['detailLow']['recommendedSeparateHardUsdCap']:.2f}`** |"
        ),
        (
            f"| `INDEPENDENT_A_V2_AND_STAGE1` (Ref cũ) | `{independent_ref['nominalRequestsMinConsensus100Pct']}–{independent_ref['nominalRequestsMaxDisagreement100Pct']}` / **`{independent_ref['hardMaxRequestsWithRetries']}`** | "
            f"`~${independent_ref['detailHigh']['expectedBaselineStage1UsdApprox']:.4f}` + thêm `A-v2` + Reconcile = **`~${independent_ref['detailHigh']['expectedActualCostUsdApprox']:.4f}`** / `${independent_ref['detailHigh']['worstCaseAtHardCapUsd']:.4f}` / **`${independent_ref['detailHigh']['recommendedSeparateHardUsdCap']:.2f}`** | "
            f"`~${independent_ref['detailLow']['expectedActualCostUsdApprox']:.4f}` / `${independent_ref['detailLow']['worstCaseAtHardCapUsd']:.4f}` / **`${independent_ref['detailLow']['recommendedSeparateHardUsdCap']:.2f}`** |"
        ),
        "",
        "## 3. Hash đóng băng (`v2-reviewed` — bản gốc giữ nguyên)",
        "",
        "| Thành phần | SHA-256 |",
        "|---|---|",
        f"| Manifest gốc (`unseen-train-holdaside-75-manifest.json`, giữ nguyên) | `{frozen_hashes['previousCohort1ManifestSha256']}` |",
        f"| Manifest mới (`unseen-train-holdaside-75-manifest-v2-reviewed.json`) | `{frozen_hashes['cohort1ReviewedManifestSha256']}` |",
        f"| CSV review (`review-checklist-75-reviewed.csv`) | `{frozen_hashes['reviewedCsvSha256']}` |",
        f"| `arm-b-replay-75-v2-reviewed.jsonl` | `{frozen_hashes['armBReplayReviewedSha256']}` |",
        f"| `taxonomy-v2.json` (`{TAXONOMY_V2_VERSION}`) | `{frozen_hashes['taxonomySha256']}` |",
        f"| `prompt_a_v2` = `prompt_p2_stage1` | `{frozen_hashes['promptAv2Sha256']}` |",
        f"| `prompt_p2_reconcile_template` | `{frozen_hashes['promptP2ReconcileTemplateSha256']}` |",
        f"| `response_schema_v2` | `{frozen_hashes['responseSchemaV2Sha256']}` |",
    ]) + "\n"
    _atomic_write_text(out_dir / "p2-cohort1-v2-reviewed-protocol.md", summary_md)

    return {
        "out_dir": str(out_dir),
        "manifest_version": "v2-reviewed",
        "protocol_mode": protocol_mode,
        "reuse_stage1_as_a_v2": reuse_stage1_as_a_v2,
        "dataset_role": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT",
        "is_unseen_holdout": False,
        "image_labels_confirmed_by_user": True,
        "full_taxonomy_specialist_approved": False,
        "changed_count": len(changed_cases),
        "excluded_count": len(excluded_by_review),
        "case_count": len(updated_cases),
        "frozen_hashes": frozen_hashes,
        "budget_estimate": active_budget,
    }


def _load_saved_predictions_by_case(predictions_path: Path) -> dict[str, dict[str, PredictionRecord]]:
    """Load saved PredictionRecords grouped by case_id -> arm without making any API or model calls."""
    by_case: dict[str, dict[str, PredictionRecord]] = {}
    for line in predictions_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        raw = json.loads(line)
        rec = PredictionRecord(
            case_id=str(raw["case_id"]),
            arm=raw["arm"],
            split=raw["split"],
            source_group=str(raw["source_group"]),
            evaluability=raw["evaluability"],
            ground_truth=raw["ground_truth"],
            slice_tags=list(raw.get("slice_tags") or []),
            status=raw["status"],
            abstained=bool(raw["abstained"]),
            predicted_label=raw.get("predicted_label"),
            top3=list(raw.get("top3") or []),
            decision_kind=str(raw["decision_kind"]),
            reason_code=str(raw["reason_code"]),
            latency_ms=float(raw["latency_ms"]),
            input_tokens=raw.get("input_tokens", "UNKNOWN"),
            output_tokens=raw.get("output_tokens", "UNKNOWN"),
            estimated_cost_usd=raw.get("estimated_cost_usd", "UNKNOWN"),
            model_id=str(raw["model_id"]),
            prompt_version=str(raw["prompt_version"]),
            error=raw.get("error"),
            raw_metadata=dict(raw.get("raw_metadata") or {}),
        )
        by_case.setdefault(rec.case_id, {})[rec.arm] = rec
    return by_case


def _build_dev_candidate_p2_reconcile_prompt(
    *,
    a_record: PredictionRecord,
    b_record: PredictionRecord,
) -> str:
    """Draft dev-only Stage-2 reconcile prompt (NOT evaluated live yet; for future dev experiment only)."""
    a_state = (
        f"PREDICT '{a_record.predicted_label}'"
        if _is_valid_prediction(a_record)
        else f"{a_record.decision_kind} (no 22-class match)"
    )
    b_cands = ", ".join(f"{it['label']} ({float(it['score']):.4f})" for it in b_record.top3[:3]) or "none"
    return (
        f"{build_arm_a_prompt()} "
        "Taxonomy & boundary clarifications: "
        "'plank' ONLY covers prone forearm/high planks (body facing down); "
        "lateral/side planks ('side plank'), yoga poses ('child pose', 'cobra pose'), and 'superman' are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG. "
        f"Stage-1 independent vision draft (before seeing classifier): [{a_state}]. "
        f"Closed-catalog classifier IMAGE-001 top-3 ({b_cands}; scoreType=uncalibrated_softmax): "
        "WARNING — IMAGE-001 is a closed-set 22-class model that ALWAYS forces a 22-class label and CANNOT output UNKNOWN; "
        "high softmax on 'plank' or 'push-up' does NOT mean the exercise is in-catalog. "
        "Reconcile directly against the attached image: you may confirm Stage-1, choose ANY of the 22 labels (including outside top-3), "
        "return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK)."
    )


def analyze_ooc_false_acceptance_cases(
    *,
    predictions_path: Path,
    target_case_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Analyze saved A/B/D records on OOC cases without claiming causation beyond observed pairings."""
    by_case = _load_saved_predictions_by_case(predictions_path)
    ooc_cases = sorted(cid for cid, arms in by_case.items() if arms["B"].evaluability == "OUT_OF_CATALOG")
    focus_ids = sorted(target_case_ids or [
        cid for cid in ooc_cases
        if _is_valid_prediction(by_case[cid]["D"])
    ])

    focus_rows: list[dict[str, Any]] = []
    for cid in focus_ids:
        arms = by_case[cid]
        b, a, d = arms["B"], arms["A"], arms["D"]
        b_top3 = [{"label": str(it["label"]), "score": round(float(it["score"]), 6)} for it in b.top3[:3]]
        b_plank_rank = next((i + 1 for i, it in enumerate(b_top3) if it["label"] == "plank"), None)
        b_plank_score = next((it["score"] for it in b_top3 if it["label"] == "plank"), None)
        d_mirrors_b_scores = [round(float(it["score"]), 4) for it in d.top3[:3]] == [round(it["score"], 4) for it in b_top3]
        focus_rows.append({
            "case_id": cid,
            "source_group": b.source_group,
            "ground_truth": b.ground_truth,
            "arm_b_top1": b.predicted_label,
            "arm_b_top1_score": b_top3[0]["score"] if b_top3 else None,
            "arm_b_top3": b_top3,
            "b_plank_rank_in_top3": b_plank_rank,
            "b_plank_score": b_plank_score,
            "arm_a_decision": a.decision_kind,
            "arm_a_predicted": a.predicted_label,
            "arm_d_decision": d.decision_kind,
            "arm_d_predicted": d.predicted_label,
            "arm_d_top3": d.top3,
            "d_followed_b_top1": d.predicted_label == b.predicted_label,
            "d_picked_b_rank": next((i + 1 for i, it in enumerate(b_top3) if it["label"] == d.predicted_label), None),
            "d_mirrored_b_top3_numeric_scores": d_mirrors_b_scores,
        })

    # Contingency across all OOC cases (side_plank vs non-side_plank, stratified by B plank rank/score)
    strata: dict[str, dict[str, int]] = {}
    for cid in ooc_cases:
        arms = by_case[cid]
        b, a, d = arms["B"], arms["A"], arms["D"]
        is_sp = b.ground_truth == "OUT_OF_CATALOG:side_plank"
        b_top3 = b.top3[:3]
        plank_rank = next((i + 1 for i, it in enumerate(b_top3) if it["label"] == "plank"), None)
        plank_score = next((float(it["score"]) for it in b_top3 if it["label"] == "plank"), 0.0)
        if plank_rank == 1:
            b_stratum = "b_plank_rank1"
        elif plank_rank in (2, 3) and plank_score >= 0.20:
            b_stratum = "b_plank_rank2_3_ge_0.20"
        elif plank_rank in (2, 3):
            b_stratum = "b_plank_rank2_3_lt_0.20"
        else:
            b_stratum = "b_plank_absent_from_top3"
        key = f"{'side_plank' if is_sp else 'other_ooc'}::{b_stratum}"
        bucket = strata.setdefault(key, {"total": 0, "a_false_accept": 0, "d_false_accept": 0, "d_abstain_unknown": 0, "d_defer_ambiguous": 0})
        bucket["total"] += 1
        if _is_valid_prediction(a):
            bucket["a_false_accept"] += 1
        if _is_valid_prediction(d):
            bucket["d_false_accept"] += 1
        elif d.decision_kind == "ABSTAIN_UNKNOWN":
            bucket["d_abstain_unknown"] += 1
        elif d.decision_kind == "DEFER_AMBIGUOUS":
            bucket["d_defer_ambiguous"] += 1

    return {
        "analysisKind": "OFFLINE_AUDIT_OF_SAVED_OUTPUTS",
        "oocTotalCases": len(ooc_cases),
        "focusCaseCount": len(focus_rows),
        "focusCases": focus_rows,
        "oocContingencyByClassAndBPlankStratum": dict(sorted(strata.items())),
    }


def simulate_dev_policy_from_saved_runs(
    *,
    predictions_path: Path,
    policy_name: Literal[
        "P1_INDEPENDENT_FIRST_LOCK_UNKNOWN",
        "P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE",
    ],
) -> dict[str, Any]:
    """Simulate a dev policy strictly from saved A/B/D outputs (NOT a new live evaluation).

    - P1_INDEPENDENT_FIRST_LOCK_UNKNOWN:
      Stage 1: run independent LLM (A).
      Stage 2: if A == B.top1 -> accept A; if A == ABSTAIN_UNKNOWN -> lock ABSTAIN_UNKNOWN;
               else (A != B.top1 or A == DEFER_AMBIGUOUS) -> use saved D output as offline proxy.
    - P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE:
      Stage 1: run independent LLM (A).
      Stage 2: if A == B.top1 -> accept A (0 Stage-2 LLM calls);
               if A != B.top1 (including ABSTAIN_UNKNOWN / DEFER_AMBIGUOUS) -> escalate to Guarded Reconcile.
      NOTE: Offline replay can only substitute saved arm-d-v1 for Stage-2; the new P2 Reconcile prompt
      (with plank/side-plank boundary + closed-set warning) has NOT been run live yet.
    """
    by_case = _load_saved_predictions_by_case(predictions_path)
    sim_records: list[PredictionRecord] = []
    stage2_calls_needed = 0
    stage2_skipped_consensus = 0
    stage2_blocked_lock_unknown = 0
    changed_vs_saved_d: list[dict[str, Any]] = []

    for cid in sorted(by_case):
        arms = by_case[cid]
        a, b, d = arms["A"], arms["B"], arms["D"]
        a_is_pred = _is_valid_prediction(a)
        b_is_pred = _is_valid_prediction(b)
        consensus = a_is_pred and b_is_pred and a.predicted_label == b.predicted_label

        if consensus:
            chosen = a
            stage2_skipped_consensus += 1
            route_reason = "CONSENSUS_A_EQ_B_SKIP_STAGE2"
        elif policy_name == "P1_INDEPENDENT_FIRST_LOCK_UNKNOWN" and a.decision_kind == "ABSTAIN_UNKNOWN":
            chosen = a
            stage2_blocked_lock_unknown += 1
            route_reason = "LOCK_INDEPENDENT_ABSTAIN_UNKNOWN"
        else:
            chosen = d
            stage2_calls_needed += 1
            route_reason = "DISAGREEMENT_OR_DEFER_ESCALATE_TO_SAVED_D_PROXY"

        if chosen.predicted_label != d.predicted_label or chosen.decision_kind != d.decision_kind:
            changed_vs_saved_d.append({
                "case_id": cid,
                "evaluability": b.evaluability,
                "ground_truth": b.ground_truth,
                "saved_d": f"{d.decision_kind}:{d.predicted_label}",
                "simulated_policy": f"{chosen.decision_kind}:{chosen.predicted_label}",
                "route_reason": route_reason,
            })

        sim_records.append(
            PredictionRecord(
                case_id=chosen.case_id,
                arm="D",
                split=chosen.split,
                source_group=chosen.source_group,
                evaluability=chosen.evaluability,
                ground_truth=chosen.ground_truth,
                slice_tags=chosen.slice_tags,
                status=chosen.status,
                abstained=chosen.abstained,
                predicted_label=chosen.predicted_label,
                top3=chosen.top3,
                decision_kind=chosen.decision_kind,
                reason_code=route_reason,
                latency_ms=a.latency_ms if route_reason != "DISAGREEMENT_OR_DEFER_ESCALATE_TO_SAVED_D_PROXY" else a.latency_ms + d.latency_ms,
                input_tokens=chosen.input_tokens,
                output_tokens=chosen.output_tokens,
                estimated_cost_usd="UNKNOWN",
                model_id=f"SIMULATED_{policy_name}",
                prompt_version="offline-proxy-from-saved-outputs",
                error=chosen.error,
                raw_metadata={"offlineSimulation": True, "routeReason": route_reason},
            )
        )

    metrics = compute_arm_metrics(sim_records)
    return {
        "simulationKind": "OFFLINE_SIMULATION_FROM_SAVED_OUTPUTS_ONLY",
        "isNewLiveEvaluation": False,
        "accuracyImprovementClaimAllowed": False,
        "newPromptEvaluatedLive": False,
        "policyName": policy_name,
        "warning": (
            "Offline replay of saved A/B/D outputs ONLY; CANNOT measure unseen Reconcile prompt wording "
            "and MUST NOT be used to claim live accuracy improvement without a new dev/holdout run."
        ),
        "routingCounts": {
            "totalCases": len(by_case),
            "stage2SkippedConsensus": stage2_skipped_consensus,
            "stage2BlockedLockUnknown": stage2_blocked_lock_unknown,
            "stage2EscalatedToSavedDProxy": stage2_calls_needed,
        },
        "metrics": {
            "known_correct_top1_count": metrics["known_correct_top1_count"],
            "known_cases": metrics["known_cases"],
            "known_top1_accuracy": metrics["known_top1_accuracy"],
            "known_coverage": metrics["known_coverage"],
            "known_selective_accuracy": metrics["known_selective_accuracy"],
            "out_of_catalog_cases": metrics["out_of_catalog_cases"],
            "out_of_catalog_false_acceptance_rate": metrics["out_of_catalog_false_acceptance_rate"],
        },
        "differencesVsSavedArmD": changed_vs_saved_d,
    }


TAXONOMY_V2_VERSION = "IMAGE-001-tax-v2-proposed"
DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS = 300

EXERCISE_TAXONOMY_V2: dict[str, Any] = {
    "taxonomyVersion": TAXONOMY_V2_VERSION,
    "status": "PROPOSED_FOR_DEV_EXPERIMENT_NOT_PRODUCTION_APPROVED",
    "canonicalLabels22": list(CANONICAL_LABELS_22),
    "confirmationProvenance": {
        "USER_CONFIRMED_BOUNDARY_ON_70_PILOT": {
            "receipt": "external-dev-pilot-20261202-v2-reviewed/review-and-authorization-receipt.json",
            "reviewType": "AI review plus user confirmation; independent dual-specialist review not established",
            "confirmedClasses": {
                "plank": "Prone forearm or high plank (body facing down, symmetric over both forearms/hands).",
                "squat": "Includes bodyweight squat as well as goblet/dumbbell/barbell squat.",
                "OUT_OF_CATALOG:side_plank": "Lateral plank on ONE forearm or hand (body rotated sideways); NEVER map to 'plank'.",
                "OUT_OF_CATALOG:child_pose": "Yoga Child's Pose (Balasana); return UNKNOWN_OUT_OF_CATALOG.",
                "OUT_OF_CATALOG:cobra_pose": "Yoga Cobra / Upward-Facing Dog; return UNKNOWN_OUT_OF_CATALOG.",
                "OUT_OF_CATALOG:superman": "Prone superman / back extension on floor; return UNKNOWN_OUT_OF_CATALOG.",
            },
        },
        "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW": {
            "remaining20Classes": [c for c in CANONICAL_LABELS_22 if c not in ("plank", "squat")],
            "boundaryRules": {
                "plank_vs_push_up": "Prone static plank on forearms or straight arms -> 'plank'; bent elbows / active lowering or pressing -> 'push-up'; ambiguous high-plank static vs push-up -> AMBIGUOUS_DEFER.",
                "bench_variants": "Use visible bench backrest angle (flat ~0 deg -> 'bench press', inclined up -> 'incline bench press', declined head-down -> 'decline bench press'); if camera angle hides bench incline -> AMBIGUOUS_DEFER.",
                "hinge_pair": "'deadlift' has bar near floor / deeper knee bend; 'romanian deadlift' has soft/nearly straight knees with hips pushed back and bar mid-thigh to shin.",
                "curl_pair": "'barbell biceps curl' uses barbell/EZ-bar supinated; 'hammer curl' uses neutral-grip dumbbells (palms facing each other).",
                "vertical_pull_pair": "'lat pulldown' is seated pulling cable bar down; 'pull up' is body suspended hanging from bar.",
                "fly_and_tricep": "'chest fly machine' requires seated pec-deck/fly machine (dumbbell/cable fly -> UNKNOWN_OUT_OF_CATALOG); 'tricep dips' supports body on parallel bars/bench; 'tricep pushdown' pushes cable attachment down standing.",
                "near_ooc_policy": "Near variants outside the 22 classes (side plank, lunges, leg press, dumbbell fly, kettlebell swing, glute bridge, seated cable row) MUST return UNKNOWN_OUT_OF_CATALOG, never forced to closest label.",
            },
        },
    },
}

PILOT_V2_RESPONSE_SCHEMA: dict[str, Any] = {
    "name": "exercise_image_taxonomy_v2_prediction",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "decision": {
                "type": "string",
                "enum": ["PREDICT", "ABSTAIN_UNKNOWN", "DEFER_AMBIGUOUS"],
            },
            "predicted_label": {"type": ["string", "null"]},
            "observed_exercise": {"type": "string"},
            "top3": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "label": {"type": "string"},
                        "score": {"type": "number"},
                    },
                    "required": ["label", "score"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["decision", "predicted_label", "observed_exercise", "top3"],
        "additionalProperties": False,
    },
}


_PLANK_RULE_V2 = (
    "'plank' ONLY covers prone symmetric planks on both forearms or straight arms facing the floor; "
    "lateral 'side plank' (on one forearm/hand), yoga 'child pose', 'cobra pose', and 'superman' "
    "are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG."
)

_PLANK_RULE_V2_1_H1 = (
    "'plank' covers prone planks where the chest, abdomen, and toes face down toward the floor "
    "with a straight body held on forearms or hands—including side-profile views where the far arm "
    "is occluded by the near arm (do not require both arms to be separately visible); "
    "lateral 'side plank' (torso/hips rotated sideways onto one forearm/hand), yoga 'child pose', "
    "'cobra pose', and 'superman' are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG "
    "(use DEFER_AMBIGUOUS rather than ABSTAIN_UNKNOWN only if occlusion prevents telling prone plank "
    "from side plank or push-up)."
)


def _taxonomy_v2_boundary_text() -> str:
    return (
        f"Taxonomy version: {TAXONOMY_V2_VERSION}. "
        "Boundary rules: "
        "'plank' ONLY covers prone symmetric planks on both forearms or straight arms facing the floor; "
        "lateral 'side plank' (on one forearm/hand), yoga 'child pose', 'cobra pose', and 'superman' are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG. "
        "'push-up' requires bent elbows or pressing/lowering posture (if static high-plank vs push-up is unclear -> AMBIGUOUS_DEFER). "
        "'squat' covers bodyweight, goblet/dumbbell, and barbell squats (lunges/leg press -> UNKNOWN_OUT_OF_CATALOG). "
        "'bench press' vs 'incline bench press' vs 'decline bench press' depends on visible bench angle (if angle is hidden -> AMBIGUOUS_DEFER). "
        "'deadlift' (bar from floor/deeper knee bend) vs 'romanian deadlift' (soft straight knees, hip hinge). "
        "'barbell biceps curl' (supinated barbell/EZ-bar) vs 'hammer curl' (neutral-grip dumbbells). "
        "'lat pulldown' (seated cable) vs 'pull up' (hanging on bar). "
        "'chest fly machine' (pec-deck machine only; dumbbell/cable fly -> UNKNOWN_OUT_OF_CATALOG)."
    )


def build_arm_a_v2_prompt() -> str:
    """Shared taxonomy-v2 prompt used identically by baseline Arm A-v2 and P2 Stage 1."""
    labels_bullet = ", ".join(CANONICAL_LABELS_22)
    return (
        "Classify the primary gym exercise shown in the attached image. "
        f"Allowed closed-catalog labels (exact string match only): [{labels_bullet}]. "
        f"{_taxonomy_v2_boundary_text()} "
        "If the image shows an exercise outside those 22 classes (including side plank or near variants), "
        "set decision='ABSTAIN_UNKNOWN' (UNKNOWN_OUT_OF_CATALOG) and predicted_label=null. "
        "If the image is unreadable, cropped, occluded, multi-person conflicting, or lacks angle evidence, "
        "set decision='DEFER_AMBIGUOUS' (ASK) and predicted_label=null. "
        "Always record a short plain name of what you visually observe in observed_exercise. "
        "Return strict JSON with keys: decision ('PREDICT'|'ABSTAIN_UNKNOWN'|'DEFER_AMBIGUOUS'), "
        "predicted_label (string or null), observed_exercise (string), top3 (up to 3 candidate objects {label, score} or [])."
    )


def build_arm_a_v2_1_prompt() -> str:
    """H1 prompt: modifies ONLY the plank/occlusion boundary rule relative to build_arm_a_v2_prompt()."""
    base = build_arm_a_v2_prompt()
    if base.count(_PLANK_RULE_V2) != 1:
        raise ValueError("Expected exact single _PLANK_RULE_V2 span in build_arm_a_v2_prompt().")
    return base.replace(_PLANK_RULE_V2, _PLANK_RULE_V2_1_H1, 1)


def build_h1_prompt_diff() -> str:
    """Return a clean sentence-aligned unified diff comparing A-v2 vs H1 A-v2.1."""
    def _split_clauses(txt: str) -> list[str]:
        return [s.strip() for s in re.split(r"(?<=[.;:])\s+", txt.strip()) if s.strip()]

    a_lines = _split_clauses(build_arm_a_v2_prompt())
    h1_lines = _split_clauses(build_arm_a_v2_1_prompt())
    return "".join(
        difflib.unified_diff(
            [line + "\n" for line in a_lines],
            [line + "\n" for line in h1_lines],
            fromfile="prompt-a-v2 (frozen baseline)",
            tofile="prompt-a-v2-1 (H1 single-factor plank/occlusion edit)",
            n=2,
        )
    )


def build_p2_reconcile_template() -> str:
    """Canonical P2 Stage-2 Reconcile prompt template with placeholders for freeze SHA-256."""
    labels_bullet = ", ".join(CANONICAL_LABELS_22)
    return (
        "Reconcile a prior independent vision assessment against a closed-set classifier hint for the attached image. "
        f"Allowed closed-catalog labels (exact string match only): [{labels_bullet}]. "
        f"{_taxonomy_v2_boundary_text()} "
        "Stage-1 independent LLM vision prediction (made BEFORE seeing classifier): [<stage1_summary>]. "
        "Closed-catalog classifier IMAGE-001 top-3 (scoreType=uncalibrated_softmax): [<top3_candidates>]. "
        "CRITICAL: IMAGE-001 is a closed-set 22-class model that MUST pick one of the 22 labels and CANNOT output UNKNOWN; "
        "high softmax on 'plank' or 'push-up' does NOT exclude an out-of-catalog variant such as 'side plank'. "
        "Verify directly against the attached image. You are NOT forced to pick from top-3 and NOT forced to override Stage-1: "
        "you may confirm Stage-1, select ANY of the 22 canonical labels (including outside top-3), "
        "return ABSTAIN_UNKNOWN (UNKNOWN_OUT_OF_CATALOG), or return DEFER_AMBIGUOUS (ASK). "
        "Return strict JSON matching the schema with decision, predicted_label, observed_exercise, top3."
    )


def build_p2_reconcile_prompt(stage1_rec: PredictionRecord, b_rec: PredictionRecord) -> str:
    obs = str(stage1_rec.raw_metadata.get("observedExercise") or "unknown")
    s1_str = (
        f"decision={stage1_rec.decision_kind}, predicted_label={stage1_rec.predicted_label}, "
        f"observed_exercise={obs!r}"
    )
    b_str = ", ".join(f"{it['label']} ({float(it['score']):.4f})" for it in b_rec.top3[:3]) or "none"
    return build_p2_reconcile_template().replace("<stage1_summary>", s1_str).replace("<top3_candidates>", b_str)


def assert_manifest_disjoint_from_analyzed(
    candidate_cases: list[dict[str, Any]],
    analyzed_manifest_paths: list[Path],
) -> dict[str, int]:
    """Fail closed if candidate manifest shares any source_group or image_sha256 with analyzed sets."""
    excluded_groups: set[str] = set()
    excluded_shas: set[str] = set()
    for m_path in analyzed_manifest_paths:
        if not m_path.is_file():
            raise FileNotFoundError(f"Analyzed manifest missing for disjointness check: {m_path}")
        raw = json.loads(m_path.read_text(encoding="utf-8"))
        entries = raw.get("cases") or raw.get("groups") or []
        for entry in entries:
            if entry.get("source_group"):
                excluded_groups.add(str(entry["source_group"]).strip())
            if entry.get("image_sha256"):
                excluded_shas.add(str(entry["image_sha256"]).strip().lower())

    cand_groups = {str(c["source_group"]).strip() for c in candidate_cases}
    cand_shas = {str(c["image_sha256"]).strip().lower() for c in candidate_cases}
    grp_overlap = sorted(cand_groups & excluded_groups)
    sha_overlap = sorted(cand_shas & excluded_shas)
    if grp_overlap or sha_overlap:
        raise ManifestValidationError(
            f"Candidate manifest overlaps analyzed data: source_group_overlap={grp_overlap[:5]}, "
            f"sha256_overlap={sha_overlap[:5]}"
        )
    return {
        "checkedAnalyzedManifestCount": len(analyzed_manifest_paths),
        "excludedSourceGroupsCount": len(excluded_groups),
        "excludedSha256Count": len(excluded_shas),
        "candidateCasesVerifiedDisjoint": len(candidate_cases),
    }


def _execute_openai_vision_v2_call(
    *,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    prompt_text: str,
    image_bytes: bytes,
    max_completion_tokens: int = DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
    timeout_seconds: float = 45.0,
    transport: Any | None = None,
    api_url: str = "https://api.openai.com/v1/chat/completions",
) -> dict[str, Any]:
    import httpx

    mime = detect_image_mime(image_bytes)
    b64 = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": PILOT_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt_text},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}", "detail": image_detail}},
                ],
            },
        ],
        "response_format": {"type": "json_schema", "json_schema": PILOT_V2_RESPONSE_SCHEMA},
        "temperature": 0.0,
        "max_completion_tokens": max_completion_tokens,
        "store": False,
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout_seconds, transport=transport) as client:
            resp = client.post(api_url, headers=headers, json=payload)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    except httpx.TimeoutException as exc:
        return {
            "http_status": None,
            "terminal_status": "TIMEOUT",
            "retryable": True,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "error": f"timeout:{type(exc).__name__}",
        }
    except httpx.HTTPError as exc:
        return {
            "http_status": None,
            "terminal_status": "ERROR",
            "retryable": True,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "error": f"transport:{type(exc).__name__}",
        }

    req_id = resp.headers.get("x-request-id")
    if resp.status_code != 200:
        return {
            "http_status": resp.status_code,
            "terminal_status": "ERROR",
            "retryable": resp.status_code == 429 or resp.status_code >= 500,
            "latency_ms": latency_ms,
            "openai_request_id": req_id,
            "error": f"http_{resp.status_code}",
        }

    body = resp.json()
    resp_model = body.get("model")
    usage = body.get("usage") or {}
    in_tok = usage.get("prompt_tokens")
    out_tok = usage.get("completion_tokens")
    cached_tok = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0)
    ucost: float | str = "UNKNOWN"
    if isinstance(in_tok, int) and isinstance(out_tok, int):
        ucost = compute_gpt4o_mini_cost_usd(
            prompt_tokens=in_tok,
            completion_tokens=out_tok,
            cached_tokens=int(cached_tok or 0),
        )

    msg = ((body.get("choices") or [{}])[0]).get("message") or {}
    if msg.get("refusal"):
        return {
            "http_status": 200,
            "terminal_status": "ABSTAIN",
            "abstained": True,
            "predicted_label": None,
            "observed_exercise": "refusal",
            "top3": [],
            "decision_kind": "ABSTAIN_UNKNOWN",
            "reason_code": "MODEL_REFUSAL",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    raw_content = (msg.get("content") or "").strip()
    try:
        parsed = json.loads(raw_content)
        decision = parsed["decision"]
        pred_lbl = parsed["predicted_label"]
        observed_ex = str(parsed.get("observed_exercise") or "").strip()
        raw_top3 = parsed.get("top3") or []
    except (ValueError, KeyError, TypeError) as exc:
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "abstained": True,
            "predicted_label": None,
            "observed_exercise": "",
            "top3": [],
            "decision_kind": "INVALID_OUTPUT",
            "reason_code": "INVALID_JSON",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "error": f"json_parse_error:{type(exc).__name__}",
            "retryable": False,
        }

    clean_top3 = [
        {"label": str(item["label"]), "score": float(item["score"])}
        for item in raw_top3[:3]
        if isinstance(item, dict) and "label" in item and "score" in item
    ]

    if decision == "PREDICT":
        if pred_lbl not in CANONICAL_LABEL_SET:
            return {
                "http_status": 200,
                "terminal_status": "INVALID_OUTPUT",
                "abstained": True,
                "predicted_label": None,
                "observed_exercise": observed_ex,
                "top3": clean_top3,
                "decision_kind": "INVALID_OUTPUT",
                "reason_code": "UNKNOWN_LABEL_STRING",
                "latency_ms": latency_ms,
                "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
                "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
                "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
                "usage_cost_usd": ucost,
                "response_model": resp_model,
                "openai_request_id": req_id,
                "error": f"label_not_in_catalog:{pred_lbl!r}",
                "retryable": False,
            }
        return {
            "http_status": 200,
            "terminal_status": "OK",
            "abstained": False,
            "predicted_label": pred_lbl,
            "observed_exercise": observed_ex,
            "top3": clean_top3 or [{"label": pred_lbl, "score": 1.0}],
            "decision_kind": "PREDICT",
            "reason_code": "NONE",
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    if decision in ("ABSTAIN_UNKNOWN", "DEFER_AMBIGUOUS"):
        return {
            "http_status": 200,
            "terminal_status": "ABSTAIN",
            "abstained": True,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "top3": clean_top3,
            "decision_kind": decision,
            "reason_code": decision,
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    return {
        "http_status": 200,
        "terminal_status": "INVALID_OUTPUT",
        "abstained": True,
        "predicted_label": None,
        "observed_exercise": observed_ex,
        "top3": [],
        "decision_kind": "INVALID_OUTPUT",
        "reason_code": "UNKNOWN_DECISION_ENUM",
        "latency_ms": latency_ms,
        "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
        "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
        "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
        "usage_cost_usd": ucost,
        "response_model": resp_model,
        "openai_request_id": req_id,
        "error": f"invalid_decision:{decision!r}",
        "retryable": False,
    }


def _sum_optional_ints(a: int | str, b: int | str) -> int | str:
    if isinstance(a, int) and isinstance(b, int):
        return a + b
    return "UNKNOWN"


def _sum_optional_costs(a: float | str, b: float | str) -> float | str:
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return round(float(a) + float(b), 6)
    return "UNKNOWN"


def _verify_openai_model_checked(*, model_id: str, api_key: str, transport: Any | None = None) -> dict[str, Any]:
    import httpx

    with httpx.Client(timeout=15.0, transport=transport) as client:
        m_resp = client.get(
            f"https://api.openai.com/v1/models/{model_id}",
            headers={"Authorization": f"Bearer {api_key}"},
        )
    if m_resp.status_code != 200:
        raise LiveApiDisabledError(f"OpenAI model check returned HTTP {m_resp.status_code} for {model_id}.")
    model_info = m_resp.json()
    return {"checked": True, "id": model_info.get("id"), "ownedBy": model_info.get("owned_by")}


def _execute_ledgered_v2_live_attempts(
    *,
    case: ManifestCase,
    step_key: str,
    prompt_text: str,
    raw_bytes: bytes,
    dims: tuple[int, int],
    ledger: PersistentBudgetLedger,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    existing: list[dict[str, Any]],
    transport: Any | None = None,
) -> dict[str, Any]:
    w, h = dims
    img_toks = compute_gpt4o_mini_image_tokens(w, h, detail=image_detail)
    reserve_usd = compute_gpt4o_mini_cost_usd(
        prompt_tokens=img_toks + 800,
        completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
    )
    attempts_used = len(existing)
    last: dict[str, Any] = existing[-1] if existing else {}
    while attempts_used < 2:
        ledger.check_pre_call(reserve_usd=reserve_usd)
        res = _execute_openai_vision_v2_call(
            api_key=api_key,
            model_id=model_id,
            image_detail=image_detail,
            prompt_text=prompt_text,
            image_bytes=raw_bytes,
            max_completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
            transport=transport,
        )
        attempts_used += 1
        ucost = res.get("usage_cost_usd", "UNKNOWN")
        cons = float(ucost) if isinstance(ucost, (int, float)) else reserve_usd
        last = {
            "attempt_seq": ledger.total_requests + 1,
            "case_id": case.case_id,
            "arm": step_key,
            "attempt_num": attempts_used,
            "timestamp_utc": datetime.now(UTC).isoformat(),
            "model_id": model_id,
            "response_model": res.get("response_model"),
            "image_detail": image_detail,
            "http_status": res.get("http_status"),
            "terminal_status": res["terminal_status"],
            "abstained": bool(res.get("abstained", True)),
            "predicted_label": res.get("predicted_label"),
            "observed_exercise": res.get("observed_exercise", ""),
            "top3": list(res.get("top3") or []),
            "decision_kind": res.get("decision_kind", "OPERATIONAL_FAILURE"),
            "reason_code": res.get("reason_code", res["terminal_status"]),
            "latency_ms": float(res["latency_ms"]),
            "input_tokens": res.get("input_tokens", "UNKNOWN"),
            "cached_tokens": res.get("cached_tokens", "UNKNOWN"),
            "output_tokens": res.get("output_tokens", "UNKNOWN"),
            "usage_cost_usd": ucost,
            "conservative_charge_usd": round(cons, 8),
            "openai_request_id": res.get("openai_request_id"),
            "error": res.get("error"),
        }
        ledger.record_attempt(last)
        if last["terminal_status"] in ("OK", "ABSTAIN", "INVALID_OUTPUT") or not res.get("retryable"):
            break
    return last


def run_p2_dev_experiment(
    *,
    manifest_path: Path,
    images_root: Path,
    replay_predictions_path: Path,
    output_dir: Path,
    run_id: str,
    analyzed_manifest_paths: list[Path] | None = None,
    model_id: str = GPT4O_MINI_PINNED_MODEL,
    image_detail: Literal["low", "high"] = "high",
    max_budget_usd: float = 1.25,
    max_requests: int = 259,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    reuse_stage1_as_a_v2: bool = False,
    allow_live_api: bool = False,
    offline_mock_mode: bool = False,
    mock_stage1_overrides: dict[str, dict[str, Any]] | None = None,
    mock_stage2_overrides: dict[str, dict[str, Any]] | None = None,
    resume: bool = False,
    skip_model_check: bool = False,
    transport: Any | None = None,
    bootstrap_seed: int = 20261202,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    """Run paired A-v2 vs B vs two-stage P2 (save Stage-1 before classifier, Reconcile on disagreement).

    - Live API is OFF by default; offline_mock_mode=True runs deterministic mock A-v2 & P2 (never D-v1)
      solely to verify two-stage persistence, routing, and total Stage-1+Stage-2 cost/latency accounting.
    """
    if not offline_mock_mode and not allow_live_api:
        raise LiveApiDisabledError("Live P2 dev experiment is disabled by default; pass allow_live_api=True after budget approval.")
    if not offline_mock_mode and max_budget_usd <= 0.0:
        raise ValueError("max_budget_usd must be positive.")

    meta, cases = load_manifest(manifest_path, split_filter="dev", allow_holdout=False)
    disjoint_info: dict[str, Any] = {"checked": False}
    if analyzed_manifest_paths:
        raw_cases = [asdict(c) for c in cases]
        disjoint_info = assert_manifest_disjoint_from_analyzed(raw_cases, analyzed_manifest_paths)

    arm_b_replay = ReplayLookupArmB(replay_predictions_path, expected_model_sha256=expected_model_sha256)
    case_bytes: dict[str, bytes] = {}
    case_dims: dict[str, tuple[int, int]] = {}
    b_records: list[PredictionRecord] = []
    b_by_id: dict[str, PredictionRecord] = {}

    for c in cases:
        raw_bytes = _resolve_image_bytes(c, images_root)
        case_bytes[c.case_id] = raw_bytes
        case_dims[c.case_id] = read_jpeg_png_dimensions(raw_bytes)
        b_rec = arm_b_replay.evaluate_case(c, raw_bytes)
        b_records.append(b_rec)
        b_by_id[c.case_id] = b_rec

    api_key = "" if offline_mock_mode else _resolve_openai_api_key()
    model_check: dict[str, Any] = {"checked": False}
    if not offline_mock_mode and not skip_model_check:
        model_check = _verify_openai_model_checked(model_id=model_id, api_key=api_key, transport=transport)

    run_dir = output_dir / run_id
    ledger = PersistentBudgetLedger.load_or_create(
        run_dir=run_dir,
        max_requests=max_requests,
        max_budget_usd=max_budget_usd,
        model_id="mock-p2-offline" if offline_mock_mode else model_id,
        image_detail=image_detail,
        resume=resume,
    )

    def _run_llm_v2_step(
        case: ManifestCase,
        step_key: Literal["A-v2", "P2-stage1", "P2-stage2"],
        prompt_text: str,
        prompt_ver: str,
        b_rec_for_guard: PredictionRecord | None = None,
    ) -> PredictionRecord:
        raw_bytes = case_bytes[case.case_id]
        if step_key in ("A-v2", "P2-stage1"):
            guard_payload = {
                "case_id": case.case_id,
                "image_sha256": case.image_sha256,
                "prompt_version": prompt_ver,
                "prompt": prompt_text,
            }
            assert_no_arm_a_leakage(guard_payload, case, b_record=b_rec_for_guard)
        else:
            guard_payload = {
                "case_id": case.case_id,
                "image_sha256": case.image_sha256,
                "prompt_version": prompt_ver,
                "prompt": prompt_text,
            }
            assert_no_arm_d_leakage(guard_payload, case)

        existing = ledger.attempts_by_key.get((case.case_id, step_key), [])
        if existing and existing[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"):
            last = existing[-1]
        elif offline_mock_mode:
            t0 = time.perf_counter()
            ov_map = (mock_stage2_overrides or {}) if step_key == "P2-stage2" else (mock_stage1_overrides or {})
            ov = ov_map.get(case.case_id)
            if ov is not None:
                st: AttemptStatus = ov.get("status", "OK")
                abst = bool(ov.get("abstained", st != "OK"))
                pred = ov.get("predicted_label")
                dk = str(ov.get("decision_kind") or ("PREDICT" if not abst else "ABSTAIN_UNKNOWN"))
                rc = str(ov.get("reason_code") or ("NONE" if not abst else dk))
                obs_ex = str(ov.get("observed_exercise") or (pred or "unknown"))
                top3 = list(ov.get("top3") or ([] if pred is None else [{"label": pred, "score": 0.85}]))
            elif step_key == "P2-stage2":
                # Deterministic mock Stage-2: respects OOC boundaries cleanly in offline tests
                if case.evaluability == "OUT_OF_CATALOG":
                    st, abst, pred, dk, rc = "ABSTAIN", True, None, "ABSTAIN_UNKNOWN", "MOCK_RECONCILE_OOC"
                    obs_ex, top3 = str(case.ground_truth).split(":", 1)[-1], []
                elif case.evaluability in ("AMBIGUOUS", "UNREADABLE"):
                    st, abst, pred, dk, rc = "ABSTAIN", True, None, "DEFER_AMBIGUOUS", "MOCK_RECONCILE_AMBIG"
                    obs_ex, top3 = "ambiguous", []
                else:
                    st, abst, pred, dk, rc = "OK", False, case.ground_truth, "PREDICT", "NONE"
                    obs_ex = str(case.ground_truth)
                    top3 = [{"label": obs_ex, "score": 0.88}]
            else:
                digest = int(hashlib.sha256(f"{step_key}:{case.image_sha256}".encode()).hexdigest()[:8], 16)
                if case.evaluability == "OUT_OF_CATALOG":
                    st, abst, pred, dk, rc = "ABSTAIN", True, None, "ABSTAIN_UNKNOWN", "MOCK_STAGE1_OOC"
                    obs_ex, top3 = str(case.ground_truth).split(":", 1)[-1], []
                else:
                    lbl = CANONICAL_LABELS_22[digest % len(CANONICAL_LABELS_22)]
                    st, abst, pred, dk, rc = "OK", False, lbl, "PREDICT", "NONE"
                    obs_ex, top3 = lbl, [{"label": lbl, "score": 0.72}]
            lat = round((time.perf_counter() - t0) * 1000.0 + 0.1, 3)
            last = {
                "attempt_seq": ledger.total_requests + 1,
                "case_id": case.case_id,
                "arm": step_key,
                "attempt_num": 1,
                "timestamp_utc": datetime.now(UTC).isoformat(),
                "model_id": "mock-p2-offline",
                "response_model": "mock-p2-offline",
                "image_detail": image_detail,
                "http_status": None,
                "terminal_status": st,
                "abstained": abst,
                "predicted_label": pred,
                "observed_exercise": obs_ex,
                "top3": top3,
                "decision_kind": dk,
                "reason_code": rc,
                "latency_ms": lat,
                "input_tokens": 0,
                "output_tokens": 0,
                "usage_cost_usd": "UNKNOWN",
                "conservative_charge_usd": 0.0,
                "error": None,
            }
            ledger.record_attempt(last)
        else:
            last = _execute_ledgered_v2_live_attempts(
                case=case,
                step_key=step_key,
                prompt_text=prompt_text,
                raw_bytes=raw_bytes,
                dims=case_dims[case.case_id],
                ledger=ledger,
                api_key=api_key,
                model_id=model_id,
                image_detail=image_detail,
                existing=existing,
                transport=transport,
            )

        return PredictionRecord(
            case_id=case.case_id,
            arm="A" if step_key == "A-v2" else "D",
            split=case.split,
            source_group=case.source_group,
            evaluability=case.evaluability,
            ground_truth=case.ground_truth,
            slice_tags=case.slice_tags,
            status=last["terminal_status"],
            abstained=bool(last.get("abstained", True)),
            predicted_label=last.get("predicted_label"),
            top3=list(last.get("top3") or []),
            decision_kind=str(last.get("decision_kind", "OPERATIONAL_FAILURE")),
            reason_code=str(last.get("reason_code", last["terminal_status"])),
            latency_ms=float(last["latency_ms"]),
            input_tokens=last.get("input_tokens", "UNKNOWN"),
            output_tokens=last.get("output_tokens", "UNKNOWN"),
            estimated_cost_usd=last.get("usage_cost_usd", "UNKNOWN"),
            model_id=str(last.get("response_model") or last["model_id"]),
            prompt_version=prompt_ver,
            error=last.get("error"),
            raw_metadata={
                "stepKey": step_key,
                "taxonomyVersion": TAXONOMY_V2_VERSION,
                "observedExercise": last.get("observed_exercise", ""),
            },
        )

    a_v2_records: list[PredictionRecord] = []
    p2_stage1_records: list[PredictionRecord] = []
    p2_stage2_records: list[PredictionRecord] = []
    p2_final_records: list[PredictionRecord] = []

    a_v2_prompt = build_arm_a_v2_prompt()
    reconcile_skipped_count = 0
    reconcile_called_count = 0
    stage2_fixed_stage1 = 0
    stage2_broke_stage1 = 0

    for c in cases:
        b_rec = b_by_id[c.case_id]
        # 1. Stage 1 / Baseline A-v2 (never sees B)
        if reuse_stage1_as_a_v2:
            s1_rec = _run_llm_v2_step(c, "P2-stage1", a_v2_prompt, "p2-stage1-v2", b_rec_for_guard=b_rec)
            a_rec = PredictionRecord(
                case_id=s1_rec.case_id,
                arm="A",
                split=s1_rec.split,
                source_group=s1_rec.source_group,
                evaluability=s1_rec.evaluability,
                ground_truth=s1_rec.ground_truth,
                slice_tags=s1_rec.slice_tags,
                status=s1_rec.status,
                abstained=s1_rec.abstained,
                predicted_label=s1_rec.predicted_label,
                top3=s1_rec.top3,
                decision_kind=s1_rec.decision_kind,
                reason_code=s1_rec.reason_code,
                latency_ms=s1_rec.latency_ms,
                input_tokens=s1_rec.input_tokens,
                output_tokens=s1_rec.output_tokens,
                estimated_cost_usd=s1_rec.estimated_cost_usd,
                model_id=s1_rec.model_id,
                prompt_version="arm-a-v2",
                error=s1_rec.error,
                raw_metadata={
                    **s1_rec.raw_metadata,
                    "stepKey": "A-v2-shared-stage1",
                    "sharedStage1Output": True,
                },
            )
        else:
            a_rec = _run_llm_v2_step(c, "A-v2", a_v2_prompt, "arm-a-v2", b_rec_for_guard=b_rec)
            s1_rec = _run_llm_v2_step(c, "P2-stage1", a_v2_prompt, "p2-stage1-v2", b_rec_for_guard=b_rec)
        a_v2_records.append(a_rec)
        p2_stage1_records.append(s1_rec)

        # 3. P2 Consensus check -> skip Reconcile ONLY if Stage 1 == B.top1; else call Stage 2 Reconcile
        consensus = _is_valid_prediction(s1_rec) and _is_valid_prediction(b_rec) and s1_rec.predicted_label == b_rec.predicted_label
        if consensus:
            reconcile_skipped_count += 1
            final_rec = PredictionRecord(
                case_id=c.case_id,
                arm="D",
                split=c.split,
                source_group=c.source_group,
                evaluability=c.evaluability,
                ground_truth=c.ground_truth,
                slice_tags=c.slice_tags,
                status=s1_rec.status,
                abstained=s1_rec.abstained,
                predicted_label=s1_rec.predicted_label,
                top3=s1_rec.top3,
                decision_kind=s1_rec.decision_kind,
                reason_code="P2_CONSENSUS_STAGE1_EQ_B_SKIP_RECONCILE",
                latency_ms=round(s1_rec.latency_ms + b_rec.latency_ms, 3),
                input_tokens=s1_rec.input_tokens,
                output_tokens=s1_rec.output_tokens,
                estimated_cost_usd=s1_rec.estimated_cost_usd,
                model_id=s1_rec.model_id,
                prompt_version="p2-two-stage-v2",
                error=s1_rec.error,
                raw_metadata={
                    "taxonomyVersion": TAXONOMY_V2_VERSION,
                    "stage1Decision": s1_rec.decision_kind,
                    "stage1Predicted": s1_rec.predicted_label,
                    "stage1ObservedExercise": s1_rec.raw_metadata.get("observedExercise", ""),
                    "reconcileCalled": False,
                    "stage1CostUsd": s1_rec.estimated_cost_usd,
                    "stage2CostUsd": 0.0,
                },
            )
        else:
            reconcile_called_count += 1
            s2_prompt = build_p2_reconcile_prompt(s1_rec, b_rec)
            s2_rec = _run_llm_v2_step(c, "P2-stage2", s2_prompt, "p2-reconcile-v2")
            p2_stage2_records.append(s2_rec)
            if c.evaluability == "KNOWN_IN_CATALOG":
                s1_ok = _is_valid_prediction(s1_rec) and s1_rec.predicted_label == c.ground_truth
                s2_ok = _is_valid_prediction(s2_rec) and s2_rec.predicted_label == c.ground_truth
                if not s1_ok and s2_ok:
                    stage2_fixed_stage1 += 1
                elif s1_ok and not s2_ok:
                    stage2_broke_stage1 += 1

            total_in = _sum_optional_ints(s1_rec.input_tokens, s2_rec.input_tokens)
            total_out = _sum_optional_ints(s1_rec.output_tokens, s2_rec.output_tokens)
            total_cost = _sum_optional_costs(s1_rec.estimated_cost_usd, s2_rec.estimated_cost_usd)
            final_rec = PredictionRecord(
                case_id=c.case_id,
                arm="D",
                split=c.split,
                source_group=c.source_group,
                evaluability=c.evaluability,
                ground_truth=c.ground_truth,
                slice_tags=c.slice_tags,
                status=s2_rec.status,
                abstained=s2_rec.abstained,
                predicted_label=s2_rec.predicted_label,
                top3=s2_rec.top3,
                decision_kind=s2_rec.decision_kind,
                reason_code=s2_rec.reason_code,
                latency_ms=round(s1_rec.latency_ms + b_rec.latency_ms + s2_rec.latency_ms, 3),
                input_tokens=total_in,
                output_tokens=total_out,
                estimated_cost_usd=total_cost,
                model_id=s2_rec.model_id,
                prompt_version="p2-two-stage-v2",
                error=s2_rec.error,
                raw_metadata={
                    "taxonomyVersion": TAXONOMY_V2_VERSION,
                    "stage1Decision": s1_rec.decision_kind,
                    "stage1Predicted": s1_rec.predicted_label,
                    "stage1ObservedExercise": s1_rec.raw_metadata.get("observedExercise", ""),
                    "reconcileCalled": True,
                    "stage1LatencyMs": s1_rec.latency_ms,
                    "stage2LatencyMs": s2_rec.latency_ms,
                    "stage1CostUsd": s1_rec.estimated_cost_usd,
                    "stage2CostUsd": s2_rec.estimated_cost_usd,
                },
            )
        p2_final_records.append(final_rec)

    a_v2_metrics = compute_arm_metrics(a_v2_records)
    b_metrics = compute_arm_metrics(b_records)
    p2_stage1_metrics = compute_arm_metrics(p2_stage1_records)
    p2_final_metrics = compute_arm_metrics(p2_final_records)

    a_cost = a_v2_metrics["operational"]["total_estimated_cost_usd"]
    p2_s1_cost = p2_stage1_metrics["operational"]["total_estimated_cost_usd"]
    p2_s2_cost = (
        compute_arm_metrics(p2_stage2_records)["operational"]["total_estimated_cost_usd"]
        if p2_stage2_records
        else 0.0
    )
    p2_total_cost = p2_final_metrics["operational"]["total_estimated_cost_usd"]

    paired = {
        "B_vs_A_v2": compute_paired_comparison(
            a_v2_records, b_records, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations
        ),
        "P2_vs_A_v2": compute_paired_comparison(
            a_v2_records, p2_final_records, bootstrap_seed=bootstrap_seed, bootstrap_iterations=bootstrap_iterations
        ),
    }

    run_dir.mkdir(parents=True, exist_ok=True)
    _atomic_write_text(
        run_dir / "p2_stage1_predictions.jsonl",
        "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in p2_stage1_records),
    )
    _atomic_write_text(
        run_dir / "p2_stage2_predictions.jsonl",
        "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in p2_stage2_records),
    )
    _atomic_write_text(
        run_dir / "predictions.jsonl",
        "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in (b_records + a_v2_records + p2_final_records)),
    )

    p2_total_llm_calls = len(p2_stage1_records) + reconcile_called_count
    extra_a_calls = 0 if reuse_stage1_as_a_v2 else len(a_v2_records)
    experiment_actual_calls = p2_total_llm_calls + extra_a_calls
    experiment_actual_cost = p2_total_cost if reuse_stage1_as_a_v2 else _sum_optional_costs(p2_total_cost, a_cost)

    p2_cost_summary = {
        "protocol_mode": "SHARED_STAGE1_AS_A_V2" if reuse_stage1_as_a_v2 else "INDEPENDENT_A_V2_AND_STAGE1",
        "reuse_stage1_as_a_v2": bool(reuse_stage1_as_a_v2),
        "a_v2_calls": len(a_v2_records),
        "baseline_a_v2_calls": len(a_v2_records),
        "a_v2_total_cost_usd": a_cost,
        "baseline_a_v2_cost_usd": a_cost,
        "shared_stage1_call_deduplicated_count": len(p2_stage1_records) if reuse_stage1_as_a_v2 else 0,
        "extra_a_v2_calls_beyond_p2": extra_a_calls,
        "p2_stage1_calls": len(p2_stage1_records),
        "p2_stage2_reconcile_called": reconcile_called_count,
        "p2_stage2_reconcile_skipped_consensus": reconcile_skipped_count,
        "p2_total_llm_calls": p2_total_llm_calls,
        "p2_stage1_cost_usd": p2_s1_cost,
        "p2_stage2_cost_usd": p2_s2_cost,
        "p2_incremental_cost_over_baseline_usd": p2_s2_cost,
        "p2_total_cost_usd": p2_total_cost,
        "experiment_total_actual_llm_calls": experiment_actual_calls,
        "experiment_total_actual_cost_usd": experiment_actual_cost,
        "reconcile_skip_does_not_make_p2_cheaper_than_a_only": True,
        "stage2_fixed_stage1_known_count": stage2_fixed_stage1,
        "stage2_broke_stage1_known_count": stage2_broke_stage1,
    }
    summary = {
        "run_id": run_id,
        "experiment_kind": "P2_TWO_STAGE_DEV_OFFLINE_DRYRUN" if offline_mock_mode else "P2_TWO_STAGE_DEV_LIVE",
        "protocol_mode": p2_cost_summary["protocol_mode"],
        "reuse_stage1_as_a_v2": bool(reuse_stage1_as_a_v2),
        "fixture_kind": meta.get("fixtureKind", "DEV_EXPERIMENT"),
        "taxonomy_version": TAXONOMY_V2_VERSION,
        "live_api_enabled": not offline_mock_mode,
        "case_count": len(cases),
        "disjointness_check": disjoint_info,
        "arms": {"B": b_metrics, "A-v2": a_v2_metrics, "P2-stage1": p2_stage1_metrics, "P2": p2_final_metrics},
        "paired_vs_a_v2": paired,
        "p2_two_stage_cost_and_routing": p2_cost_summary,
    }
    _atomic_write_json(run_dir / "summary.json", summary)
    _atomic_write_json(
        run_dir / "run-manifest.json",
        {
            "runId": run_id,
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "gitHead": _try_git_head(),
            "manifestPath": _safe_manifest_label(manifest_path),
            "manifestSha256": sha256_hex(manifest_path.read_bytes()),
            "taxonomyVersion": TAXONOMY_V2_VERSION,
            "protocolMode": p2_cost_summary["protocol_mode"],
            "reuseStage1AsAv2": bool(reuse_stage1_as_a_v2),
            "taxonomySha256": sha256_hex(json.dumps(EXERCISE_TAXONOMY_V2, sort_keys=True, ensure_ascii=False).encode("utf-8")),
            "promptAv2Sha256": sha256_hex(a_v2_prompt.encode("utf-8")),
            "promptP2Stage1Sha256": sha256_hex(a_v2_prompt.encode("utf-8")),
            "promptP2ReconcileTemplateSha256": sha256_hex(build_p2_reconcile_template().encode("utf-8")),
            "responseSchemaV2Sha256": sha256_hex(json.dumps(PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")),
            "liveApiEnabled": not offline_mock_mode,
            "modelId": "mock-p2-offline" if offline_mock_mode else model_id,
            "modelCheck": model_check,
            "imageDetail": image_detail,
            "disjointnessCheck": disjoint_info,
            "budget": {
                "maxBudgetUsd": max_budget_usd,
                "maxRequests": max_requests,
                "totalRequestsMade": ledger.total_requests,
                "measuredUsageCostUsd": round(ledger.measured_usage_cost_usd, 6),
            },
        },
    )
    return {"run_dir": str(run_dir), "summary": summary}


UNSEEN_TRAIN_HOLDASIDE_QUOTAS: dict[str, int] = {
    "plank": 15,
    "squat": 15,
    "OUT_OF_CATALOG:side_plank": 15,
    "OUT_OF_CATALOG:child_pose": 10,
    "OUT_OF_CATALOG:cobra_pose": 10,
    "OUT_OF_CATALOG:superman": 10,
}


def prepare_p2_dev_experiment_artifacts(
    *,
    coco_root: Path,
    dev_manifest_path: Path,
    dev_predictions_path: Path,
    analyzed_manifest_paths: list[Path],
    out_dir: Path,
    sheets_dir: Path | None = None,
    sampling_seed: str = "p2-unseen-train-20261202-v1",
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Prepare frozen P2 taxonomy v2, protocol, unseen-by-LLM disjoint dev candidate, and standalone budgets."""
    train_dir = coco_root.resolve() / "train"
    if not train_dir.is_dir():
        raise FileNotFoundError(f"Missing train/ directory under COCO root: {train_dir}")

    dev_manifest = json.loads(dev_manifest_path.read_text(encoding="utf-8"))
    if dev_manifest.get("scope") != "TRAIN_SPLIT_ONLY":
        raise ManifestValidationError(f"Expected TRAIN_SPLIT_ONLY scope, got {dev_manifest.get('scope')!r}")

    excluded_groups: set[str] = set()
    excluded_shas: set[str] = set()
    for m_path in analyzed_manifest_paths:
        raw = json.loads(m_path.read_text(encoding="utf-8"))
        for entry in raw.get("cases") or raw.get("groups") or []:
            if entry.get("source_group"):
                excluded_groups.add(str(entry["source_group"]).strip())
            if entry.get("image_sha256"):
                excluded_shas.add(str(entry["image_sha256"]).strip().lower())

    remaining_clean = [
        row for row in (dev_manifest.get("cases") or [])
        if row.get("is_group_representative", False)
        and row.get("review_status") == "PROVISIONAL_SINGLE_REVIEWER"
        and str(row["source_group"]) not in excluded_groups
        and str(row["image_sha256"]).lower() not in excluded_shas
    ]
    pilot_cases, selected_meta_rows, _, pool_counts = select_external_dev_pilot_cases(
        remaining_clean,
        class_quotas=UNSEEN_TRAIN_HOLDASIDE_QUOTAS,
        sampling_seed=sampling_seed,
    )
    for c in pilot_cases:
        c["case_id"] = c["case_id"].replace("extdev-", "p2dev-")
    for r in selected_meta_rows:
        r["case_id"] = r["case_id"].replace("extdev-", "p2dev-")

    _ = validate_manifest_cases(pilot_cases)
    disjoint_check = assert_manifest_disjoint_from_analyzed(pilot_cases, analyzed_manifest_paths)

    dims_by_case: dict[str, tuple[int, int]] = {}
    for case in pilot_cases:
        img_path = (train_dir / case["protected_uri"]).resolve()
        if train_dir not in img_path.parents or not img_path.is_file():
            raise FileNotFoundError(f"Image missing or escapes train/: {case['protected_uri']}")
        raw = img_path.read_bytes()
        if sha256_hex(raw) != case["image_sha256"]:
            raise ManifestValidationError(f"SHA mismatch on disk for {case['case_id']}")
        dims_by_case[case["case_id"]] = read_jpeg_png_dimensions(raw)

    preds_by_sha: dict[str, dict[str, Any]] = {}
    for line in dev_predictions_path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rec = json.loads(line)
            if str(rec.get("modelSha256") or "").lower() != expected_model_sha256.lower():
                raise ManifestValidationError("Audit modelSha256 mismatch.")
            preds_by_sha[str(rec["image_sha256"]).lower()] = rec

    replay_lines: list[str] = []
    for case in pilot_cases:
        sha = case["image_sha256"].lower()
        pred_row = preds_by_sha[sha]
        top3 = [{"label": str(it["label"]), "score": float(it["score"])} for it in pred_row["top3"][:3]]
        replay_lines.append(json.dumps({
            "case_id": case["protected_uri"],
            "arm": "B",
            "split": "dev",
            "source_group": case["source_group"],
            "evaluability": case["evaluability"],
            "ground_truth": case["ground_truth"],
            "slice_tags": case["slice_tags"],
            "status": "OK",
            "abstained": False,
            "predicted_label": top3[0]["label"],
            "top3": top3,
            "decision_kind": "PREDICT",
            "reason_code": "NONE",
            "latency_ms": 21.922,
            "input_tokens": 0,
            "output_tokens": 0,
            "estimated_cost_usd": 0.0,
            "model_id": "IMAGE-001",
            "prompt_version": "classifier-closed-22-replay",
            "error": None,
            "raw_metadata": {
                "reusedFromAudit": True,
                "modelSha256": expected_model_sha256,
                "scoreType": str(pred_row.get("scoreType") or "uncalibrated_softmax"),
                "imageSha256": sha,
            },
        }, ensure_ascii=False))

    out_dir.mkdir(parents=True, exist_ok=True)
    taxonomy_path = out_dir / "taxonomy-v2.json"
    unseen_manifest_path = out_dir / "unseen-train-holdaside-75-manifest.json"
    replay_path = out_dir / "arm-b-replay-75.jsonl"

    _atomic_write_json(taxonomy_path, EXERCISE_TAXONOMY_V2)
    _atomic_write_json(unseen_manifest_path, {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "fixtureKind": "PROVISIONAL_UNSEEN_BY_LLM_TRAIN_HOLDASIDE",
        "scope": "TRAIN_SPLIT_ONLY (valid and test UNOPENED)",
        "taxonomyVersion": TAXONOMY_V2_VERSION,
        "provisionalLabelStatus": "PROVISIONAL_SINGLE_REVIEWER_AWAITING_USER_CONFIRMATION",
        "disjointnessCheck": disjoint_check,
        "note": "Disjoint source_group and sha256 from all 70 v2-reviewed, 47 excluded, and 66 internal-pilot cases; covers only 2/22 known classes (plank, squat) + 4 OOC.",
        "classQuotasAndPools": pool_counts,
        "cases": pilot_cases,
    })
    _atomic_write_text(replay_path, "\n".join(replay_lines) + "\n")

    # Blind review checklist + optional paged sheets outside repo
    review_rows = sorted(selected_meta_rows, key=lambda r: (0 if r["evaluability"] == "KNOWN_IN_CATALOG" else 1, r["provisional_label"], r["source_group"]))
    for i_r, r in enumerate(review_rows, start=1):
        r["sheet_index"] = i_r
    with (out_dir / "review-checklist-75.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["sheet_index", "case_id", "source_group", "base_prefix", "source_label", "provisional_label", "evaluability", "review_status", "image_sha256", "user_decision", "user_confirmed_label", "user_confirmed_evaluability", "reviewer2_note"], extrasaction="ignore")
        w.writeheader()
        for r in review_rows:
            w.writerow({**r, "user_decision": "", "user_confirmed_label": "", "user_confirmed_evaluability": "", "reviewer2_note": ""})

    if sheets_dir is not None:
        _render_extdev_contact_sheet(
            items=review_rows,
            train_dir=train_dir,
            title=f"Unseen-by-LLM Hold-Aside Candidate ({len(review_rows)} disjoint source_groups; train/ only; NO IMAGE-001 preds)",
            out_path=sheets_dir / "contact-sheet-p2-unseen-75.png",
            line1_fn=lambda _i, it: f"[#{it['sheet_index']:02d}] {it['case_id']} {it['source_group'].replace('fitcoco_src_', 'sg')}",
            line2_fn=lambda _i, it: f"{it['source_label']} -> {it['provisional_label'].split(':', 1)[-1]}",
        )

    # New multi-source 22-class collection specification (N=280)
    collection_spec = {
        "specVersion": "new-multi-source-dev-v2",
        "purpose": "Expand beyond 2/22 classes and Roboflow 640x640 stretch before production threshold or holdout freeze",
        "targetTotalImages": 280,
        "knownTarget": {"classes": 22, "perClass": 10, "total": 220, "requirements": ["natural phone aspect ratios (non-stretched)", "barbell + bodyweight squat", "multi-angle plank (front/45deg/side-view prone)", "explicit consent_reference", "independent dual-specialist labels"]},
        "unknownAndAmbiguousTarget": {
            "total": 60,
            "breakdown": {
                "OUT_OF_CATALOG:side_plank_multi_angle": 15,
                "OUT_OF_CATALOG:gym_near_variants": 25,
                "AMBIGUOUS_OR_UNREADABLE": 20,
            },
            "gymNearVariantExamples": ["dumbbell fly", "cable fly", "lunges", "bulgarian split squat", "leg press", "kettlebell swing", "glute bridge", "seated cable row", "bicycle crunch", "bent-over dumbbell row"],
        },
        "hardExclusionConstraint": "Disjoint source_group and image_sha256 from fitness.v1i.coco AND IMAGE-001_test_set.",
    }
    _atomic_write_json(out_dir / "new-multi-source-dev-collection-spec.json", collection_spec)

    frozen_hashes = {
        "taxonomySha256": sha256_hex(taxonomy_path.read_bytes()),
        "unseenManifest75Sha256": sha256_hex(unseen_manifest_path.read_bytes()),
        "armBReplay75Sha256": sha256_hex(replay_path.read_bytes()),
        "promptAv2Sha256": sha256_hex(build_arm_a_v2_prompt().encode("utf-8")),
        "promptP2Stage1Sha256": sha256_hex(build_arm_a_v2_prompt().encode("utf-8")),
        "promptP2ReconcileTemplateSha256": sha256_hex(build_p2_reconcile_template().encode("utf-8")),
        "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
        "responseSchemaV2Sha256": sha256_hex(json.dumps(PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")),
        "bundleModelSha256": expected_model_sha256,
    }
    budget_proposal = {
        "proposalStatus": "FROZEN_P2_DEV_EXPERIMENT_AWAITING_APPROVAL_NO_PAID_CALLS_MADE",
        "budgetInheritancePolicy": "NONE_SEPARATE_BUDGET_REQUIRED (no inheritance from internal-pilot or external-dev-v2-reviewed)",
        "model": GPT4O_MINI_PINNED_MODEL,
        "modelDeprecationNotice": "Deprecated Oct 14, 2026; shutdown scheduled Jan 14, 2027 (verify/pin replacement if preferred before run)",
        "costAccountingRule": "P2 total cost = P2-Stage1 (100% of cases) + P2-Stage2 (disagreements); skipping Reconcile saves vs 2N Stage1+2, NEVER below A-v2 alone.",
        "cohort1UnseenTrain75": _estimate_p2_cohort_budget(len(pilot_cases), 640, 640),
        "cohort2ExpandedMultiSource280Estimate": _estimate_p2_cohort_budget(280, 640, 640),
    }
    frozen_config = {
        "schemaVersion": "exercise-image-p2-experiment-freeze-v1",
        "freezeStatus": "FROZEN_BEFORE_LIVE_RUN_NO_PAID_CALLS_MADE",
        "frozenAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "taxonomyVersion": TAXONOMY_V2_VERSION,
        "arms": {
            "A-v2": {"role": "Independent Vision Baseline (taxonomy v2)", "promptVersion": "arm-a-v2", "promptTemplate": build_arm_a_v2_prompt()},
            "B": {"role": "IMAGE-001 (top1_argmax, 0 LLM calls)", "modelSha256": expected_model_sha256},
            "P2": {
                "role": "Two-Stage Independent-First (Stage 1 = arm-a-v2 saved before classifier) + Guarded Reconcile (Stage 2 on Stage1 != B.top1)",
                "stage1PromptVersion": "p2-stage1-v2",
                "stage2PromptVersion": "p2-reconcile-v2",
                "stage2Template": build_p2_reconcile_template(),
                "neverSimulatedByDv1": True,
            },
        },
        "sharedModelParams": {
            "modelId": GPT4O_MINI_PINNED_MODEL,
            "imageDetail": "high",
            "temperature": 0.0,
            "maxCompletionTokens": DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
            "responseSchema": PILOT_V2_RESPONSE_SCHEMA,
        },
        "frozenHashes": frozen_hashes,
        "disjointnessCheck": disjoint_check,
        "budgetProposal": budget_proposal,
    }
    _atomic_write_json(out_dir / "frozen-config.json", frozen_config)
    _atomic_write_json(out_dir / "p2-budget-proposal.json", budget_proposal)

    c1 = budget_proposal["cohort1UnseenTrain75"]
    c2 = budget_proposal["cohort2ExpandedMultiSource280Estimate"]
    prop_md = "\n".join([
        "# Đề Xuất & Đóng Băng Thí Nghiệm Dev Tiếp Theo (`A-v2` vs `B` vs `P2` Hai Bước)",
        "",
        "> **Trạng thái:** `FROZEN_P2_DEV_EXPERIMENT_AWAITING_APPROVAL_NO_PAID_CALLS_MADE`  ",
        "> **Chính sách ngân sách:** `NONE_SEPARATE_BUDGET_REQUIRED` (xin cấp ngân sách riêng, **không** kế thừa pilot trước).  ",
        "> **Lưu ý chi phí:** `P2` luôn chạy `Stage 1` (`1×N` call như `A-v2`) cộng `Stage 2 Reconcile` cho các ca bất đồng (`0..N` call); do đó **số lần bỏ qua Reconcile KHÔNG làm `P2` rẻ hơn `A-only`**, mà chỉ giảm so với chạy `Stage 2` cho 100% ảnh.",
        "",
        "## 1. Thiết kế cân bằng `A-v2` vs `P2` (cùng Taxonomy v2, model, schema & ảnh)",
        "",
        f"- **Taxonomy dùng chung:** `{TAXONOMY_V2_VERSION}` (SHA-256 `{frozen_hashes['taxonomySha256']}`), phân định rõ phần **đã xác nhận trên 70 ca `v2-reviewed`** (`plank` prone ≠ `side_plank`, `squat` gồm bodyweight, 4 OOC thảm) và phần **quy ước đề xuất dev** cho 20 lớp còn lại.",
        "- **Nhánh `A-v2`:** LLM Vision độc lập dùng `arm-a-v2` + `PILOT_V2_RESPONSE_SCHEMA` (`PREDICT` / `ABSTAIN_UNKNOWN` / `DEFER_AMBIGUOUS`, `observed_exercise`).",
        "- **Nhánh `B`:** `IMAGE-001` (`top1_argmax`, 0 LLM call).",
        "- **Nhánh `P2` (2 bước thực sự — không giả lập bằng `D-v1`):**",
        "  1. **Bước 1 (`p2-stage1-v2`):** Chạy và lưu dự đoán độc lập `stage1` **trước khi xem `IMAGE-001`** (cùng `arm-a-v2` prompt/schema).",
        "  2. **Bước 2 (`p2-reconcile-v2`):** Nếu `stage1 == B.top1` → đồng thuận, bỏ qua Bước 2. Nếu bất đồng (`ABSTAIN_UNKNOWN`, `DEFER_AMBIGUOUS`, hoặc `stage1 != B.top1`) → gửi ảnh + `stage1` (`decision`, `predicted_label`, `observed_exercise`) + `B.top3` + cảnh báo closed-set, giữ toàn quyền `UNKNOWN`/`ASK` hoặc chọn ngoài Top-3.",
        "  3. **Hạch toán chi phí/độ trễ:** cộng gộp `Stage 1 + Stage 2` (kể cả mọi retry) và đối chiếu trực tiếp với `A-v2`.",
        "",
        "## 2. Hash đóng băng (`frozen-config.json`)",
        "",
        "| Thành phần | SHA-256 |",
        "|---|---|",
        f"| `taxonomy-v2.json` (`{TAXONOMY_V2_VERSION}`) | `{frozen_hashes['taxonomySha256']}` |",
        f"| `unseen-train-holdaside-75-manifest.json` (`75` ca disjoint) | `{frozen_hashes['unseenManifest75Sha256']}` |",
        f"| `arm-b-replay-75.jsonl` | `{frozen_hashes['armBReplay75Sha256']}` |",
        f"| `prompt_a_v2` = `prompt_p2_stage1` | `{frozen_hashes['promptAv2Sha256']}` |",
        f"| `prompt_p2_reconcile_template` | `{frozen_hashes['promptP2ReconcileTemplateSha256']}` |",
        f"| `response_schema_v2` | `{frozen_hashes['responseSchemaV2Sha256']}` |",
        f"| `IMAGE-001` model weights | `{frozen_hashes['bundleModelSha256']}` |",
        "",
        "## 3. Dự toán ngân sách riêng & Tập kiểm chứng đề xuất",
        "",
        "| Phương án tập dev | Cỡ mẫu | Request (`min–max` / trần retry) | `detail=high` kỳ vọng / trần tối đa / **Cap xin cấp** | `detail=low` tối đa / **Cap xin cấp** |",
        "|---|---:|---|---|---|",
        f"| **Cohort 1:** `fitness.v1i.coco/train` hold-aside chưa từng gửi LLM (`0` trùng `source_group`/`sha256` với 70+47+66 ca đã phân tích; `valid/test` chưa mở) | `75` (`15 plank, 15 squat, 15 side_plank, 30 OOC khác`) | `{c1['nominalRequestsMinConsensus100Pct']}–{c1['nominalRequestsMaxDisagreement100Pct']}` / **`{c1['hardMaxRequestsWithRetries']}`** | `~${c1['detailHigh']['expectedActualCostUsdApprox']:.4f}` / `${c1['detailHigh']['worstCaseAtHardCapUsd']:.4f}` / **`${c1['detailHigh']['recommendedSeparateHardUsdCap']:.2f}`** | `${c1['detailLow']['worstCaseAtHardCapUsd']:.4f}` / **`${c1['detailLow']['recommendedSeparateHardUsdCap']:.2f}`** |",
        f"| **Cohort 2:** Tập ảnh mới đa nguồn ngoài `fitness.v1i.coco` & `IMAGE-001` (đủ 22 lớp + gym OOC; chờ thu thập) | `280` (`220` Known + `60` OOC/Ambig) | `{c2['nominalRequestsMinConsensus100Pct']}–{c2['nominalRequestsMaxDisagreement100Pct']}` / **`{c2['hardMaxRequestsWithRetries']}`** | `~${c2['detailHigh']['expectedActualCostUsdApprox']:.4f}` / `${c2['detailHigh']['worstCaseAtHardCapUsd']:.4f}` / **`${c2['detailHigh']['recommendedSeparateHardUsdCap']:.2f}`** | `${c2['detailLow']['worstCaseAtHardCapUsd']:.4f}` / **`${c2['detailLow']['recommendedSeparateHardUsdCap']:.2f}`** |",
        "",
        "> **Giới hạn bắt buộc:** Cohort 1 (`75` ảnh `train/` hold-aside) chưa thay thế Cohort 2 (`22` lớp đa nguồn), mới chỉ có 1 reviewer (`PROVISIONAL_SINGLE_REVIEWER`, cần review/confirm qua `review-checklist-75.csv` trước khi chạy live), và `IMAGE-001` trước đó đã chạy CPU trên toàn bộ `train/`. Kết quả mô phỏng P1/P2 trước đây giữ nguyên nhãn **exploratory**.",
    ]) + "\n"
    _atomic_write_text(out_dir / "p2-experiment-protocol.md", prop_md)
    _atomic_write_text(out_dir / "p2-budget-proposal.md", prop_md)

    return {
        "out_dir": str(out_dir),
        "taxonomy_sha256": frozen_hashes["taxonomySha256"],
        "unseen_manifest_75": str(unseen_manifest_path),
        "replay_75": str(replay_path),
        "disjointness_check": disjoint_check,
        "frozen_hashes": frozen_hashes,
        "budget_proposal": budget_proposal,
    }


def _load_single_arm_prediction_records(jsonl_path: Path) -> list[PredictionRecord]:
    records: list[PredictionRecord] = []
    for line in jsonl_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        raw = json.loads(line)
        records.append(
            PredictionRecord(
                case_id=str(raw["case_id"]),
                arm=raw["arm"],
                split=raw["split"],
                source_group=str(raw["source_group"]),
                evaluability=raw["evaluability"],
                ground_truth=raw["ground_truth"],
                slice_tags=list(raw.get("slice_tags") or []),
                status=raw["status"],
                abstained=bool(raw["abstained"]),
                predicted_label=raw.get("predicted_label"),
                top3=list(raw.get("top3") or []),
                decision_kind=str(raw["decision_kind"]),
                reason_code=str(raw["reason_code"]),
                latency_ms=float(raw["latency_ms"]),
                input_tokens=raw.get("input_tokens", "UNKNOWN"),
                output_tokens=raw.get("output_tokens", "UNKNOWN"),
                estimated_cost_usd=raw.get("estimated_cost_usd", "UNKNOWN"),
                model_id=str(raw["model_id"]),
                prompt_version=str(raw["prompt_version"]),
                error=raw.get("error"),
                raw_metadata=dict(raw.get("raw_metadata") or {}),
            )
        )
    return records


def compute_h1_evaluation(
    *,
    h1_records: list[PredictionRecord],
    baseline_a_v2_records: list[PredictionRecord] | None = None,
    bootstrap_seed: int = 20261202,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    """Compute required H1 breakdowns: plank vs squat recall, side_plank vs other OOC FAR, UNKNOWN vs ASK, paired vs saved A-v2."""
    def _known_slice(target_label: str) -> dict[str, Any]:
        sub = [r for r in h1_records if r.evaluability == "KNOWN_IN_CATALOG" and r.ground_truth == target_label]
        total = len(sub)
        correct = sum(1 for r in sub if _is_valid_prediction(r) and r.predicted_label == target_label)
        pred_cnt = sum(1 for r in sub if _is_valid_prediction(r))
        unk_cnt = sum(1 for r in sub if r.decision_kind == "ABSTAIN_UNKNOWN")
        ask_cnt = sum(1 for r in sub if r.decision_kind == "DEFER_AMBIGUOUS")
        fail_cnt = sum(1 for r in sub if r.status in ("TIMEOUT", "INVALID_OUTPUT", "ERROR", "NOT_IMPLEMENTED"))
        return {
            "total": total,
            "correct": correct,
            "recall": round(correct / total, 6) if total else None,
            "predict_count": pred_cnt,
            "wrong_predict_count": pred_cnt - correct,
            "abstain_unknown_count": unk_cnt,
            "defer_ambiguous_count": ask_cnt,
            "failure_count": fail_cnt,
        }

    def _ooc_slice(pred_fn: Any) -> dict[str, Any]:
        sub = [r for r in h1_records if r.evaluability == "OUT_OF_CATALOG" and pred_fn(r)]
        total = len(sub)
        fa_cases = [r for r in sub if _is_valid_prediction(r)]
        unk_cnt = sum(1 for r in sub if r.decision_kind == "ABSTAIN_UNKNOWN")
        ask_cnt = sum(1 for r in sub if r.decision_kind == "DEFER_AMBIGUOUS")
        fail_cnt = sum(1 for r in sub if r.status in ("TIMEOUT", "INVALID_OUTPUT", "ERROR", "NOT_IMPLEMENTED"))
        return {
            "total": total,
            "false_acceptance_count": len(fa_cases),
            "false_acceptance_rate": round(len(fa_cases) / total, 6) if total else None,
            "false_accepted_labels": [
                {"case_id": r.case_id, "ground_truth": r.ground_truth, "predicted_label": r.predicted_label}
                for r in fa_cases
            ],
            "abstain_unknown_count": unk_cnt,
            "defer_ambiguous_count": ask_cnt,
            "failure_count": fail_cnt,
        }

    known_plank = _known_slice("plank")
    known_squat = _known_slice("squat")
    ooc_side_plank = _ooc_slice(lambda r: r.ground_truth == "OUT_OF_CATALOG:side_plank")
    ooc_other = _ooc_slice(lambda r: r.ground_truth != "OUT_OF_CATALOG:side_plank")
    ooc_all = _ooc_slice(lambda _r: True)

    unknown_vs_ask = {
        "known_30": {
            "abstain_unknown": sum(1 for r in h1_records if r.evaluability == "KNOWN_IN_CATALOG" and r.decision_kind == "ABSTAIN_UNKNOWN"),
            "defer_ambiguous": sum(1 for r in h1_records if r.evaluability == "KNOWN_IN_CATALOG" and r.decision_kind == "DEFER_AMBIGUOUS"),
        },
        "plank_15": {"abstain_unknown": known_plank["abstain_unknown_count"], "defer_ambiguous": known_plank["defer_ambiguous_count"]},
        "squat_15": {"abstain_unknown": known_squat["abstain_unknown_count"], "defer_ambiguous": known_squat["defer_ambiguous_count"]},
        "side_plank_15": {"abstain_unknown": ooc_side_plank["abstain_unknown_count"], "defer_ambiguous": ooc_side_plank["defer_ambiguous_count"]},
        "other_ooc_30": {"abstain_unknown": ooc_other["abstain_unknown_count"], "defer_ambiguous": ooc_other["defer_ambiguous_count"]},
        "total_75": {
            "predict": sum(1 for r in h1_records if _is_valid_prediction(r)),
            "abstain_unknown": sum(1 for r in h1_records if r.decision_kind == "ABSTAIN_UNKNOWN"),
            "defer_ambiguous": sum(1 for r in h1_records if r.decision_kind == "DEFER_AMBIGUOUS"),
            "failure": sum(1 for r in h1_records if r.status in ("TIMEOUT", "INVALID_OUTPUT", "ERROR", "NOT_IMPLEMENTED")),
        },
    }

    paired_summary: dict[str, Any] | None = None
    if baseline_a_v2_records is not None:
        base_by_id = {r.case_id: r for r in baseline_a_v2_records}
        h1_by_id = {r.case_id: r for r in h1_records}
        if set(base_by_id.keys()) != set(h1_by_id.keys()):
            raise ManifestValidationError("Baseline A-v2 case_ids do not match H1 A-v2.1 manifest.")

        known_fixed_plank: list[str] = []
        known_fixed_squat: list[str] = []
        known_broken_plank: list[str] = []
        known_broken_squat: list[str] = []
        ooc_new_fa_side_plank: list[dict[str, Any]] = []
        ooc_new_fa_other: list[dict[str, Any]] = []
        ooc_newly_rejected_side_plank: list[str] = []
        ooc_newly_rejected_other: list[str] = []
        unk_to_ask: list[str] = []
        ask_to_unk: list[str] = []

        for cid in sorted(h1_by_id):
            b = base_by_id[cid]
            h = h1_by_id[cid]
            if b.decision_kind == "ABSTAIN_UNKNOWN" and h.decision_kind == "DEFER_AMBIGUOUS":
                unk_to_ask.append(cid)
            elif b.decision_kind == "DEFER_AMBIGUOUS" and h.decision_kind == "ABSTAIN_UNKNOWN":
                ask_to_unk.append(cid)

            if h.evaluability == "KNOWN_IN_CATALOG":
                b_ok = _is_valid_prediction(b) and b.predicted_label == b.ground_truth
                h_ok = _is_valid_prediction(h) and h.predicted_label == h.ground_truth
                if not b_ok and h_ok:
                    (known_fixed_plank if h.ground_truth == "plank" else known_fixed_squat).append(cid)
                elif b_ok and not h_ok:
                    (known_broken_plank if h.ground_truth == "plank" else known_broken_squat).append(cid)
            elif h.evaluability == "OUT_OF_CATALOG":
                b_fa = _is_valid_prediction(b)
                h_fa = _is_valid_prediction(h)
                is_sp = h.ground_truth == "OUT_OF_CATALOG:side_plank"
                if not b_fa and h_fa:
                    entry = {"case_id": cid, "ground_truth": h.ground_truth, "predicted_label": h.predicted_label}
                    (ooc_new_fa_side_plank if is_sp else ooc_new_fa_other).append(entry)
                elif b_fa and not h_fa:
                    (ooc_newly_rejected_side_plank if is_sp else ooc_newly_rejected_other).append(cid)

        paired_known = compute_paired_comparison(
            baseline_a_v2_records,
            h1_records,
            bootstrap_seed=bootstrap_seed,
            bootstrap_iterations=bootstrap_iterations,
        )
        paired_summary = {
            "known_paired": paired_known,
            "known_fixed_vs_saved_a_v2": {
                "total": len(known_fixed_plank) + len(known_fixed_squat),
                "plank_case_ids": known_fixed_plank,
                "squat_case_ids": known_fixed_squat,
            },
            "known_broken_vs_saved_a_v2": {
                "total": len(known_broken_plank) + len(known_broken_squat),
                "plank_case_ids": known_broken_plank,
                "squat_case_ids": known_broken_squat,
            },
            "ooc_newly_false_accepted_vs_saved_a_v2": {
                "total": len(ooc_new_fa_side_plank) + len(ooc_new_fa_other),
                "side_plank": ooc_new_fa_side_plank,
                "other_ooc": ooc_new_fa_other,
            },
            "ooc_newly_rejected_vs_saved_a_v2": {
                "total": len(ooc_newly_rejected_side_plank) + len(ooc_newly_rejected_other),
                "side_plank_case_ids": ooc_newly_rejected_side_plank,
                "other_ooc_case_ids": ooc_newly_rejected_other,
            },
            "unknown_to_ask_case_ids": unk_to_ask,
            "ask_to_unknown_case_ids": ask_to_unk,
        }

    return {
        "known_by_class": {"plank": known_plank, "squat": known_squat},
        "ooc_by_group": {"side_plank": ooc_side_plank, "other_ooc": ooc_other, "overall_ooc": ooc_all},
        "unknown_vs_ask": unknown_vs_ask,
        "paired_vs_saved_a_v2": paired_summary,
    }


def run_h1_a_v2_1_experiment(
    *,
    manifest_path: Path,
    images_root: Path,
    output_dir: Path,
    run_id: str,
    baseline_stage1_predictions_path: Path | None = None,
    analyzed_manifest_paths: list[Path] | None = None,
    model_id: str = GPT4O_MINI_PINNED_MODEL,
    image_detail: Literal["low", "high"] = "high",
    max_budget_usd: float = 0.50,
    max_requests: int = 90,
    allow_live_api: bool = False,
    offline_mock_mode: bool = False,
    mock_predictions_override: dict[str, dict[str, Any]] | None = None,
    resume: bool = False,
    skip_model_check: bool = False,
    transport: Any | None = None,
    bootstrap_seed: int = 20261202,
    bootstrap_iterations: int = 2000,
) -> dict[str, Any]:
    """Run single-factor H1 A-v2.1 experiment (A-v2.1 only: NO Stage-2 Reconcile, NO H2, NO classifier B).

    - Live API is OFF by default (`allow_live_api=False` fail-closed).
    - Keeps exact Cohort 1 75 images, model, detail=high, temperature=0.0, max_completion_tokens=300, schema.
    """
    if not offline_mock_mode and not allow_live_api:
        raise LiveApiDisabledError("Live H1 A-v2.1 experiment is disabled by default; pass allow_live_api=True after approval.")
    if not offline_mock_mode and max_budget_usd <= 0.0:
        raise ValueError("max_budget_usd must be positive.")

    meta, cases = load_manifest(manifest_path, split_filter="dev", allow_holdout=False)
    disjoint_info: dict[str, Any] = {"checked": False}
    if analyzed_manifest_paths:
        disjoint_info = assert_manifest_disjoint_from_analyzed([asdict(c) for c in cases], analyzed_manifest_paths)

    case_bytes: dict[str, bytes] = {}
    case_dims: dict[str, tuple[int, int]] = {}
    for c in cases:
        raw_bytes = _resolve_image_bytes(c, images_root)
        case_bytes[c.case_id] = raw_bytes
        case_dims[c.case_id] = read_jpeg_png_dimensions(raw_bytes)

    baseline_records = (
        _load_single_arm_prediction_records(baseline_stage1_predictions_path)
        if baseline_stage1_predictions_path is not None
        else None
    )

    api_key = "" if offline_mock_mode else _resolve_openai_api_key()
    model_check: dict[str, Any] = {"checked": False}
    if not offline_mock_mode and not skip_model_check:
        model_check = _verify_openai_model_checked(model_id=model_id, api_key=api_key, transport=transport)

    if offline_mock_mode:
        evidence_kind = "OFFLINE_MOCK_DRYRUN_NOT_MODEL_QUALITY"
    elif transport is not None:
        evidence_kind = "MOCK_TRANSPORT_OFFLINE_EVIDENCE"
    else:
        evidence_kind = "LIVE_API_EVIDENCE"

    run_dir = output_dir / run_id
    ledger = PersistentBudgetLedger.load_or_create(
        run_dir=run_dir,
        max_requests=max_requests,
        max_budget_usd=max_budget_usd,
        model_id="mock-h1-offline" if offline_mock_mode else model_id,
        image_detail=image_detail,
        resume=resume,
    )

    h1_prompt = build_arm_a_v2_1_prompt()
    h1_records: list[PredictionRecord] = []
    for c in cases:
        raw_bytes = case_bytes[c.case_id]
        assert_no_arm_a_leakage(
            {
                "case_id": c.case_id,
                "image_sha256": c.image_sha256,
                "prompt_version": "arm-a-v2.1-h1",
                "prompt": h1_prompt,
            },
            c,
        )
        existing = ledger.attempts_by_key.get((c.case_id, "A-v2.1"), [])
        if existing and existing[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"):
            last = existing[-1]
        elif offline_mock_mode:
            t0 = time.perf_counter()
            ov = (mock_predictions_override or {}).get(c.case_id)
            if ov is not None:
                st: AttemptStatus = ov.get("status", "OK")
                abst = bool(ov.get("abstained", st != "OK"))
                pred = ov.get("predicted_label")
                dk = str(ov.get("decision_kind") or ("PREDICT" if not abst else "ABSTAIN_UNKNOWN"))
                rc = str(ov.get("reason_code") or ("NONE" if not abst else dk))
                obs_ex = str(ov.get("observed_exercise") or (pred or "unknown"))
                top3 = list(ov.get("top3") or ([] if pred is None else [{"label": pred, "score": 0.85}]))
            elif c.evaluability == "OUT_OF_CATALOG":
                st, abst, pred, dk, rc = "ABSTAIN", True, None, "ABSTAIN_UNKNOWN", "MOCK_H1_OOC"
                obs_ex, top3 = str(c.ground_truth).split(":", 1)[-1], []
            else:
                digest = int(hashlib.sha256(f"H1:{c.image_sha256}".encode()).hexdigest()[:8], 16)
                lbl = CANONICAL_LABELS_22[digest % len(CANONICAL_LABELS_22)]
                st, abst, pred, dk, rc = "OK", False, lbl, "PREDICT", "NONE"
                obs_ex, top3 = lbl, [{"label": lbl, "score": 0.80}]
            last = {
                "attempt_seq": ledger.total_requests + 1,
                "case_id": c.case_id,
                "arm": "A-v2.1",
                "attempt_num": 1,
                "timestamp_utc": datetime.now(UTC).isoformat(),
                "model_id": "mock-h1-offline",
                "response_model": "mock-h1-offline",
                "image_detail": image_detail,
                "http_status": None,
                "terminal_status": st,
                "abstained": abst,
                "predicted_label": pred,
                "observed_exercise": obs_ex,
                "top3": top3,
                "decision_kind": dk,
                "reason_code": rc,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0 + 0.1, 3),
                "input_tokens": 0,
                "output_tokens": 0,
                "usage_cost_usd": "UNKNOWN",
                "conservative_charge_usd": 0.0,
                "error": None,
            }
            ledger.record_attempt(last)
        else:
            last = _execute_ledgered_v2_live_attempts(
                case=c,
                step_key="A-v2.1",
                prompt_text=h1_prompt,
                raw_bytes=raw_bytes,
                dims=case_dims[c.case_id],
                ledger=ledger,
                api_key=api_key,
                model_id=model_id,
                image_detail=image_detail,
                existing=existing,
                transport=transport,
            )

        h1_records.append(
            PredictionRecord(
                case_id=c.case_id,
                arm="A",
                split=c.split,
                source_group=c.source_group,
                evaluability=c.evaluability,
                ground_truth=c.ground_truth,
                slice_tags=c.slice_tags,
                status=last["terminal_status"],
                abstained=bool(last.get("abstained", True)),
                predicted_label=last.get("predicted_label"),
                top3=list(last.get("top3") or []),
                decision_kind=str(last.get("decision_kind", "OPERATIONAL_FAILURE")),
                reason_code=str(last.get("reason_code", last["terminal_status"])),
                latency_ms=float(last["latency_ms"]),
                input_tokens=last.get("input_tokens", "UNKNOWN"),
                output_tokens=last.get("output_tokens", "UNKNOWN"),
                estimated_cost_usd=last.get("usage_cost_usd", "UNKNOWN"),
                model_id=str(last.get("response_model") or last["model_id"]),
                prompt_version="arm-a-v2.1-h1",
                error=last.get("error"),
                raw_metadata={
                    "stepKey": "A-v2.1",
                    "taxonomyVersion": TAXONOMY_V2_VERSION,
                    "observedExercise": last.get("observed_exercise", ""),
                    "evidenceKind": evidence_kind,
                },
            )
        )

    h1_metrics = compute_arm_metrics(h1_records)
    h1_eval = compute_h1_evaluation(
        h1_records=h1_records,
        baseline_a_v2_records=baseline_records,
        bootstrap_seed=bootstrap_seed,
        bootstrap_iterations=bootstrap_iterations,
    )

    run_dir.mkdir(parents=True, exist_ok=True)
    _atomic_write_text(
        run_dir / "predictions.jsonl",
        "".join(json.dumps(r.to_json_dict(), ensure_ascii=False) + "\n" for r in h1_records),
    )

    caveats = {
        "evidenceKind": evidence_kind,
        "isDevTuningOnAnalyzedCohort": True,
        "isSupplementalDevNotUnseenHoldout": True,
        "subjectToRunToRunVarianceBetweenSeparateCalls": True,
        "cannotAttributeAllChangesSolelyToPrompt": True,
        "crossCohortComparisonPilot70Prohibited": True,
        "noReconcileOrH2Executed": True,
        "fullTaxonomySpecialistApproved": False,
    }
    summary = {
        "run_id": run_id,
        "experiment_kind": "H1_A_V2_1_SINGLE_FACTOR_DEV_TUNING",
        "evidence_kind": evidence_kind,
        "fixture_kind": meta.get("fixtureKind", "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT"),
        "taxonomy_version": TAXONOMY_V2_VERSION,
        "prompt_version": "arm-a-v2.1-h1",
        "live_api_enabled": evidence_kind == "LIVE_API_EVIDENCE",
        "case_count": len(cases),
        "disjointness_check": disjoint_info,
        "caveats": caveats,
        "metrics_overall": h1_metrics,
        "h1_evaluation": h1_eval,
        "budget": {
            "maxBudgetUsd": max_budget_usd,
            "maxRequests": max_requests,
            "totalRequestsMade": ledger.total_requests,
            "measuredUsageCostUsd": round(ledger.measured_usage_cost_usd, 6),
        },
    }
    _atomic_write_json(run_dir / "summary.json", summary)
    _atomic_write_json(
        run_dir / "run-manifest.json",
        {
            "runId": run_id,
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "gitHead": _try_git_head(),
            "evidenceKind": evidence_kind,
            "manifestPath": _safe_manifest_label(manifest_path),
            "manifestSha256": sha256_hex(manifest_path.read_bytes()),
            "baselineStage1PredictionsSha256": (
                sha256_hex(baseline_stage1_predictions_path.read_bytes())
                if baseline_stage1_predictions_path is not None
                else None
            ),
            "taxonomyVersion": TAXONOMY_V2_VERSION,
            "promptVersion": "arm-a-v2.1-h1",
            "promptAv2Sha256": sha256_hex(build_arm_a_v2_prompt().encode("utf-8")),
            "promptAv21Sha256": sha256_hex(h1_prompt.encode("utf-8")),
            "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
            "responseSchemaV2Sha256": sha256_hex(
                json.dumps(PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
            ),
            "modelId": "mock-h1-offline" if offline_mock_mode else model_id,
            "modelCheck": model_check,
            "imageDetail": image_detail,
            "temperature": 0.0,
            "maxCompletionTokens": DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
            "reconcileCalled": False,
            "h2Executed": False,
            "caveats": caveats,
            "budget": summary["budget"],
        },
    )

    k_pl = h1_eval["known_by_class"]["plank"]
    k_sq = h1_eval["known_by_class"]["squat"]
    o_sp = h1_eval["ooc_by_group"]["side_plank"]
    o_ot = h1_eval["ooc_by_group"]["other_ooc"]
    u_vs_a = h1_eval["unknown_vs_ask"]["total_75"]
    md_lines = [
        f"# Báo cáo Thí Nghiệm H1 — `A-v2.1` Only (`{run_id}`)",
        "",
        f"> **Loại bằng chứng:** `{evidence_kind}`  ",
        "> **Tính chất:** **Dev tuning trên Cohort 1 đã phân tích** (`75` ảnh), chỉ thay **1 yếu tố** định nghĩa `plank`/che khuất; **không** chạy Stage 2 Reconcile hoặc H2.  ",
        "> **Giới hạn biến thiên:** So sánh với output `A-v2` đã lưu còn chịu biến thiên giữa hai lần gọi API ở `temperature=0.0`; không quy mọi thay đổi hoàn toàn cho prompt và **không** so chéo với pilot 70 ảnh.",
        "",
        "## 1. Kết quả tách riêng (Recall / OOC FAR / UNKNOWN vs ASK)",
        "",
        f"- **Plank recall (`15` ca):** `{k_pl['correct']}/{k_pl['total']}` (`ABSTAIN_UNKNOWN={k_pl['abstain_unknown_count']}`, `DEFER_AMBIGUOUS={k_pl['defer_ambiguous_count']}`)",
        f"- **Squat recall (`15` ca):** `{k_sq['correct']}/{k_sq['total']}` (`ABSTAIN_UNKNOWN={k_sq['abstain_unknown_count']}`, `DEFER_AMBIGUOUS={k_sq['defer_ambiguous_count']}`)",
        f"- **Side plank OOC FAR (`15` ca):** `{o_sp['false_acceptance_count']}/{o_sp['total']}` (`ABSTAIN_UNKNOWN={o_sp['abstain_unknown_count']}`, `DEFER_AMBIGUOUS={o_sp['defer_ambiguous_count']}`)",
        f"- **OOC khác FAR (`30` ca):** `{o_ot['false_acceptance_count']}/{o_ot['total']}` (`ABSTAIN_UNKNOWN={o_ot['abstain_unknown_count']}`, `DEFER_AMBIGUOUS={o_ot['defer_ambiguous_count']}`)",
        f"- **UNKNOWN vs ASK (75 ca):** `PREDICT={u_vs_a['predict']}`, `ABSTAIN_UNKNOWN={u_vs_a['abstain_unknown']}`, `DEFER_AMBIGUOUS={u_vs_a['defer_ambiguous']}`, `FAILURE={u_vs_a['failure']}`",
        f"- **Requests & Usage:** `{ledger.total_requests}/{max_requests}` calls, measured USD `${ledger.measured_usage_cost_usd:.6f}` / cap `${max_budget_usd:.2f}`",
    ]
    if h1_eval["paired_vs_saved_a_v2"] is not None:
        pv = h1_eval["paired_vs_saved_a_v2"]
        kp = pv["known_paired"]
        md_lines.extend([
            "",
            "## 2. So sánh ghép cặp với `A-v2` đã lưu (chú ý biến thiên 2 lần gọi riêng)",
            "",
            f"- **Known tổng (`30` ca):** `delta = {kp['delta_percentage_points']:+.2f} pp` (`CI95 [{kp['cluster_bootstrap']['delta_pp_ci95_low']:+.2f}, {kp['cluster_bootstrap']['delta_pp_ci95_high']:+.2f}]`)",
            f"- **Sửa đúng (`fixed`):** `{pv['known_fixed_vs_saved_a_v2']['total']}` (`plank`: `{pv['known_fixed_vs_saved_a_v2']['plank_case_ids']}`, `squat`: `{pv['known_fixed_vs_saved_a_v2']['squat_case_ids']}`)",
            f"- **Làm sai (`broken`):** `{pv['known_broken_vs_saved_a_v2']['total']}` (`plank`: `{pv['known_broken_vs_saved_a_v2']['plank_case_ids']}`, `squat`: `{pv['known_broken_vs_saved_a_v2']['squat_case_ids']}`)",
            f"- **OOC mới nhận nhầm:** `{pv['ooc_newly_false_accepted_vs_saved_a_v2']['total']}` (`side_plank`: `{len(pv['ooc_newly_false_accepted_vs_saved_a_v2']['side_plank'])}`, `other_ooc`: `{len(pv['ooc_newly_false_accepted_vs_saved_a_v2']['other_ooc'])}`)",
        ])
    _atomic_write_text(run_dir / "report.md", "\n".join(md_lines) + "\n")

    return {"run_dir": str(run_dir), "summary": summary}


def prepare_h1_a_v2_1_experiment_artifacts(
    *,
    manifest_path: Path,
    baseline_stage1_predictions_path: Path,
    images_root: Path,
    out_dir: Path,
    max_budget_usd: float = 0.50,
    max_requests: int = 90,
) -> dict[str, Any]:
    """Freeze prompt A-v2.1, diff vs A-v2, shared 75-image config hashes, separate budget ($0.50 / 90 req), and gated runner."""
    _, cases = load_manifest(manifest_path, split_filter="dev", allow_holdout=False)
    for c in cases:
        raw_bytes = _resolve_image_bytes(c, images_root)
        w, h = read_jpeg_png_dimensions(raw_bytes)
        if w <= 0 or h <= 0:
            raise ManifestValidationError(f"Invalid dimensions for {c.case_id}")

    prompt_v2 = build_arm_a_v2_prompt()
    prompt_v2_1 = build_arm_a_v2_1_prompt()
    diff_text = build_h1_prompt_diff()

    out_dir.mkdir(parents=True, exist_ok=True)
    p_v2_path = out_dir / "prompt-a-v2.txt"
    p_v2_1_path = out_dir / "prompt-a-v2-1.txt"
    diff_path = out_dir / "prompt-a-v2-vs-v2-1.diff"
    _atomic_write_text(p_v2_path, prompt_v2 + "\n")
    _atomic_write_text(p_v2_1_path, prompt_v2_1 + "\n")
    _atomic_write_text(diff_path, diff_text)

    img_hi = compute_gpt4o_mini_image_tokens(640, 640, detail="high")
    in_tok_hi = img_hi + len(prompt_v2_1.split()) + 50  # rough upper check; conservative uses +800
    expected_hi = len(cases) * compute_gpt4o_mini_cost_usd(prompt_tokens=img_hi + 690, completion_tokens=30)
    worst_hi = max_requests * compute_gpt4o_mini_cost_usd(
        prompt_tokens=img_hi + 800,
        completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
    )
    expected_lo = len(cases) * compute_gpt4o_mini_cost_usd(prompt_tokens=2833 + 690, completion_tokens=30)
    worst_lo = max_requests * compute_gpt4o_mini_cost_usd(
        prompt_tokens=2833 + 800,
        completion_tokens=DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
    )

    frozen_hashes = {
        "cohort1ReviewedManifestSha256": sha256_hex(manifest_path.read_bytes()),
        "baselineSavedStage1Sha256": sha256_hex(baseline_stage1_predictions_path.read_bytes()),
        "promptAv2Sha256": sha256_hex(prompt_v2.encode("utf-8")),
        "promptAv21Sha256": sha256_hex(prompt_v2_1.encode("utf-8")),
        "promptDiffSha256": sha256_hex(diff_path.read_bytes()),
        "systemPromptSha256": sha256_hex(PILOT_SYSTEM_PROMPT.encode("utf-8")),
        "responseSchemaV2Sha256": sha256_hex(
            json.dumps(PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ),
    }

    frozen_config = {
        "schemaVersion": "exercise-image-h1-a-v2-1-freeze-v1",
        "freezeStatus": "FROZEN_H1_SINGLE_FACTOR_AWAITING_APPROVAL_LIVE_OFF",
        "frozenAtUtc": datetime.now(UTC).isoformat(),
        "gitHead": _try_git_head(),
        "experimentType": "H1_SINGLE_FACTOR_DEV_TUNING_A_V2_1_ONLY",
        "isDevTuningOnAnalyzedCohort": True,
        "datasetRole": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT",
        "liveApiDefaultEnabled": False,
        "reconcileCalled": False,
        "h2Executed": False,
        "singleFactorChanged": "plank/occlusion boundary rule ONLY in _taxonomy_v2_boundary_text",
        "sharedModelParams": {
            "modelId": GPT4O_MINI_PINNED_MODEL,
            "imageDetail": "high",
            "temperature": 0.0,
            "maxCompletionTokens": DEFAULT_TAXONOMY_V2_MAX_COMPLETION_TOKENS,
            "caseCount": len(cases),
        },
        "budget": {
            "inheritancePolicy": "NONE_SEPARATE_BUDGET_REQUIRED",
            "maxBudgetUsd": max_budget_usd,
            "maxRequests": max_requests,
            "nominalRequests": len(cases),
            "retryAllowanceRequests": max_requests - len(cases),
            "detailHighApproxExpectedUsd": round(expected_hi, 4),
            "detailHighWorstCaseAtMaxRequestsUsd": round(worst_hi, 4),
            "detailLowApproxExpectedUsd": round(expected_lo, 4),
            "detailLowWorstCaseAtMaxRequestsUsd": round(worst_lo, 4),
        },
        "frozenHashes": frozen_hashes,
        "epistemicCaveats": [
            "Dev tuning on already-analyzed 75-image Cohort 1 (valid/test UNOPENED).",
            "Comparing a new A-v2.1 run against saved A-v2 reflects run-to-run variance even at temperature=0.0; not all diffs prove prompt causality.",
            "Do NOT compare 70-image pilot v1 against 75-image Cohort 1 to attribute changes solely to prompt.",
            "Separate MockTransport / offline dry-run evidence strictly from live OpenAI evidence.",
        ],
    }
    config_path = out_dir / "frozen-config-h1-a-v2-1.json"
    _atomic_write_json(config_path, frozen_config)

    runner_code = f'''"""Preflight-by-default runner for H1 A-v2.1 only ($0.50 cap / max 90 requests; live OFF unless --execute)."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "tools" / "exercise_image_benchmark.py").is_file())
sys.path.insert(0, str(ROOT / "tools"))
import exercise_image_benchmark as b

BASE = Path(__file__).resolve().parent
RUN_ID = "live-h1-a-v2-1-high-20261202"
MODEL = "gpt-4o-mini-2024-07-18"
IMAGES = Path(r"C:\\Users\\Admin\\Downloads\\fitness.v1i.coco\\train")

def sha_bytes(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()

cfg = json.loads((BASE / "frozen-config-h1-a-v2-1.json").read_text(encoding="utf-8"))
h = cfg["frozenHashes"]
manifest = BASE.parent / "unseen-train-holdaside-75-manifest-v2-reviewed.json"
baseline_s1 = BASE.parent / "live-shared-stage1-high-20261202/p2_stage1_predictions.jsonl"
assert sha_bytes(manifest) == h["cohort1ReviewedManifestSha256"]
assert sha_bytes(baseline_s1) == h["baselineSavedStage1Sha256"]
assert hashlib.sha256(b.build_arm_a_v2_prompt().encode("utf-8")).hexdigest() == h["promptAv2Sha256"]
assert hashlib.sha256(b.build_arm_a_v2_1_prompt().encode("utf-8")).hexdigest() == h["promptAv21Sha256"]
assert hashlib.sha256(b.PILOT_SYSTEM_PROMPT.encode("utf-8")).hexdigest() == h["systemPromptSha256"]
assert hashlib.sha256(json.dumps(b.PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest() == h["responseSchemaV2Sha256"]
analyzed = [ROOT / "reports/evaluation/exercise-image" / s for s in [
    "external-dev-pilot-20261202/pilot-manifest.json",
    "external-dev-pilot-20261202/excluded-controversial-47-manifest.json",
    "internal-pilot-20261201/pilot-manifest.json",
]]
preflight = {{
    "experiment": "H1_A_V2_1_ONLY",
    "liveEnabled": "--execute" in sys.argv,
    "model": MODEL,
    "imageDetail": "high",
    "maxBudgetUsd": {max_budget_usd},
    "maxRequests": {max_requests},
    "frozenConfigSha256": sha_bytes(BASE / "frozen-config-h1-a-v2-1.json"),
}}
print(json.dumps(preflight), flush=True)
if "--execute" not in sys.argv:
    sys.exit(0)
res = b.run_h1_a_v2_1_experiment(
    manifest_path=manifest,
    images_root=IMAGES,
    baseline_stage1_predictions_path=baseline_s1,
    output_dir=BASE,
    run_id=RUN_ID,
    analyzed_manifest_paths=analyzed,
    model_id=MODEL,
    image_detail="high",
    max_budget_usd={max_budget_usd},
    max_requests={max_requests},
    allow_live_api=True,
    offline_mock_mode=False,
    resume=False,
)
print(json.dumps({{"runDir": res["run_dir"], "h1": res["summary"]["h1_evaluation"]}}), flush=True)
'''
    runner_path = out_dir / "run-h1-a-v2-1.py"
    _atomic_write_text(runner_path, runner_code)

    protocol_md = "\n".join([
        "# Thí Nghiệm H1 — `A-v2.1` Only (Đóng Băng Chờ Duyệt Ngân Sách)",
        "",
        "> **Trạng thái:** `FROZEN_H1_SINGLE_FACTOR_AWAITING_APPROVAL_LIVE_OFF` (**CHƯA** gọi API trả phí)  ",
        "> **Bản chất:** **Dev tuning** đơn yếu tố trên `75` ảnh Cohort 1 đã phân tích (`valid/` & `test/` vẫn đóng; không chạy Reconcile hoặc H2; không sửa policy sản phẩm).",
        "",
        "## 1. Diff chính xác giữa `A-v2` và `A-v2.1` (chỉ sửa đúng quy tắc `plank`/che khuất)",
        "",
        "```diff",
        diff_text.rstrip(),
        "```",
        "",
        "## 2. Hash đóng băng (`frozen-config-h1-a-v2-1.json`)",
        "",
        "| Thành phần | SHA-256 |",
        "|---|---|",
        f"| `unseen-train-holdaside-75-manifest-v2-reviewed.json` (`75` ảnh) | `{frozen_hashes['cohort1ReviewedManifestSha256']}` |",
        f"| `p2_stage1_predictions.jsonl` (`A-v2` đã lưu làm đối chứng) | `{frozen_hashes['baselineSavedStage1Sha256']}` |",
        f"| `prompt_a_v2` | `{frozen_hashes['promptAv2Sha256']}` |",
        f"| **`prompt_a_v2_1` (H1)** | `{frozen_hashes['promptAv21Sha256']}` |",
        f"| `system_prompt` | `{frozen_hashes['systemPromptSha256']}` |",
        f"| `response_schema_v2` | `{frozen_hashes['responseSchemaV2Sha256']}` |",
        "",
        "## 3. Dự toán riêng & Giới hạn runner (`gpt-4o-mini-2024-07-18`, `detail=high`)",
        "",
        f"- **Số request:** `75` danh định (`A-v2.1` only), hard cap **`{max_requests}`** (`+{max_requests - len(cases)}` retry allowance).",
        f"- **Chi phí (`detail=high`, `in_tok≈26.191`, `$0.15/1M` in, `$0.60/1M` out):** kỳ vọng **`~${expected_hi:.4f} USD`**, trần cứng tại `90` req reserve `${worst_hi:.4f} USD` → **Hard cap runner: `${max_budget_usd:.2f} USD`**.",
        f"- **Lệnh dry-run offline (0 API):** `services\\ai-service\\.venv\\Scripts\\python.exe tools\\exercise_image_benchmark.py h1-a-v2-1-dry-run --manifest reports\\evaluation\\exercise-image\\p2-dev-experiment-20261202-v2-reviewed\\unseen-train-holdaside-75-manifest-v2-reviewed.json --images-root \"C:\\Users\\Admin\\Downloads\\fitness.v1i.coco\\train\" --baseline-predictions reports\\evaluation\\exercise-image\\p2-dev-experiment-20261202-v2-reviewed\\live-shared-stage1-high-20261202\\p2_stage1_predictions.jsonl --output-root {out_dir} --run-id dryrun-offline`",
        f"- **Lệnh preflight (live OFF mặc định):** `services\\ai-service\\.venv\\Scripts\\python.exe {runner_path}`",
        f"- **Lệnh chạy live (CHỈ chạy sau khi bạn duyệt ngân sách `$0.50`):** `services\\ai-service\\.venv\\Scripts\\python.exe {runner_path} --execute`",
        "",
        "## 4. Ràng buộc diễn giải kết quả",
        "",
        "1. Báo cáo tách riêng recall `plank` (`15`), recall `squat` (`15`), FAR `side_plank` (`15`), FAR OOC khác (`30`), `UNKNOWN` vs `ASK`, và số ca sửa đúng / làm sai so với `A-v2` đã lưu.",
        "2. Đây là **dev tuning**; đối chiếu giữa lần chạy mới `A-v2.1` và output cũ `A-v2` còn chịu biến thiên giữa hai lần gọi riêng ở `temperature=0.0` (không quy mọi thay đổi hoàn toàn cho prompt).",
        "3. **Không** so sánh độ chính xác giữa pilot 70 ảnh và Cohort 1 (`75` ảnh); phân biệt rõ bằng chứng `MockTransport`/dry-run offline với bằng chứng live API.",
    ]) + "\n"
    _atomic_write_text(out_dir / "h1-budget-and-protocol.md", protocol_md)

    return {
        "out_dir": str(out_dir),
        "frozen_config": str(config_path),
        "runner": str(runner_path),
        "diff_path": str(diff_path),
        "frozen_hashes": frozen_hashes,
        "budget": frozen_config["budget"],
        "estimated_prompt_tokens": in_tok_hi,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Offline IMAGE-001 vs Multimodal LLM benchmark runner")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init-synthetic", help="Generate purely synthetic geometric PNG fixture dataset")
    p_init.add_argument("--out-dir", type=Path, required=True)

    p_val = sub.add_parser("validate-manifest", help="Validate manifest schema and split disjointness")
    p_val.add_argument("--manifest", type=Path, required=True)
    p_val.add_argument("--split", choices=("dev", "holdout", "all"), default="dev")
    p_val.add_argument("--allow-holdout", action="store_true")

    p_run = sub.add_parser("dry-run", help="Run offline benchmark with mock A/C-text and real or mock B")
    p_run.add_argument("--manifest", type=Path, required=True)
    p_run.add_argument("--run-id", required=True)
    p_run.add_argument("--output-root", type=Path, default=DEFAULT_OUTPUT_ROOT)
    p_run.add_argument("--bundle-dir", type=Path, default=None, help="Real IMAGE-001 bundle dir; omit to use offline mock B")
    p_run.add_argument("--expected-sha256", default=None)
    p_run.add_argument("--top1-min", type=float, default=None)
    p_run.add_argument("--margin-min", type=float, default=None)
    p_run.add_argument("--split", choices=("dev", "holdout", "all"), default="dev")
    p_run.add_argument("--allow-holdout", action="store_true")
    p_run.add_argument("--seed", type=int, default=20261201)
    p_run.add_argument("--bootstrap-iterations", type=int, default=2000)

    p_replay = sub.add_parser("internal-test-replay", help="Replay IMAGE-001 CPU on internal test set")
    p_replay.add_argument("--dataset-dir", type=Path, required=True)
    p_replay.add_argument("--bundle-dir", type=Path, required=True)
    p_replay.add_argument("--run-id", required=True)
    p_replay.add_argument("--output-root", type=Path, default=DEFAULT_OUTPUT_ROOT)
    p_replay.add_argument("--expected-sha256", default=None)

    p_prep_pilot = sub.add_parser("prepare-pilot", help="Create stratified internal pilot manifest + 196-error manifest + live proposal")
    p_prep_pilot.add_argument("--dataset-dir", type=Path, required=True)
    p_prep_pilot.add_argument("--replay-dir", type=Path, required=True)
    p_prep_pilot.add_argument("--out-dir", type=Path, required=True)
    p_prep_pilot.add_argument("--per-class", type=int, default=3)
    p_prep_pilot.add_argument("--sampling-seed", default="pilot-20261201-v1")
    p_prep_pilot.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_pilot_dry = sub.add_parser("pilot-dry-run", help="Offline A/B/D pilot dry-run using ReplayLookupArmB + MockOfflineArm A & D")
    p_pilot_dry.add_argument("--pilot-manifest", type=Path, required=True)
    p_pilot_dry.add_argument("--images-root", type=Path, required=True)
    p_pilot_dry.add_argument("--replay-predictions", type=Path, required=True)
    p_pilot_dry.add_argument("--run-id", required=True)
    p_pilot_dry.add_argument("--output-root", type=Path, default=DEFAULT_OUTPUT_ROOT)
    p_pilot_dry.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_pilot_live = sub.add_parser("pilot-live", help="Run authorized live A/B/D pilot with persistent budget ledger")
    p_pilot_live.add_argument("--pilot-manifest", type=Path, required=True)
    p_pilot_live.add_argument("--images-root", type=Path, required=True)
    p_pilot_live.add_argument("--replay-predictions", type=Path, required=True)
    p_pilot_live.add_argument("--run-id", required=True)
    p_pilot_live.add_argument("--output-root", type=Path, default=DEFAULT_OUTPUT_ROOT)
    p_pilot_live.add_argument("--model", default=GPT4O_MINI_PINNED_MODEL)
    p_pilot_live.add_argument("--detail", choices=("low", "high"), default="high")
    p_pilot_live.add_argument("--max-budget-usd", type=float, default=1.00)
    p_pilot_live.add_argument("--max-requests", type=int, default=151)
    p_pilot_live.add_argument("--allow-live-api", action="store_true")
    p_pilot_live.add_argument("--resume", action="store_true")
    p_pilot_live.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_extdev = sub.add_parser(
        "prepare-external-dev-pilot",
        help="Prepare frozen external-dev A/B/D pilot from fitness.v1i.coco/train and existing audit (no paid calls)",
    )
    p_extdev.add_argument("--coco-root", type=Path, required=True)
    p_extdev.add_argument("--dev-manifest", type=Path, required=True)
    p_extdev.add_argument("--dev-predictions", type=Path, required=True)
    p_extdev.add_argument("--out-dir", type=Path, required=True)
    p_extdev.add_argument("--sheets-dir", type=Path, default=None)
    p_extdev.add_argument("--sampling-seed", default="extdev-pilot-20261202-v1")
    p_extdev.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_rev_ui = sub.add_parser(
        "render-external-dev-review-ui",
        help="Render paged large-image contact sheets and blind HTML review UI outside git repo",
    )
    p_rev_ui.add_argument("--pilot-manifest", type=Path, required=True)
    p_rev_ui.add_argument("--review-csv", type=Path, required=True)
    p_rev_ui.add_argument("--images-root", type=Path, required=True)
    p_rev_ui.add_argument("--out-dir", type=Path, required=True)
    p_rev_ui.add_argument("--repo-guide", type=Path, default=None)
    p_rev_ui.add_argument("--p2-cohort1", action="store_true")

    p_apply_p2 = sub.add_parser(
        "apply-p2-cohort1-review",
        help="Apply completed user review CSV for P2 Cohort 1 into a new versioned & re-frozen directory",
    )
    p_apply_p2.add_argument("--pilot-manifest", type=Path, required=True)
    p_apply_p2.add_argument("--reviewed-csv", type=Path, required=True)
    p_apply_p2.add_argument("--dev-predictions", type=Path, required=True)
    p_apply_p2.add_argument("--images-root", type=Path, required=True)
    p_apply_p2.add_argument("--out-dir", type=Path, required=True)
    p_apply_p2.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )
    p_apply_p2.add_argument("--independent-a-v2", action="store_true")

    p_apply_rev = sub.add_parser(
        "apply-external-dev-review",
        help="Apply completed user review CSV into a new versioned & re-frozen manifest directory",
    )
    p_apply_rev.add_argument("--pilot-manifest", type=Path, required=True)
    p_apply_rev.add_argument("--reviewed-csv", type=Path, required=True)
    p_apply_rev.add_argument("--dev-predictions", type=Path, required=True)
    p_apply_rev.add_argument("--images-root", type=Path, required=True)
    p_apply_rev.add_argument("--out-dir", type=Path, required=True)
    p_apply_rev.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_offline_proto = sub.add_parser(
        "offline-policy-prototype",
        help="Analyze OOC false acceptances and simulate dev candidate policies strictly offline on saved predictions",
    )
    p_offline_proto.add_argument("--predictions", type=Path, required=True)
    p_offline_proto.add_argument("--internal-predictions", type=Path, default=None)
    p_offline_proto.add_argument("--out-json", type=Path, required=True)

    p_prep_p2 = sub.add_parser(
        "prepare-p2-dev-experiment",
        help="Prepare frozen taxonomy v2, A-v2 vs P2 protocol, disjoint unseen manifest, and separate budget",
    )
    p_prep_p2.add_argument("--coco-root", type=Path, required=True)
    p_prep_p2.add_argument("--dev-manifest", type=Path, required=True)
    p_prep_p2.add_argument("--dev-predictions", type=Path, required=True)
    p_prep_p2.add_argument("--analyzed-manifests", type=Path, nargs="+", required=True)
    p_prep_p2.add_argument("--out-dir", type=Path, required=True)
    p_prep_p2.add_argument("--sheets-dir", type=Path, default=None)
    p_prep_p2.add_argument("--sampling-seed", default="p2-unseen-train-20261202-v1")

    p_p2_dry = sub.add_parser(
        "p2-dry-run",
        help="Run offline two-stage P2 dry-run (ReplayLookupArmB + mock A-v2 & P2 Stage1/Stage2, 0 paid calls)",
    )
    p_p2_dry.add_argument("--manifest", type=Path, required=True)
    p_p2_dry.add_argument("--images-root", type=Path, required=True)
    p_p2_dry.add_argument("--replay-predictions", type=Path, required=True)
    p_p2_dry.add_argument("--analyzed-manifests", type=Path, nargs="+", default=[])
    p_p2_dry.add_argument("--output-root", type=Path, required=True)
    p_p2_dry.add_argument("--run-id", required=True)
    p_p2_dry.add_argument("--reuse-stage1-as-a-v2", action="store_true")

    p_prep_h1 = sub.add_parser(
        "prepare-h1-a-v2-1",
        help="Prepare frozen H1 A-v2.1 single-factor experiment (prompt diff, config hashes, $0.50/90-req runner)",
    )
    p_prep_h1.add_argument("--manifest", type=Path, required=True)
    p_prep_h1.add_argument("--baseline-predictions", type=Path, required=True)
    p_prep_h1.add_argument("--images-root", type=Path, required=True)
    p_prep_h1.add_argument("--out-dir", type=Path, required=True)
    p_prep_h1.add_argument("--max-budget-usd", type=float, default=0.50)
    p_prep_h1.add_argument("--max-requests", type=int, default=90)

    p_h1_dry = sub.add_parser(
        "h1-a-v2-1-dry-run",
        help="Run offline H1 A-v2.1 dry-run (0 paid calls; evaluates plank/squat recall, side_plank/other OOC FAR, UNKNOWN vs ASK, paired vs saved A-v2)",
    )
    p_h1_dry.add_argument("--manifest", type=Path, required=True)
    p_h1_dry.add_argument("--images-root", type=Path, required=True)
    p_h1_dry.add_argument("--baseline-predictions", type=Path, required=True)
    p_h1_dry.add_argument("--analyzed-manifests", type=Path, nargs="+", default=[])
    p_h1_dry.add_argument("--output-root", type=Path, required=True)
    p_h1_dry.add_argument("--run-id", required=True)

    p_h1_live = sub.add_parser(
        "h1-a-v2-1-live",
        help="Run H1 A-v2.1 experiment against OpenAI (FAIL-CLOSED: requires --allow-live-api; cap $0.50 / 90 req)",
    )
    p_h1_live.add_argument("--manifest", type=Path, required=True)
    p_h1_live.add_argument("--images-root", type=Path, required=True)
    p_h1_live.add_argument("--baseline-predictions", type=Path, required=True)
    p_h1_live.add_argument("--analyzed-manifests", type=Path, nargs="+", default=[])
    p_h1_live.add_argument("--output-root", type=Path, required=True)
    p_h1_live.add_argument("--run-id", required=True)
    p_h1_live.add_argument("--model", default=GPT4O_MINI_PINNED_MODEL)
    p_h1_live.add_argument("--detail", choices=("low", "high"), default="high")
    p_h1_live.add_argument("--max-budget-usd", type=float, default=0.50)
    p_h1_live.add_argument("--max-requests", type=int, default=90)
    p_h1_live.add_argument("--allow-live-api", action="store_true")
    p_h1_live.add_argument("--resume", action="store_true")

    args = parser.parse_args(argv)
    if args.cmd == "init-synthetic":
        manifest_path = create_synthetic_fixture_dataset(args.out_dir)
        print(json.dumps({"manifest": str(manifest_path), "fixtureKind": "SYNTHETIC_FIXTURE_ONLY"}))
        return 0
    if args.cmd == "validate-manifest":
        meta, cases = load_manifest(args.manifest, split_filter=args.split, allow_holdout=args.allow_holdout)
        print(json.dumps({"valid": True, "fixtureKind": meta.get("fixtureKind"), "caseCount": len(cases)}))
        return 0
    if args.cmd == "dry-run":
        if args.bundle_dir is not None:
            arm_b: BenchmarkArm = StandaloneImage001Arm(
                bundle_dir=args.bundle_dir,
                expected_model_sha256=args.expected_sha256,
                top1_min=args.top1_min,
                margin_min=args.margin_min,
            )
        else:
            arm_b = MockOfflineArm("B", model_id="mock-b-placeholder")  # fallback only when explicitly omitted
        arms: dict[ArmName, BenchmarkArm] = {
            "A": MockOfflineArm("A", model_id="mock-arm-a-offline"),
            "B": arm_b,
            "C-text": MockOfflineArm("C-text", model_id="mock-c-text-offline"),
            "C-vision": UnimplementedCVisionArm(),
        }
        result = run_benchmark(
            manifest_path=args.manifest,
            output_dir=args.output_root,
            run_id=args.run_id,
            arms=arms,
            split_filter=args.split,
            allow_holdout=args.allow_holdout,
            live_api_enabled=False,
            bootstrap_seed=args.seed,
            bootstrap_iterations=args.bootstrap_iterations,
        )
        print(json.dumps({"runDir": result["run_dir"], "caseCount": result["summary"]["case_count"]}))
        return 0
    if args.cmd == "internal-test-replay":
        result = run_internal_test_replay(
            dataset_dir=args.dataset_dir,
            bundle_dir=args.bundle_dir,
            output_dir=args.output_root,
            run_id=args.run_id,
            expected_model_sha256=args.expected_sha256,
        )
        m = result["summary"]["metrics"]
        print(
            json.dumps(
                {
                    "runDir": result["run_dir"],
                    "correct": m["known_correct_top1_count"],
                    "total": m["known_cases"],
                    "top1Accuracy": m["known_top1_accuracy"],
                    "top3HitRate": m["known_top3_hit_rate"],
                    "macroF1": m["known_macro_f1_22"],
                    "baselineStatus": result["summary"]["baseline_comparison"]["status"],
                }
            )
        )
        return 0
    if args.cmd == "prepare-pilot":
        out = prepare_internal_pilot_artifacts(
            dataset_dir=args.dataset_dir,
            replay_dir=args.replay_dir,
            out_dir=args.out_dir,
            per_class=args.per_class,
            sampling_seed=args.sampling_seed,
            expected_model_sha256=args.expected_sha256,
        )
        print(json.dumps({
            "outDir": out["out_dir"],
            "pilotCaseCount": out["pilot_case_count"],
            "errorCaseCount": out["error_case_count"],
        }))
        return 0
    if args.cmd == "pilot-dry-run":
        arm_b_replay = ReplayLookupArmB(
            args.replay_predictions,
            expected_model_sha256=args.expected_sha256,
        )
        result = run_benchmark(
            manifest_path=args.pilot_manifest,
            output_dir=args.output_root,
            run_id=args.run_id,
            images_root=args.images_root,
            arms={
                "B": arm_b_replay,
                "A": MockOfflineArm("A", model_id="mock-arm-a-vision-offline", prompt_version="arm-a-v1"),
                "D": MockOfflineArm("D", model_id="mock-arm-d-vision-offline", prompt_version="arm-d-v1"),
            },
            split_filter="dev",
            live_api_enabled=False,
        )
        print(json.dumps({
            "runDir": result["run_dir"],
            "caseCount": result["summary"]["case_count"],
            "pilotAbd": result["summary"]["pilot_abd"],
        }))
        return 0
    if args.cmd == "pilot-live":
        result = run_live_pilot_abd(
            pilot_manifest_path=args.pilot_manifest,
            images_root=args.images_root,
            replay_predictions_path=args.replay_predictions,
            output_dir=args.output_root,
            run_id=args.run_id,
            model_id=args.model,
            image_detail=args.detail,
            max_budget_usd=args.max_budget_usd,
            max_requests=args.max_requests,
            expected_model_sha256=args.expected_sha256,
            allow_live_api=args.allow_live_api,
            resume=args.resume,
        )
        print(json.dumps({
            "runDir": result["run_dir"],
            "caseCount": result["summary"]["case_count"],
            "budget": result["summary"]["cost_and_budget"],
            "pilotAbd": result["summary"]["pilot_abd"],
        }))
        return 0
    if args.cmd == "prepare-external-dev-pilot":
        out = prepare_external_dev_pilot_artifacts(
            coco_root=args.coco_root,
            dev_manifest_path=args.dev_manifest,
            dev_predictions_path=args.dev_predictions,
            out_dir=args.out_dir,
            sheets_dir=args.sheets_dir,
            sampling_seed=args.sampling_seed,
            expected_model_sha256=args.expected_sha256,
        )
        print(json.dumps({
            "outDir": out["out_dir"],
            "pilotCaseCount": out["pilot_case_count"],
            "excludedControversialCount": out["excluded_controversial_count"],
            "frozenHashes": out["frozen_hashes"],
            "requestBudget": out["proposal"]["requestBudget"],
        }))
        return 0
    if args.cmd == "render-external-dev-review-ui":
        out = generate_external_dev_review_package(
            pilot_manifest_path=args.pilot_manifest,
            review_csv_path=args.review_csv,
            images_root=args.images_root,
            out_dir=args.out_dir,
            repo_guide_path=args.repo_guide,
            is_p2_cohort1=bool(args.p2_cohort1),
        )
        print(json.dumps(out))
        return 0
    if args.cmd == "apply-p2-cohort1-review":
        out = apply_p2_cohort1_review(
            cohort1_manifest_path=args.pilot_manifest,
            reviewed_csv_path=args.reviewed_csv,
            dev_predictions_path=args.dev_predictions,
            images_root=args.images_root,
            out_dir=args.out_dir,
            expected_model_sha256=args.expected_sha256,
            reuse_stage1_as_a_v2=not bool(args.independent_a_v2),
        )
        print(json.dumps(out))
        return 0
    if args.cmd == "apply-external-dev-review":
        out = apply_external_dev_review(
            pilot_manifest_path=args.pilot_manifest,
            reviewed_csv_path=args.reviewed_csv,
            dev_predictions_path=args.dev_predictions,
            images_root=args.images_root,
            out_dir=args.out_dir,
            expected_model_sha256=args.expected_sha256,
        )
        print(json.dumps(out))
        return 0
    if args.cmd == "offline-policy-prototype":
        analysis = analyze_ooc_false_acceptance_cases(predictions_path=args.predictions)
        sim_ext_p1 = simulate_dev_policy_from_saved_runs(
            predictions_path=args.predictions,
            policy_name="P1_INDEPENDENT_FIRST_LOCK_UNKNOWN",
        )
        sim_ext_p2 = simulate_dev_policy_from_saved_runs(
            predictions_path=args.predictions,
            policy_name="P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE",
        )
        payload: dict[str, Any] = {
            "simulationKind": "OFFLINE_SIMULATION_FROM_SAVED_OUTPUTS_ONLY",
            "isNewLiveEvaluation": False,
            "accuracyImprovementClaimAllowed": False,
            "oocAnalysis": analysis,
            "externalDevOfflineSimulations": {
                "P1_INDEPENDENT_FIRST_LOCK_UNKNOWN": sim_ext_p1,
                "P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE": sim_ext_p2,
            },
        }
        if args.internal_predictions is not None:
            payload["internalPilotOfflineSimulations"] = {
                "P1_INDEPENDENT_FIRST_LOCK_UNKNOWN": simulate_dev_policy_from_saved_runs(
                    predictions_path=args.internal_predictions,
                    policy_name="P1_INDEPENDENT_FIRST_LOCK_UNKNOWN",
                ),
                "P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE": simulate_dev_policy_from_saved_runs(
                    predictions_path=args.internal_predictions,
                    policy_name="P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE",
                ),
            }
        _atomic_write_json(args.out_json, payload)
        print(json.dumps({
            "outJson": str(args.out_json),
            "focusCaseCount": analysis["focusCaseCount"],
            "p1ExtKnown": sim_ext_p1["metrics"]["known_correct_top1_count"],
            "p1ExtOocFar": sim_ext_p1["metrics"]["out_of_catalog_false_acceptance_rate"],
            "p2ExtKnown": sim_ext_p2["metrics"]["known_correct_top1_count"],
            "p2ExtOocFar": sim_ext_p2["metrics"]["out_of_catalog_false_acceptance_rate"],
        }))
        return 0
    if args.cmd == "prepare-p2-dev-experiment":
        out = prepare_p2_dev_experiment_artifacts(
            coco_root=args.coco_root,
            dev_manifest_path=args.dev_manifest,
            dev_predictions_path=args.dev_predictions,
            analyzed_manifest_paths=args.analyzed_manifests,
            out_dir=args.out_dir,
            sheets_dir=args.sheets_dir,
            sampling_seed=args.sampling_seed,
        )
        print(json.dumps(out))
        return 0
    if args.cmd == "p2-dry-run":
        res = run_p2_dev_experiment(
            manifest_path=args.manifest,
            images_root=args.images_root,
            replay_predictions_path=args.replay_predictions,
            output_dir=args.output_root,
            run_id=args.run_id,
            analyzed_manifest_paths=args.analyzed_manifests or None,
            reuse_stage1_as_a_v2=bool(args.reuse_stage1_as_a_v2),
            allow_live_api=False,
            offline_mock_mode=True,
        )
        print(json.dumps({
            "runDir": res["run_dir"],
            "caseCount": res["summary"]["case_count"],
            "p2CostAndRouting": res["summary"]["p2_two_stage_cost_and_routing"],
            "disjointnessCheck": res["summary"]["disjointness_check"],
        }))
        return 0
    if args.cmd == "prepare-h1-a-v2-1":
        out = prepare_h1_a_v2_1_experiment_artifacts(
            manifest_path=args.manifest,
            baseline_stage1_predictions_path=args.baseline_predictions,
            images_root=args.images_root,
            out_dir=args.out_dir,
            max_budget_usd=args.max_budget_usd,
            max_requests=args.max_requests,
        )
        print(json.dumps(out))
        return 0
    if args.cmd == "h1-a-v2-1-dry-run":
        res = run_h1_a_v2_1_experiment(
            manifest_path=args.manifest,
            images_root=args.images_root,
            baseline_stage1_predictions_path=args.baseline_predictions,
            output_dir=args.output_root,
            run_id=args.run_id,
            analyzed_manifest_paths=args.analyzed_manifests or None,
            allow_live_api=False,
            offline_mock_mode=True,
        )
        print(json.dumps({
            "runDir": res["run_dir"],
            "evidenceKind": res["summary"]["evidence_kind"],
            "h1Evaluation": res["summary"]["h1_evaluation"],
        }))
        return 0
    if args.cmd == "h1-a-v2-1-live":
        res = run_h1_a_v2_1_experiment(
            manifest_path=args.manifest,
            images_root=args.images_root,
            baseline_stage1_predictions_path=args.baseline_predictions,
            output_dir=args.output_root,
            run_id=args.run_id,
            analyzed_manifest_paths=args.analyzed_manifests or None,
            model_id=args.model,
            image_detail=args.detail,
            max_budget_usd=args.max_budget_usd,
            max_requests=args.max_requests,
            allow_live_api=args.allow_live_api,
            offline_mock_mode=False,
            resume=args.resume,
        )
        print(json.dumps({
            "runDir": res["run_dir"],
            "evidenceKind": res["summary"]["evidence_kind"],
            "h1Evaluation": res["summary"]["h1_evaluation"],
            "budget": res["summary"]["budget"],
        }))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
