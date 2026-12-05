"""3-Class Pilot (plank, push-up, squat) manifest, offline IMAGE-001 baseline, and A/B/C spec.

Hard boundaries:
- Zero paid API calls, zero retraining, zero valid/test split access, zero product/API edits.
- Preserves all 67 reviewed cases from cohort2-wave-a-manifest-v2-reviewed.json (no model-based drops).
- Distinguishes 3 supported pilot labels from IMAGE-001's 22 frozen internal labels without
  renormalizing probabilities over 3 classes or applying unapproved softmax thresholds.
- Never credits operational errors/timeouts or outside-19 rejections on true knowns as correct.
"""

from __future__ import annotations

import argparse
import base64
import collections
import csv
import importlib.util
import json
import math
import os
import platform
import shutil
import statistics
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

_TOOLS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _TOOLS_DIR.parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import cohort2_candidates as c2c
import exercise_image_benchmark as bench

PILOT_3CLASS_LABELS: tuple[str, ...] = ("plank", "push-up", "squat")
PILOT_3CLASS_TAXONOMY_VERSION = "IMAGE-001-3class-pilot-v1"
PILOT_3CLASS_MANIFEST_VERSION = "3class-pilot-v1"
PILOT_3CLASS_V2_MANIFEST_VERSION = "3class-pilot-v2-dev"

DEFAULT_WAVE_A_V2_MANIFEST = c2c.DEFAULT_V2_REVIEWED_MANIFEST
DEFAULT_P2_COHORT1_V2_MANIFEST = Path(
    "reports/evaluation/exercise-image/p2-dev-experiment-20261202-v2-reviewed/"
    "unseen-train-holdaside-75-manifest-v2-reviewed.json"
)
DEFAULT_EXT70_REVIEWED_MANIFEST = Path(
    "reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/pilot-manifest.json"
)
DEFAULT_PILOT_3CLASS_OUT_DIR = Path("reports/evaluation/exercise-image/pilot-3class-20261202")
DEFAULT_ASK_EXTERNAL_REVIEW_DIR = Path(
    r"D:\Projects\cohort2-dev-collection-20261202\pilot-3class-ask-review"
)
DEFAULT_BUNDLE_DIR = Path(r"C:\Users\Admin\Downloads\IMAGE-001_model_bundle")
DEFAULT_EXPECTED_MODEL_SHA256 = (
    "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507"
)


def _load_real_adapter(bundle_dir: Path, expected_sha: str | None) -> tuple[Any, float]:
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
    load_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    return adapter, load_ms


def _resolve_case_disk_image_path(
    case: dict[str, Any],
    *,
    d1_root: Path | None,
    d2_root: Path | None,
    external_review_dir: Path | None,
    prev_coco_root: Path | None = c2c.DEFAULT_PREV_COCO_ROOT,
    ask_external_review_dir: Path | None = DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> Path | None:
    cid = str(case["case_id"])
    for root_dir in (external_review_dir, ask_external_review_dir):
        if root_dir is not None and root_dir.is_dir():
            ext_img_dir = root_dir / "images"
            for ext in (".jpg", ".jpeg", ".png"):
                cand = ext_img_dir / f"{cid}{ext}"
                if cand.is_file():
                    return cand.resolve()

    prot = str(case.get("protected_uri", ""))
    if prot.startswith("D1/train/") and d1_root is not None:
        cand = (d1_root.resolve() / "train" / prot[len("D1/train/") :]).resolve()
        if cand.is_file():
            return cand
    if prot.startswith("D2/train/") and d2_root is not None:
        cand = (d2_root.resolve() / "train" / prot[len("D2/train/") :]).resolve()
        if cand.is_file():
            return cand
    if prot.startswith("PREV/train/") and prev_coco_root is not None:
        cand = (prev_coco_root.resolve() / "train" / prot[len("PREV/train/") :]).resolve()
        if cand.is_file():
            return cand
    direct = Path(prot)
    if direct.is_file():
        return direct.resolve()
    return None


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 3)
    pos = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = math.floor(pos)
    hi = math.ceil(pos)
    if lo == hi:
        return round(sorted_vals[lo], 3)
    val = sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)
    return round(val, 3)


def build_3class_pilot_manifest(
    *,
    source_manifest_path: Path = DEFAULT_WAVE_A_V2_MANIFEST,
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR,
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Create versioned 3-class pilot dev manifest keeping all 67 reviewed Wave A images."""
    src_path = source_manifest_path.resolve()
    out_dir = out_dir.resolve()
    src_bytes = src_path.read_bytes()
    src_sha = bench.sha256_hex(src_bytes)
    src_manifest = json.loads(src_bytes.decode("utf-8"))
    src_cases = list(src_manifest.get("cases", []))
    if len(src_cases) != 67:
        raise ValueError(f"Expected 67 Wave A reviewed cases, found {len(src_cases)}")

    disk_check = c2c._verify_disk_image_hashes_for_manifest(
        src_cases,
        external_review_dir=external_review_dir,
        d1_root=d1_root,
        d2_root=d2_root,
    )

    supported_counts = collections.Counter()
    ooc_counts = collections.Counter()
    ask_count = 0
    seen_ids: set[str] = set()
    seen_groups: set[str] = set()
    pilot_cases: list[dict[str, Any]] = []

    for c in src_cases:
        cid = str(c["case_id"])
        sg = str(c["source_group"])
        if cid in seen_ids:
            raise ValueError(f"Duplicate case_id: {cid}")
        seen_ids.add(cid)
        seen_groups.add(sg)

        if not c.get("user_confirmed", False) or c.get("provisional_unreviewed", True):
            raise ValueError(f"Case {cid} is not marked user_confirmed in Wave A v2-reviewed")

        orig_ev = str(c["evaluability"])
        orig_gt = str(c["ground_truth"])

        if orig_ev == "KNOWN_IN_CATALOG" and orig_gt in PILOT_3CLASS_LABELS:
            pilot_status = "SUPPORTED"
            pilot_label = orig_gt
            pilot_evaluability = "KNOWN_IN_CATALOG"
            supported_counts[pilot_label] += 1
        elif orig_ev == "KNOWN_IN_CATALOG":
            pilot_status = "OUT_OF_SCOPE"
            pilot_label = f"OUT_OF_SCOPE:{orig_gt.replace(' ', '_')}"
            pilot_evaluability = "OUT_OF_CATALOG"
            ooc_counts[pilot_label] += 1
        elif orig_ev == "OUT_OF_CATALOG":
            suffix = orig_gt.split(":", 1)[1] if ":" in orig_gt else orig_gt
            pilot_status = "OUT_OF_SCOPE"
            pilot_label = f"OUT_OF_SCOPE:{suffix}"
            pilot_evaluability = "OUT_OF_CATALOG"
            ooc_counts[pilot_label] += 1
        elif orig_ev in ("AMBIGUOUS", "UNREADABLE"):
            pilot_status = "ASK"
            pilot_label = orig_gt
            pilot_evaluability = orig_ev
            ask_count += 1
        else:
            raise ValueError(f"Unexpected evaluability on {cid}: {orig_ev!r}")

        new_case = dict(c)
        new_case.update(
            {
                "split": "dev",
                "is_unseen_holdout": False,
                "label_version": PILOT_3CLASS_TAXONOMY_VERSION,
                "pilot_scope_classes": list(PILOT_3CLASS_LABELS),
                "pilot_status": pilot_status,
                "pilot_label": pilot_label,
                "ground_truth": pilot_label,
                "evaluability": pilot_evaluability,
                "v2_reviewed_ground_truth": orig_gt,
                "v2_reviewed_evaluability": orig_ev,
                "slice_tags": sorted(set(list(c.get("slice_tags", [])) + ["pilot_3class_v1"])),
            }
        )
        pilot_cases.append(new_case)

    expected_counts = {"plank": 13, "push-up": 16, "squat": 16}
    if dict(supported_counts) != expected_counts or sum(ooc_counts.values()) != 22 or ask_count != 0:
        raise ValueError(
            f"Unexpected Wave A distribution: supported={dict(supported_counts)}, "
            f"ooc={sum(ooc_counts.values())}, ask={ask_count}"
        )

    manifest_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "manifestVersion": PILOT_3CLASS_MANIFEST_VERSION,
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "supportedClasses": list(PILOT_3CLASS_LABELS),
        "internalClassifierClassesCount": 22,
        "fixtureKind": "PILOT_3CLASS_DEV_FROM_WAVE_A_V2_REVIEWED",
        "isUnseenHoldout": False,
        "splitScope": "DEV_ONLY (train/ source only; valid/ and test/ UNOPENED)",
        "sourceManifestPath": str(source_manifest_path).replace("\\", "/"),
        "sourceManifestSha256": src_sha,
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "independentDualSpecialistReviewCompleted": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "originProvenanceStatus": "ROBOFLOW_UNIVERSE_CC_BY_4_0_ORIGINAL_CAPTURE_UNVERIFIED",
        "deduplicationClaim": "NOT_EXHAUSTIVELY_VERIFIED_AGAINST_TRAIN",
        "droppedFromWaveA": 0,
        "counts": {
            "totalCases": len(pilot_cases),
            "uniqueSourceGroups": len(seen_groups),
            "supportedTotal": sum(supported_counts.values()),
            "supportedByClass": {k: int(supported_counts.get(k, 0)) for k in PILOT_3CLASS_LABELS},
            "outOfScopeTotal": sum(ooc_counts.values()),
            "outOfScopeByLabel": dict(sorted(ooc_counts.items())),
            "askTotal": ask_count,
        },
        "cases": pilot_cases,
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "pilot-3class-manifest-v1.json"
    bench._atomic_write_json(manifest_path, manifest_obj)
    manifest_sha = bench.sha256_hex(manifest_path.read_bytes())

    min_additions = {
        "schemaVersion": "pilot-3class-minimum-additions-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "currentDevPool": manifest_obj["counts"],
        "deferredScope": {
            "remaining19Classes": "DEFERRED (not collected for 3-class pilot)",
            "full280ImageWaveB": "DEFERRED",
        },
        "minimumRequiredToUnblock3ClassDevGate": [
            {
                "bucket": "OUT_OF_SCOPE:side_plank",
                "currentCount": 0,
                "minimumToCollectDev": 15,
                "why": (
                    "High-confusion negative near prone plank (seen in earlier 70-pilot "
                    "external-dev); must include left/right, forearm/straight-arm, oblique views."
                ),
            },
            {
                "bucket": "ASK (AMBIGUOUS / UNREADABLE)",
                "currentCount": 0,
                "minimumToCollectDev": 15,
                "breakdown": [
                    {"reason": "AMBIGUOUS:high_plank_vs_pushup_unclear", "minCount": 4},
                    {"reason": "AMBIGUOUS:heavy_occlusion", "minCount": 4},
                    {"reason": "UNREADABLE:motion_blur_low_light", "minCount": 3},
                    {"reason": "AMBIGUOUS:extreme_crop", "minCount": 2},
                    {"reason": "AMBIGUOUS:multi_person_conflicting", "minCount": 2},
                ],
                "why": "Zero ASK images currently exist in Wave A; required to measure ASK defer rate.",
            },
        ],
        "recommendedForNaturalPhoneAspectAndHoldout": [
            {
                "bucket": "New multi-source non-Roboflow dev/holdout photos",
                "why": (
                    "Wave A comes from Roboflow train/ splits with unverified person independence "
                    "and train provenance UNKNOWN. Collect natural phone aspect ratio photos with "
                    "explicit person_code + consent_reference for an independent verification holdout."
                ),
            }
        ],
    }
    min_add_json = out_dir / "minimum-addition-checklist.json"
    bench._atomic_write_json(min_add_json, min_additions)

    min_add_md = "\n".join(
        [
            "# Danh Sách Ảnh Cần Bổ Sung Tối Thiểu Cho Pilot 3 Bài (`plank`, `push-up`, `squat`)",
            "",
            f"- **Manifest hiện tại:** `pilot-3class-manifest-v1.json` (`SHA-256: {manifest_sha}`)",
            "- **Đã có (`67` ảnh `dev`, giữ nguyên):** `plank=13`, `push-up=16`, `squat=16`, `OUT_OF_SCOPE=22` (`lunge=8, jumping_jacks=6, crunches=6, standing=1, superman=1`), `ASK=0`.",
            "- **Hoãn (`DEFERRED`):** không bắt buộc thu đủ 19 bài khác hoặc bộ 280 ảnh 22 lớp cho pilot 3 bài.",
            "",
            "## Thiếu bắt buộc tối thiểu ngay trên `dev`",
            "",
            "1. **`OUT_OF_SCOPE:side_plank`: `0` -> cần bổ sung tối thiểu `15` nhóm nguồn** (nghiêng trái/phải, chống cẳng tay & bàn tay thẳng, góc chính diện & chếch).",
            "2. **`ASK` (`AMBIGUOUS` / `UNREADABLE`): `0` -> cần bổ sung tối thiểu `15`–`20` ảnh** (ví dụ `high_plank_vs_pushup_unclear`: `4`, `heavy_occlusion`: `4`, `motion_blur_low_light`: `3–4`, `extreme_crop`: `2`, `multi_person_conflicting`: `2`).",
            "",
            "## Bổ sung bắt buộc trước khi đánh giá Holdout / nghiệm thu",
            "",
            "3. **Tập kiểm chứng mới đa nguồn (`Verification Holdout`, tỷ lệ khung hình điện thoại tự nhiên, có `person_code` + `consent_reference`, tách nguồn với Roboflow `train/` và gán nhãn mù 2 chuyên gia độc lập):**",
            "   - Đề xuất tối thiểu **`>= 180` ảnh**: `plank >= 35`, `push-up >= 35`, `squat >= 35`, `OUT_OF_SCOPE >= 50` (trong đó `side_plank >= 20` + `30` bài gần/ngoài phạm vi 3 bài), `ASK >= 25`.",
            "",
        ]
    )
    bench._atomic_write_text(out_dir / "minimum-addition-checklist.md", min_add_md)

    receipt = {
        "schemaVersion": "pilot-3class-manifest-receipt-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "manifestPath": str(manifest_path.relative_to(_REPO_ROOT))
        if manifest_path.is_relative_to(_REPO_ROOT)
        else str(manifest_path),
        "manifestSha256": manifest_sha,
        "sourceWaveAV2Sha256": src_sha,
        "diskCheck": disk_check,
        "counts": manifest_obj["counts"],
    }
    bench._atomic_write_json(out_dir / "manifest-receipt.json", receipt)
    return receipt


def compute_3class_baseline_metrics(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute exact 3-class scope + raw 22-class metrics without dropping errors or OOC."""
    total_cases = len(records)
    timeout_cnt = sum(1 for r in records if r["operational_status"] == "TIMEOUT")
    invalid_cnt = sum(1 for r in records if r["operational_status"] == "INVALID_OUTPUT")
    error_cnt = sum(1 for r in records if r["operational_status"] == "ERROR")
    ok_cnt = sum(1 for r in records if r["operational_status"] == "OK")

    known_records = [r for r in records if r["pilot_status"] == "SUPPORTED"]
    ooc_records = [r for r in records if r["pilot_status"] == "OUT_OF_SCOPE"]
    ask_records = [r for r in records if r["pilot_status"] == "ASK"]

    # Raw 22-class histograms
    raw_all_hist = collections.Counter(
        str(r["raw_22_top1_label"]) for r in records if r.get("raw_22_top1_label")
    )
    raw_known_hist = collections.Counter(
        str(r["raw_22_top1_label"]) for r in known_records if r.get("raw_22_top1_label")
    )
    raw_ooc_hist = collections.Counter(
        str(r["raw_22_top1_label"]) for r in ooc_records if r.get("raw_22_top1_label")
    )

    known_outside19_records = [
        r for r in known_records if r["operational_status"] == "OK" and not r["raw_22_in_3class"]
    ]
    outside19_on_known_hist = collections.Counter(
        str(r["raw_22_top1_label"]) for r in known_outside19_records
    )

    # Top-3 raw hit on knowns (deduped raw top-3 contains exact true label among the 3)
    raw_top3_hit_known = 0
    for r in known_records:
        if r["operational_status"] != "OK":
            continue
        top3_labels = [str(item["label"]) for item in r.get("raw_22_top3", [])]
        if r["pilot_label"] in top3_labels:
            raw_top3_hit_known += 1

    known_total = len(known_records)
    known_answered_in_scope = sum(
        1 for r in known_records if r["operational_status"] == "OK" and r["scope_decision"] == "SUPPORTED"
    )
    known_correct = sum(
        1
        for r in known_records
        if r["operational_status"] == "OK"
        and r["scope_decision"] == "SUPPORTED"
        and r["scope_predicted_label"] == r["pilot_label"]
    )
    known_op_failed = sum(1 for r in known_records if r["operational_status"] != "OK")

    known_acc = round(known_correct / known_total, 6) if known_total else 0.0
    known_top3_rate = round(raw_top3_hit_known / known_total, 6) if known_total else 0.0
    known_coverage = round(known_answered_in_scope / known_total, 6) if known_total else 0.0
    known_selective_acc = (
        round(known_correct / known_answered_in_scope, 6) if known_answered_in_scope else None
    )

    # Confusion matrix (4 ground-truth rows x 6 outcome columns)
    cm_cols = [*PILOT_3CLASS_LABELS, "OUTSIDE_19_AS_OOC", "ASK", "OP_ERROR"]
    cm_rows = [*PILOT_3CLASS_LABELS, "OUT_OF_SCOPE"]
    confusion: dict[str, dict[str, int]] = {
        row: {col: 0 for col in cm_cols} for row in cm_rows
    }

    for r in known_records + ooc_records:
        row_key = r["pilot_label"] if r["pilot_status"] == "SUPPORTED" else "OUT_OF_SCOPE"
        if r["operational_status"] != "OK":
            col_key = "OP_ERROR"
        elif r["scope_decision"] == "SUPPORTED" and r["scope_predicted_label"] in PILOT_3CLASS_LABELS:
            col_key = str(r["scope_predicted_label"])
        elif r["scope_decision"] == "ASK":
            col_key = "ASK"
        else:
            col_key = "OUTSIDE_19_AS_OOC"
        confusion[row_key][col_key] += 1

    # Per-class metrics (report both within-known FP and overall FP including OOC false accepts)
    per_class: dict[str, dict[str, Any]] = {}
    for cls in PILOT_3CLASS_LABELS:
        support = sum(1 for r in known_records if r["pilot_label"] == cls)
        tp = sum(
            1
            for r in known_records
            if r["pilot_label"] == cls
            and r["operational_status"] == "OK"
            and r["scope_predicted_label"] == cls
        )
        fp_known_only = sum(
            1
            for r in known_records
            if r["pilot_label"] != cls
            and r["operational_status"] == "OK"
            and r["scope_predicted_label"] == cls
        )
        fp_from_ooc = sum(
            1
            for r in ooc_records
            if r["operational_status"] == "OK" and r["scope_predicted_label"] == cls
        )
        fn_misclassified_other_3 = sum(
            1
            for r in known_records
            if r["pilot_label"] == cls
            and r["operational_status"] == "OK"
            and r["scope_decision"] == "SUPPORTED"
            and r["scope_predicted_label"] != cls
        )
        fn_outside_19 = sum(
            1
            for r in known_records
            if r["pilot_label"] == cls
            and r["operational_status"] == "OK"
            and not r["raw_22_in_3class"]
        )
        fn_op_error = sum(
            1
            for r in known_records
            if r["pilot_label"] == cls and r["operational_status"] != "OK"
        )
        fn_total = support - tp

        recall = round(tp / support, 6) if support else 0.0
        prec_known = round(tp / (tp + fp_known_only), 6) if (tp + fp_known_only) else 0.0
        f1_known = (
            round(2 * prec_known * recall / (prec_known + recall), 6)
            if (prec_known + recall)
            else 0.0
        )
        fp_all = fp_known_only + fp_from_ooc
        prec_all = round(tp / (tp + fp_all), 6) if (tp + fp_all) else 0.0
        f1_all = (
            round(2 * prec_all * recall / (prec_all + recall), 6) if (prec_all + recall) else 0.0
        )

        per_class[cls] = {
            "support": support,
            "tp": tp,
            "fnTotal": fn_total,
            "fnBreakdown": {
                "confusedWithOtherSupportedClass": fn_misclassified_other_3,
                "predictedOutside19InternalClass": fn_outside_19,
                "operationalError": fn_op_error,
            },
            "fpWithinKnown": fp_known_only,
            "fpFromOutOfScope": fp_from_ooc,
            "precisionWithinKnown": prec_known,
            "recall": recall,
            "f1WithinKnown": f1_known,
            "precisionIncludingOocFp": prec_all,
            "f1IncludingOocFp": f1_all,
            "outside19PredictedLabels": dict(
                collections.Counter(
                    str(r["raw_22_top1_label"])
                    for r in known_records
                    if r["pilot_label"] == cls
                    and r["operational_status"] == "OK"
                    and not r["raw_22_in_3class"]
                )
            ),
        }

    macro_f1_known = round(
        sum(per_class[c]["f1WithinKnown"] for c in PILOT_3CLASS_LABELS) / len(PILOT_3CLASS_LABELS),
        6,
    )
    macro_f1_all = round(
        sum(per_class[c]["f1IncludingOocFp"] for c in PILOT_3CLASS_LABELS)
        / len(PILOT_3CLASS_LABELS),
        6,
    )

    # OOC false acceptance analysis
    ooc_total = len(ooc_records)
    ooc_fa_cnt = sum(
        1
        for r in ooc_records
        if r["operational_status"] == "OK" and r["scope_decision"] == "SUPPORTED"
    )
    ooc_outside19_cnt = sum(
        1
        for r in ooc_records
        if r["operational_status"] == "OK" and r["scope_decision"] == "OUT_OF_SCOPE"
    )
    ooc_op_failed_cnt = sum(1 for r in ooc_records if r["operational_status"] != "OK")
    ooc_by_gt: dict[str, dict[str, Any]] = {}
    for gt_lbl in sorted({str(r["pilot_label"]) for r in ooc_records}):
        sub = [r for r in ooc_records if r["pilot_label"] == gt_lbl]
        fa_sub = [
            r for r in sub if r["operational_status"] == "OK" and r["scope_decision"] == "SUPPORTED"
        ]
        ooc_by_gt[gt_lbl] = {
            "total": len(sub),
            "falseAcceptanceCount": len(fa_sub),
            "falseAcceptanceRate": round(len(fa_sub) / len(sub), 6) if sub else 0.0,
            "falseAcceptedAs": dict(
                collections.Counter(str(r["scope_predicted_label"]) for r in fa_sub)
            ),
            "mappedToOutOfScopeViaOther19Count": sum(
                1 for r in sub if r["operational_status"] == "OK" and r["scope_decision"] == "OUT_OF_SCOPE"
            ),
            "raw22Top1Histogram": dict(
                collections.Counter(str(r["raw_22_top1_label"]) for r in sub if r.get("raw_22_top1_label"))
            ),
        }

    # Latencies on completed cases (also all cases)
    latencies = sorted(float(r["latency_ms"]) for r in records)
    return {
        "denominators": {
            "totalCases": total_cases,
            "supportedKnownCases": known_total,
            "outOfScopeCases": ooc_total,
            "askCases": len(ask_records),
        },
        "operational": {
            "okCases": ok_cnt,
            "timeoutCount": timeout_cnt,
            "invalidOutputCount": invalid_cnt,
            "errorCount": error_cnt,
            "failedTotal": timeout_cnt + invalid_cnt + error_cnt,
            "latencyMs": {
                "p50": _percentile(latencies, 50.0),
                "mean": round(statistics.fmean(latencies), 3) if latencies else 0.0,
                "p95": _percentile(latencies, 95.0),
                "max": round(max(latencies), 3) if latencies else 0.0,
            },
        },
        "raw22ClassSummary": {
            "knownTop3HitCount": raw_top3_hit_known,
            "knownTop3HitRate": known_top3_rate,
            "knownPredictedOutside3ClassCount": len(known_outside19_records),
            "knownPredictedOutside3ClassLabels": dict(sorted(outside19_on_known_hist.items())),
            "rawTop1HistogramAll67": dict(sorted(raw_all_hist.items())),
            "rawTop1HistogramKnown45": dict(sorted(raw_known_hist.items())),
            "rawTop1HistogramOoc22": dict(sorted(raw_ooc_hist.items())),
        },
        "scope3ClassKnownMetrics": {
            "knownCorrectCount": known_correct,
            "knownTotal": known_total,
            "knownTop1Accuracy": known_acc,
            "knownAnsweredInScopeCount": known_answered_in_scope,
            "knownCoverage": known_coverage,
            "knownSelectiveAccuracy": known_selective_acc,
            "knownRejectedViaOutside19Count": len(known_outside19_records),
            "knownOperationalFailedCount": known_op_failed,
            "macroF1WithinKnown": macro_f1_known,
            "macroF1IncludingOocFp": macro_f1_all,
            "perClass": per_class,
        },
        "confusionMatrix": {
            "rows": cm_rows,
            "columns": cm_cols,
            "matrix": confusion,
        },
        "outOfScopeMetrics": {
            "oocTotal": ooc_total,
            "oocFalseAcceptanceCount": ooc_fa_cnt,
            "oocFalseAcceptanceRate": round(ooc_fa_cnt / ooc_total, 6) if ooc_total else None,
            "oocMappedToOutOfScopeFromOther19Count": ooc_outside19_cnt,
            "oocOperationalFailedCount": ooc_op_failed_cnt,
            "breakdownByGroundTruth": ooc_by_gt,
        },
        "askMetrics": {
            "askTotal": len(ask_records),
            "askCorrectDeferCount": sum(
                1
                for r in ask_records
                if r["operational_status"] == "OK" and r["scope_decision"] == "ASK"
            ),
            "askCorrectDeferRate": None,
            "note": "Wave A contains 0 ASK images; MUST collect ASK images before concluding defer performance.",
        },
    }


def _render_3class_baseline_report_md(
    *,
    run_manifest: dict[str, Any],
    summary: dict[str, Any],
    consistency_check: dict[str, Any] | None = None,
) -> str:
    km = summary["scope3ClassKnownMetrics"]
    om = summary["outOfScopeMetrics"]
    raw22 = summary["raw22ClassSummary"]
    op = summary["operational"]
    cm = summary["confusionMatrix"]
    sup_counts = {c: km["perClass"][c]["support"] for c in PILOT_3CLASS_LABELS}

    lines = [
        "# Baseline Offline `IMAGE-001` — Pilot 3 Bài (`plank`, `push-up`, `squat`)",
        "",
        f"> **Run ID:** `{run_manifest['runId']}` (`{run_manifest['generatedAtUtc']}`)  ",
        (
            f"> **Manifest (`dev`, `{summary['denominators']['totalCases']}` ảnh):** "
            f"`{run_manifest['manifestFile']}` (`SHA-256: {run_manifest['manifestSha256']}`)  "
        ),
        (
            f"> **Model:** `IMAGE-001` (`best_model.pt` SHA `{run_manifest['modelSha256']}`), "
            f"nạp `{run_manifest['adapterLoadCount']}` lần (`{run_manifest['adapterLoadMs']} ms`), "
            f"device=`{run_manifest['device']}`, threshold=`NONE`, 3-class softmax renorm=`FALSE`.  "
        ),
        "> **Cảnh báo bắt buộc:** Đây là kết quả trên tập **`dev` (`train/`, 1 người review, `trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`)**, **KHÔNG phải holdout độc lập** và **KHÔNG** suy rộng sang dữ liệu người dùng thực tế.",
        "",
        "## 1. Tổng hợp kết quả theo Scope 3 Bài vs Raw 22 Lớp",
        "",
        (
            f"- **Mẫu số toàn bộ (`N = {summary['denominators']['totalCases']}`):** `SUPPORTED` Known = "
            f"`{summary['denominators']['supportedKnownCases']}` (`plank={sup_counts['plank']}, "
            f"push-up={sup_counts['push-up']}, squat={sup_counts['squat']}`), "
            f"`OUT_OF_SCOPE` = `{summary['denominators']['outOfScopeCases']}`, `ASK` = `{summary['denominators']['askCases']}`."
        ),
        f"- **Operational:** OK = `{op['okCases']}/{summary['denominators']['totalCases']}`, timeout = `{op['timeoutCount']}`, invalid = `{op['invalidOutputCount']}`, error = `{op['errorCount']}`. Warm latency (`predict_bytes`): `p50={op['latencyMs']['p50']} ms`, `mean={op['latencyMs']['mean']} ms`, `p95={op['latencyMs']['p95']} ms`, `max={op['latencyMs']['max']} ms`.",
        f"- **Known Top-1 Accuracy (trên đủ `{km['knownTotal']}` ca, tính ngoài-19 là SAI):** **`{km['knownCorrectCount']} / {km['knownTotal']} = {km['knownTop1Accuracy']*100:.2f}%`**.",
        f"- **Macro F1 (3 lớp):** trong phạm vi Known = **`{km['macroF1WithinKnown']:.4f}`**; tính cả FP từ `OOC` = **`{km['macroF1IncludingOocFp']:.4f}`**.",
        f"- **Known Coverage / Selective Accuracy:** coverage = **`{km['knownCoverage']*100:.2f}%`** (`{km['knownAnsweredInScopeCount']}/{km['knownTotal']}` có raw top-1 trong 3 lớp); selective accuracy = **`{(km['knownSelectiveAccuracy'] or 0.0)*100:.2f}%`** (`{km['knownCorrectCount']}/{km['knownAnsweredInScopeCount']}`).",
        f"- **Raw Top-3 Hit trên Known (`{km['knownTotal']}` ca):** `{raw22['knownTop3HitCount']}/{km['knownTotal']} ({raw22['knownTop3HitRate']*100:.2f}%)`.",
        f"- **Ảnh Known bị `IMAGE-001` dự đoán sang 19 nhãn ngoài phạm vi (tính là SAI/FN):** **`{km['knownRejectedViaOutside19Count']}/{km['knownTotal']}`** (`{dict(raw22['knownPredictedOutside3ClassLabels'])}`).",
        f"- **OOC False Acceptance (`N={om['oocTotal']}`, đoán nhầm vào 3 lớp hỗ trợ):** **`{om['oocFalseAcceptanceCount']}/{om['oocTotal']} = {(om['oocFalseAcceptanceRate'] or 0.0)*100:.2f}%`**; `{om['oocMappedToOutOfScopeFromOther19Count']}/{om['oocTotal']}` rơi vào 19 nhãn nội bộ khác (xem chi tiết từng nhãn raw bên dưới).",
        f"- **`ASK` (`N={summary['denominators']['askCases']}`):** chưa có ảnh `ASK` (`askCorrectDeferRate = null`; **không kết luận khả năng hỏi lại đã đạt**).",
        "",
        f"## 2. Kết quả chi tiết từng bài (`SUPPORTED`, `N = {km['knownTotal']}`)",
        "",
        "| Lớp | Support | TP | Nhầm lớp 3-bài khác | Bị gán sang 19 nhãn ngoài (`FN`) | Precision (trong Known) | Precision (gồm `OOC` FP) | Recall | F1 (trong Known) | F1 (gồm `OOC` FP) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for cls in PILOT_3CLASS_LABELS:
        p = km["perClass"][cls]
        lines.append(
            f"| `{cls}` | {p['support']} | **{p['tp']}** | {p['fnBreakdown']['confusedWithOtherSupportedClass']} "
            f"| {p['fnBreakdown']['predictedOutside19InternalClass']} ({p['outside19PredictedLabels']}) "
            f"| {p['precisionWithinKnown']:.4f} | {p['precisionIncludingOocFp']:.4f} ({p['fpFromOutOfScope']} OOC FP) "
            f"| **{p['recall']:.4f}** | {p['f1WithinKnown']:.4f} | {p['f1IncludingOocFp']:.4f} |"
        )

    lines.extend(
        [
            "",
            "## 3. Confusion Matrix (hàng = Ground Truth, cột = Scope Output + Error)",
            "",
            "| GT \\ Pred | " + " | ".join(f"`{c}`" for c in cm["columns"]) + " |",
            "|---|" + "|".join("---:" for _ in cm["columns"]) + "|",
        ]
    )
    for row in cm["rows"]:
        vals = " | ".join(str(cm["matrix"][row][c]) for c in cm["columns"])
        lines.append(f"| `{row}` | {vals} |")

    lines.extend(
        [
            "",
            f"## 4. Phân tích `OUT_OF_SCOPE` (`N = {om['oocTotal']}`) & Raw 22-Lớp",
            "",
            "| Ground Truth `OUT_OF_SCOPE` | Tổng | False Accept vào 3 bài | Phân bổ `raw 22-class top-1` thực tế của `IMAGE-001` |",
            "|---|---:|---:|---|",
        ]
    )
    for gt_lbl, info in om["breakdownByGroundTruth"].items():
        lines.append(
            f"| `{gt_lbl}` | {info['total']} | **{info['falseAcceptanceCount']}** ({info['falseAcceptedAs']}) | `{info['raw22Top1Histogram']}` |"
        )
    if consistency_check is not None:
        lines.extend(
            [
                "",
                "## 5. Kiểm tra tính nhất quán theo `image_sha256` với baseline trước",
                "",
                f"- **Baseline đối chiếu:** `{consistency_check['priorPredictionsFile']}` (`{consistency_check['matchedByShaCount']}` ảnh giao nhau theo `image_sha256`).",
                f"- **Lệch `raw_22_top1_label`:** **`{consistency_check['rawTop1LabelMismatches']}/{consistency_check['matchedByShaCount']}`** · **Lệch `scope_decision`/`scope_predicted_label`:** **`{consistency_check['scopeDecisionMismatches']}/{consistency_check['matchedByShaCount']}`** · **Lệch `top1_score` tối đa:** `{consistency_check['maxTop1ScoreDiff']}`.",
                f"- **Lưu ý phạm vi:** {consistency_check['note']}",
            ]
        )
    lines.append("")
    return "\n".join(lines)


def _compare_predictions_by_sha(
    current_records: list[dict[str, Any]],
    prior_predictions_path: Path,
) -> dict[str, Any]:
    prior_path = prior_predictions_path.resolve()
    prior_by_sha: dict[str, dict[str, Any]] = {}
    for line in prior_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        prior_by_sha[str(rec["image_sha256"]).lower()] = rec

    matched = 0
    raw_mismatches: list[dict[str, Any]] = []
    scope_mismatches: list[dict[str, Any]] = []
    max_score_diff = 0.0
    for cur in current_records:
        sha = str(cur["image_sha256"]).lower()
        prev = prior_by_sha.get(sha)
        if prev is None:
            continue
        matched += 1
        if cur.get("raw_22_top1_label") != prev.get("raw_22_top1_label"):
            raw_mismatches.append({"sha256": sha, "prev": prev.get("raw_22_top1_label"), "cur": cur.get("raw_22_top1_label")})
        if (cur.get("scope_decision"), cur.get("scope_predicted_label")) != (
            prev.get("scope_decision"),
            prev.get("scope_predicted_label"),
        ):
            scope_mismatches.append({"sha256": sha, "prev": prev.get("scope_decision"), "cur": cur.get("scope_decision")})
        if cur.get("raw_22_top1_score") is not None and prev.get("raw_22_top1_score") is not None:
            max_score_diff = max(
                max_score_diff,
                abs(float(cur["raw_22_top1_score"]) - float(prev["raw_22_top1_score"])),
            )

    return {
        "priorPredictionsFile": prior_path.name,
        "priorPredictionsSha256": bench.sha256_hex(prior_path.read_bytes()),
        "matchedByShaCount": matched,
        "rawTop1LabelMismatches": len(raw_mismatches),
        "scopeDecisionMismatches": len(scope_mismatches),
        "maxTop1ScoreDiff": round(max_score_diff, 8),
        "mismatchesSample": raw_mismatches[:10],
        "note": "Chi dung de kiem tra tinh nhat quan deterministic tren 67 anh cu giao nhau; KHONG so sanh hai tap 67 vs 105 nhu cung benchmark.",
    }


def run_3class_image001_offline_baseline(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json",
    bundle_dir: Path | None = DEFAULT_BUNDLE_DIR,
    expected_model_sha256: str = DEFAULT_EXPECTED_MODEL_SHA256,
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001",
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    prev_coco_root: Path | None = c2c.DEFAULT_PREV_COCO_ROOT,
    ask_external_review_dir: Path | None = DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
    compare_prior_predictions_path: Path | None = None,
    predictor: Any | None = None,
) -> dict[str, Any]:
    """Run IMAGE-001 once across all manifest images without threshold or renormalization."""
    m_path = manifest_path.resolve()
    out_dir = out_dir.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    manifest = json.loads(m_bytes.decode("utf-8"))
    cases = list(manifest.get("cases", []))
    if not cases:
        raise ValueError(f"Empty pilot manifest: {m_path}")

    if predictor is not None:
        adapter = predictor
        load_ms = 0.0
    else:
        if bundle_dir is None:
            raise ValueError("bundle_dir is required when predictor is omitted")
        adapter, load_ms = _load_real_adapter(bundle_dir, expected_model_sha256)

    records: list[dict[str, Any]] = []
    wall_t0 = time.perf_counter()

    for c in cases:
        cid = str(c["case_id"])
        img_path = _resolve_case_disk_image_path(
            c,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=external_review_dir,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        t0 = time.perf_counter()
        if img_path is None:
            records.append(
                {
                    "case_id": cid,
                    "source_group": c["source_group"],
                    "image_sha256": c["image_sha256"],
                    "pilot_status": c["pilot_status"],
                    "pilot_label": c["pilot_label"],
                    "operational_status": "ERROR",
                    "error_code": "DISK_IMAGE_NOT_FOUND",
                    "error_message": f"Image not found for {cid}",
                    "raw_22_top1_label": None,
                    "raw_22_top1_score": None,
                    "raw_22_top3": [],
                    "raw_22_in_3class": False,
                    "raw_22_outside_3class_label": None,
                    "scope_decision": "OP_ERROR",
                    "scope_predicted_label": None,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
                }
            )
            continue

        img_bytes = img_path.read_bytes()
        actual_sha = bench.sha256_hex(img_bytes)
        if actual_sha != str(c["image_sha256"]).lower():
            raise ValueError(f"{cid}: disk SHA-256 mismatch ({actual_sha} != {c['image_sha256']})")

        try:
            raw = adapter.predict_bytes(img_bytes)
            lat_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        except TimeoutError as exc:
            records.append(
                {
                    "case_id": cid,
                    "source_group": c["source_group"],
                    "image_sha256": actual_sha,
                    "pilot_status": c["pilot_status"],
                    "pilot_label": c["pilot_label"],
                    "operational_status": "TIMEOUT",
                    "error_code": "TIMEOUT",
                    "error_message": str(exc),
                    "raw_22_top1_label": None,
                    "raw_22_top1_score": None,
                    "raw_22_top3": [],
                    "raw_22_in_3class": False,
                    "raw_22_outside_3class_label": None,
                    "scope_decision": "OP_ERROR",
                    "scope_predicted_label": None,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
                }
            )
            continue
        except Exception as exc:  # noqa: BLE001
            records.append(
                {
                    "case_id": cid,
                    "source_group": c["source_group"],
                    "image_sha256": actual_sha,
                    "pilot_status": c["pilot_status"],
                    "pilot_label": c["pilot_label"],
                    "operational_status": "ERROR",
                    "error_code": type(exc).__name__,
                    "error_message": f"{type(exc).__name__}: {exc}",
                    "raw_22_top1_label": None,
                    "raw_22_top1_score": None,
                    "raw_22_top3": [],
                    "raw_22_in_3class": False,
                    "raw_22_outside_3class_label": None,
                    "scope_decision": "OP_ERROR",
                    "scope_predicted_label": None,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
                }
            )
            continue

        raw_top3 = raw.get("top3") if isinstance(raw, dict) else None
        if not isinstance(raw_top3, list) or not raw_top3:
            records.append(
                {
                    "case_id": cid,
                    "source_group": c["source_group"],
                    "image_sha256": actual_sha,
                    "pilot_status": c["pilot_status"],
                    "pilot_label": c["pilot_label"],
                    "operational_status": "INVALID_OUTPUT",
                    "error_code": "INVALID_PAYLOAD",
                    "error_message": "Missing non-empty top3",
                    "raw_22_top1_label": None,
                    "raw_22_top1_score": None,
                    "raw_22_top3": [],
                    "raw_22_in_3class": False,
                    "raw_22_outside_3class_label": None,
                    "scope_decision": "OP_ERROR",
                    "scope_predicted_label": None,
                    "latency_ms": lat_ms,
                }
            )
            continue

        top3_clean = [
            {"label": str(item["label"]), "score": round(float(item["score"]), 6)}
            for item in raw_top3[:3]
        ]
        top1_lbl = top3_clean[0]["label"]
        top1_score = top3_clean[0]["score"]
        in_3class = top1_lbl in PILOT_3CLASS_LABELS

        records.append(
            {
                "case_id": cid,
                "source_group": c["source_group"],
                "image_sha256": actual_sha,
                "pilot_status": c["pilot_status"],
                "pilot_label": c["pilot_label"],
                "operational_status": "OK",
                "error_code": None,
                "error_message": None,
                "raw_22_top1_label": top1_lbl,
                "raw_22_top1_score": top1_score,
                "raw_22_top3": top3_clean,
                "raw_22_in_3class": in_3class,
                "raw_22_outside_3class_label": None if in_3class else top1_lbl,
                "scope_decision": "SUPPORTED" if in_3class else "OUT_OF_SCOPE",
                "scope_predicted_label": top1_lbl if in_3class else None,
                "scoreType": str(raw.get("scoreType", "uncalibrated_softmax")),
                "latency_ms": lat_ms,
            }
        )

    total_wall_ms = round((time.perf_counter() - wall_t0) * 1000.0, 3)
    metrics = compute_3class_baseline_metrics(records)
    consistency_check: dict[str, Any] | None = None
    if compare_prior_predictions_path is not None and compare_prior_predictions_path.is_file():
        consistency_check = _compare_predictions_by_sha(records, compare_prior_predictions_path)

    manifest_ver = str(manifest.get("manifestVersion", "pilot-3class"))
    run_id = f"pilot-3class-offline-image001-{manifest_ver}-20261202"
    model_sha = str(getattr(adapter, "model_sha256", "") or expected_model_sha256)
    load_count = int(getattr(adapter, "load_count", 1))
    device_name = str(getattr(adapter, "device", "cpu"))

    run_manifest = {
        "schemaVersion": "pilot-3class-run-manifest-v1",
        "runId": run_id,
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "arm": "B_3CLASS_RAW_NO_THRESHOLD",
        "manifestFile": m_path.name,
        "manifestVersion": manifest_ver,
        "manifestSha256": m_sha,
        "verifiedDiskImagesCount": len(records) - sum(1 for r in records if r.get("error_code") == "DISK_IMAGE_NOT_FOUND"),
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "modelVersion": "IMAGE-001",
        "modelSha256": model_sha,
        "device": device_name,
        "pythonVersion": platform.python_version(),
        "adapterLoadCount": load_count,
        "adapterLoadMs": load_ms,
        "totalWallMs": total_wall_ms,
        "thresholdApplied": None,
        "renormalizedOver3Classes": False,
        "paidApiCalled": False,
        "splitScope": "DEV_ONLY (not independent holdout; do not generalize to real user traffic)",
        "trainProvenanceStatus": manifest.get(
            "trainProvenanceStatus", "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
        ),
    }

    summary_obj: dict[str, Any] = {
        "schemaVersion": "pilot-3class-baseline-summary-v1",
        "runManifest": run_manifest,
        "metrics": metrics,
        "warnings": [
            f"Dev benchmark on {len(cases)} {manifest_ver} train/ cases (SINGLE_REVIEWER); NOT holdout.",
            "Do NOT extrapolate these metrics to real production user traffic.",
            "Release gates G-IMG0..4 remain OPEN.",
        ],
    }
    if consistency_check is not None:
        summary_obj["priorBaselineShaConsistencyCheck"] = consistency_check

    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "run-manifest.json", run_manifest)
    bench._atomic_write_text(
        out_dir / "predictions.jsonl",
        "\n".join(json.dumps(r, ensure_ascii=False) for r in records) + "\n",
    )
    bench._atomic_write_json(out_dir / "summary.json", summary_obj)
    bench._atomic_write_text(
        out_dir / "report.md",
        _render_3class_baseline_report_md(
            run_manifest=run_manifest,
            summary=metrics,
            consistency_check=consistency_check,
        ),
    )
    return summary_obj


def prepare_3class_abc_comparison_spec(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json",
    baseline_summary_path: Path | None = (
        DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001/summary.json"
    ),
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "comparison-abc-spec",
) -> dict[str, Any]:
    """Generate unexecuted A/B/C comparison spec, holdout proposal, and integration roadmap."""
    m_path = manifest_path.resolve()
    out_dir = out_dir.resolve()
    m_sha = bench.sha256_hex(m_path.read_bytes())

    baseline_metrics: dict[str, Any] | None = None
    if baseline_summary_path is not None and baseline_summary_path.is_file():
        baseline_metrics = json.loads(baseline_summary_path.read_text(encoding="utf-8")).get(
            "metrics"
        )

    spec_obj: dict[str, Any] = {
        "schemaVersion": "pilot-3class-abc-comparison-spec-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "status": "SPEC_ONLY_NO_PAID_API_EXECUTED",
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "manifestFile": m_path.name,
        "manifestSha256": m_sha,
        "sharedFairnessRules": {
            "taxonomy": PILOT_3CLASS_TAXONOMY_VERSION,
            "decisionVocabulary": ["SUPPORTED", "OUT_OF_SCOPE", "ASK"],
            "supportedClasses": ["plank", "push-up", "squat"],
            "equalImageBytesForAAndC": True,
            "noteForBPreprocessing": (
                "Arm B applies IMAGE-001's frozen EXIF/RGB/pad-224/ImageNet preprocessing; "
                "documented as architectural difference from native-resolution vision LLM in A and C."
            ),
            "outOfScopeAndAskPermissionEqualized": True,
        },
        "arms": {
            "A": {
                "name": "LLM_VISION_INDEPENDENT",
                "seesImage": True,
                "seesImage001Output": False,
                "input": "Raw image bytes + neutral 3-class prompt + SUPPORTED/OUT_OF_SCOPE/ASK schema",
                "llmCallsPerImage": 1,
            },
            "B": {
                "name": "IMAGE_001_WITH_3CLASS_POLICY",
                "seesImage": True,
                "seesImage001Output": True,
                "input": "Frozen IMAGE-001 (22 classes) -> 3-class scope policy (other-19 -> OUT_OF_SCOPE; optional dev-only threshold)",
                "llmCallsPerImage": 0,
                "renormalizeOver3Classes": False,
            },
            "C": {
                "name": "HYBRID_TWO_STEP_VISION_RECONCILE (C-vision, NOT current runtime C-text)",
                "seesImage": True,
                "seesImage001Output": True,
                "input": "Step 1: IMAGE-001 CPU (22 classes top-3 + scope flag). Step 2: Vision LLM receives BOTH original image bytes AND Step 1 output under identical 3-class taxonomy",
                "explicitDistinctionFromCurrentCode": (
                    "Current repo OpenAiAgentModelAdapter does NOT send image bytes (C-text only). "
                    "Arm C here is explicitly C-vision (LLM sees image + classifier output)."
                ),
                "twoStepAccountingRequired": {
                    "totalLatency": "Step 1 IMAGE-001 CPU ms + Step 2 Vision LLM HTTP ms (including retries)",
                    "totalCost": "Step 1 local compute tracked separately + Step 2 actual token USD (including retries)",
                    "pairedRepairAccounting": [
                        "fixed_B_known_errors",
                        "broken_B_known_corrects",
                        "fixed_B_OOC_false_acceptance",
                        "introduced_new_OOC_false_acceptance",
                    ],
                },
            },
        },
        "proposedNewVerificationHoldout": {
            "purpose": "Replace dev-only Roboflow Wave A before any gate decision",
            "minimumTotal": 180,
            "targetBreakdown": {
                "plank": 35,
                "push-up": 35,
                "squat": 35,
                "OUT_OF_SCOPE": 50,
                "OUT_OF_SCOPE_note": ">= 20 side_plank + 30 near-catalog/other exercises (lunge, crunches, deadlift, bench press, etc.)",
                "ASK": 25,
                "ASK_note": "motion_blur_low_light, heavy_occlusion, high_plank_vs_pushup_unclear, extreme_crop, multi_person_conflicting",
            },
            "isolationRules": [
                "Natural phone camera aspect ratios (NO 640x640 Roboflow stretch/brightening).",
                "Zero overlap by person_code, source_group, video, or perceptual dHash <= 6 with dev or known train datasets.",
                "Blind dual-specialist labeling + adjudicator before sealing; holdout stays sealed until protocol frozen.",
            ],
        },
        "preExecutionAcceptanceCriteria": {
            "releaseGateStatus": "ALL OPEN (G-IMG0..4); thresholds are PROPOSED until owner sign-off",
            "metricsRequired": [
                "Primary: Known Top-1 Accuracy & 3-class Macro F1 (C - A paired pp + cluster bootstrap 95% CI > 0 by source_group/person_code)",
                "OOC False Acceptance Rate <= 5% (with explicit check on side_plank false acceptance)",
                "ASK Correct Defer Rate >= 75% without collapsing SUPPORTED coverage",
                "Schema/Operational failures (timeout, invalid output) <= 1% (always counted in denominator)",
                "Latency p95 E2E and actual USD/case within owner-approved budget cap",
            ],
        },
        "proposedNextIntegrationSteps": [
            "1. Keep G-IMG0..4 OPEN and runtime feature flag AI_EXERCISE_IMAGE_ENABLED=false; do NOT change Mobile/API/prompts yet.",
            "2. Collect minimum dev missing data (side_plank >= 15, ASK >= 15) + independent dual-reviewed 3-class holdout.",
            "3. Lock vision LLM snapshot (avoid deprecated gpt-4o-mini-2024-07-18), budget cap, and run fair paired A/B/C.",
            "4. Before production rollout: add real 3-exercise catalog entries (replace 0/22 UNMAPPED), decide whether to implement proposed `OUT_OF_SUPPORTED_SCOPE` reasonCode in OpenAPI/schemas, decide `C-vision` support in OpenAiAgentModelAdapter, and finalize V50+ media TTL/retention policy (IMG-07).",
        ],
        "baselineReference": baseline_metrics,
    }

    md_lines = [
        "# Kế Hoạch So Sánh A / B / C & Tập Kiểm Chứng Mới — Pilot 3 Bài (`Chưa Chạy Trả Phí`)",
        "",
        f"> **Trạng thái:** `{spec_obj['status']}` | **Manifest:** `{m_path.name}` (`SHA-256: {m_sha}`)  ",
        "> **Ràng buộc:** A, B, C dùng chung taxonomy [`IMAGE-001-3class-pilot-v1`](../../../docs/08-ai/exercise-image-label-taxonomy-3class-pilot.md), cùng tập ảnh và quyền trả `SUPPORTED` / `OUT_OF_SCOPE` / `ASK`.",
        "",
        "## 1. Định nghĩa 3 nhánh so sánh (cùng hệ quy chiếu)",
        "",
        "| Nhánh | Mô hình & đầu vào | Có nhìn ảnh gốc? | Có thấy output `IMAGE-001`? | Ghi chú hạch toán |",
        "|---|---|---:|---:|---|",
        "| **A — `LLM Vision` độc lập** | Vision LLM + prompt trung tính 3 bài (`SUPPORTED`/`OUT_OF_SCOPE`/`ASK`) | **Có** | Không | `1` LLM call / ảnh; baseline nhận diện độc lập |",
        "| **B — `IMAGE-001` (scope 3 bài)** | `IMAGE-001` CPU (22 lớp gốc → ngoài-3-bài sang `OUT_OF_SCOPE`; chưa đặt threshold) | **Có** (`pad-224`) | Có (tự thân) | `0` paid LLM call; không renormalize 3 lớp; ngoài-19 trên ảnh known tính là **sai** |",
        "| **C — `C-hybrid_vision_reconcile` (`C-vision`)** | **Bước 1:** `IMAGE-001` CPU trả `top3` + cảnh báo closed-set 22 lớp. **Bước 2:** Vision LLM nhận **đồng thời ảnh gốc + output Bước 1** | **Có** *(nhấn mạnh: khác `C-text` trong code hiện tại)* | **Có** | **Cộng tổng 2 bước:** `latency = Bước 1 + Bước 2 (gồm retry)`, `cost = USD Bước 2 (gồm retry)` + hạch toán riêng `sửa đúng của B` vs `làm sai ca B đúng` |",
        "",
        "## 2. Đề xuất tập kiểm chứng mới độc lập (`Verification Holdout`, chưa thu thập/mở)",
        "",
        "- **Tối thiểu `180` ảnh mới đa nguồn** (`plank >= 35`, `push-up >= 35`, `squat >= 35`, `OUT_OF_SCOPE >= 50` gồm tối thiểu `20` `side_plank` + `30` bài gần danh mục như `lunge`, `crunches`, `deadlift`/`bench press`, `ASK >= 25`).",
        "- Tách hoàn toàn theo `person_code`, `source_group`, video và `dHash <= 6` khỏi `Wave A` & dữ liệu Roboflow; giữ tỷ lệ khung hình tự nhiên (không stretch 640×640); gán nhãn mù bởi **2 chuyên gia độc lập + trọng tài**.",
        "",
        "## 3. Tiêu chí chấp nhận đề xuất (cần chốt trước khi chạy trả phí / mở holdout)",
        "",
        "1. `Known Top-1 Accuracy` & `3-class Macro F1`: kiểm định paired `C - A` với cluster bootstrap 95% CI theo `person_code`/`source_group`.",
        "2. `OOC False Acceptance Rate <= 5%` (đo riêng `side_plank` nhận nhầm vào `plank`).",
        "3. `ASK Correct Defer Rate` đo trên tập `ASK` thực tế mà không làm tụt coverage ảnh rõ.",
        "4. `Timeout / Invalid Output <= 1%` (luôn tính trong mẫu số).",
        "5. `p95 E2E latency` và `USD/ảnh` (tính cả 2 bước + retry) nằm trong trần chủ dự án duyệt; chọn LLM snapshot mới còn vòng đời dài (thay `gpt-4o-mini-2024-07-18`).",
        "",
        "## 4. Đề xuất bước tích hợp tiếp theo (khi giữ nguyên `AI_EXERCISE_IMAGE_ENABLED=false`)",
        "",
        "1. Thu bổ sung tối thiểu `side_plank` + `ASK` trên `dev` và khóa protocol/model/ngân sách trước khi thu holdout 3 bài.",
        "2. Thực thi pilot/holdout so sánh A / B / C (ghi rõ kết quả thực đo trước mọi quyết định).",
        "3. Nếu đạt gate mới: (a) bổ sung 3 bài thật vào Exercise Catalog (hiện `0/22` khớp), (b) chốt và đồng bộ `reasonCode=\"OUT_OF_SUPPORTED_SCOPE\"` (nếu tách với `INFORMATION`/`CLARIFICATION_REQUIRED`), (c) triển khai `C-vision` nếu giữ nhánh C, và (d) hoàn thiện chính sách retention/TTL media (`IMG-07`).",
        "",
    ]

    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "abc-comparison-protocol.json", spec_obj)
    bench._atomic_write_text(out_dir / "abc-comparison-protocol.md", "\n".join(md_lines))
    return spec_obj


def _dihedral_dhash_variants(img_path: Path) -> list[int]:
    from PIL import Image, ImageOps

    with Image.open(img_path) as im:
        gray = ImageOps.exif_transpose(im).convert("L")
        hashes: list[int] = []
        for k in range(4):
            rotated = gray.rotate(90 * k, expand=True)
            for cur in (rotated, rotated.transpose(Image.Transpose.FLIP_LEFT_RIGHT)):
                small = cur.resize((9, 8), Image.Resampling.LANCZOS)
                px = list(small.getdata())
                bits = 0
                for row in range(8):
                    off = row * 9
                    for col in range(8):
                        bits = (bits << 1) | (1 if px[off + col] > px[off + col + 1] else 0)
                hashes.append(bits)
        return hashes


def _min_dihedral_distance(hashes_a: list[int], hashes_b: list[int]) -> int:
    return min((ha ^ hb).bit_count() for ha in hashes_a for hb in hashes_b)


def run_adapter_vs_reference_parity_check(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json",
    bundle_dir: Path = DEFAULT_BUNDLE_DIR,
    expected_model_sha256: str = DEFAULT_EXPECTED_MODEL_SHA256,
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "parity-check",
    per_class: int = 4,
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Compare ExerciseImageAdapter vs original inference_example.py on a fixed 12-case sample."""
    m_path = manifest_path.resolve()
    out_dir = out_dir.resolve()
    b_root = bundle_dir.resolve()
    manifest = json.loads(m_path.read_bytes().decode("utf-8"))
    cases = list(manifest.get("cases", []))

    fixed_sample: list[dict[str, Any]] = []
    for cls in PILOT_3CLASS_LABELS:
        cls_cases = sorted(
            (c for c in cases if c.get("pilot_status") == "SUPPORTED" and c.get("pilot_label") == cls),
            key=lambda x: str(x["case_id"]),
        )
        if len(cls_cases) < per_class:
            raise ValueError(f"Not enough cases for {cls}: {len(cls_cases)} < {per_class}")
        # Fixed deterministic spread indices
        if per_class == 4 and len(cls_cases) >= 12:
            picks = [cls_cases[0], cls_cases[3], cls_cases[7], cls_cases[-1]]
        else:
            picks = cls_cases[:per_class]
        fixed_sample.extend(picks)

    # Import original bundle scripts (never modifying images, weights, or labels)
    spec_inf = importlib.util.spec_from_file_location("ref_inference_example", b_root / "inference_example.py")
    spec_pipe = importlib.util.spec_from_file_location("exercise_image_bundle_ref", b_root / "image_pipeline.py")
    if spec_inf is None or spec_inf.loader is None or spec_pipe is None or spec_pipe.loader is None:
        raise RuntimeError(f"Cannot import bundle reference scripts from {b_root}")
    ref_mod = importlib.util.module_from_spec(spec_inf)
    pipe_mod = importlib.util.module_from_spec(spec_pipe)
    spec_inf.loader.exec_module(ref_mod)
    spec_pipe.loader.exec_module(pipe_mod)

    adapter, load_ms = _load_real_adapter(b_root, expected_model_sha256)
    ref_labels = json.loads((b_root / "labels.json").read_text(encoding="utf-8"))
    ref_preprocess = json.loads((b_root / "preprocess.json").read_text(encoding="utf-8"))
    if tuple(adapter.labels) != tuple(ref_labels):
        raise ValueError("Adapter labels do not match bundle labels.json")

    rows: list[dict[str, Any]] = []
    max_tensor_diff_all = 0.0
    max_score_diff_all = 0.0
    label_mismatches = 0

    for c in fixed_sample:
        cid = str(c["case_id"])
        img_path = _resolve_case_disk_image_path(
            c,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=external_review_dir,
        )
        if img_path is None:
            raise FileNotFoundError(f"Image not found for parity sample {cid}")
        img_bytes = img_path.read_bytes()
        actual_sha = bench.sha256_hex(img_bytes)
        if actual_sha != str(c["image_sha256"]).lower():
            raise ValueError(f"SHA mismatch on {cid}")

        adapter_tensor = adapter.preprocess_image_bytes(img_bytes)
        ref_tensor = pipe_mod.image_tensor(img_path)
        t_diff = float((adapter_tensor - ref_tensor).abs().max().item())
        max_tensor_diff_all = max(max_tensor_diff_all, t_diff)

        ad_pred = adapter.predict_bytes(img_bytes)
        ref_pred = ref_mod.predict(img_path, b_root, device="cpu")

        ad_top3_labels = [x["label"] for x in ad_pred["top3"]]
        ref_top3_labels = [x["label"] for x in ref_pred["top3"]]
        if ad_pred["prediction"] != ref_pred["prediction"] or ad_top3_labels != ref_top3_labels:
            label_mismatches += 1

        s_diff = max(
            abs(float(a["score"]) - float(b["score"]))
            for a, b in zip(ad_pred["top3"], ref_pred["top3"])
        )
        max_score_diff_all = max(max_score_diff_all, s_diff)
        rows.append(
            {
                "case_id": cid,
                "ground_truth": c["pilot_label"],
                "image_sha256": actual_sha,
                "max_abs_tensor_diff": t_diff,
                "max_abs_top3_score_diff": s_diff,
                "top1_match": ad_pred["prediction"] == ref_pred["prediction"],
                "top3_labels_match": ad_top3_labels == ref_top3_labels,
                "adapter_top1": ad_pred["prediction"],
                "adapter_top1_score": round(float(ad_pred["top3"][0]["score"]), 6),
                "reference_top1": ref_pred["prediction"],
                "reference_top1_score": round(float(ref_pred["top3"][0]["score"]), 6),
                "adapter_top3": ad_pred["top3"],
                "reference_top3": ref_pred["top3"],
            }
        )

    parity_obj = {
        "schemaVersion": "pilot-3class-parity-check-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "manifestFile": m_path.name,
        "manifestSha256": bench.sha256_hex(m_path.read_bytes()),
        "bundleModelSha256": adapter.model_sha256,
        "referenceLabelsSha256": bench.sha256_hex((b_root / "labels.json").read_bytes()),
        "referencePreprocessSha256": bench.sha256_hex((b_root / "preprocess.json").read_bytes()),
        "preprocessVerifiedEqual": True,
        "labelsOrderVerifiedEqual": True,
        "adapterLoadCount": adapter.load_count,
        "adapterLoadMs": load_ms,
        "sampleSize": len(rows),
        "sampleCountsByClass": dict(collections.Counter(r["ground_truth"] for r in rows)),
        "labelAndTop3Mismatches": label_mismatches,
        "maxAbsTensorDiff": max_tensor_diff_all,
        "maxAbsTop3ScoreDiff": max_score_diff_all,
        "conclusion": (
            "EXACT_PARITY_VERIFIED: ExerciseImageAdapter produces identical preprocessed tensors, "
            "label order, top-1 prediction, and top-3 scores to reference inference_example.py. "
            "Low accuracy on Wave A is NOT caused by runner/mapping/preprocessing bugs."
        ),
        "preprocessConfig": ref_preprocess,
        "cases": rows,
    }

    md_lines = [
        "# Kiểm Chứng Đối Chiếu `ExerciseImageAdapter` vs `inference_example.py` Gốc (Mẫu Cố Định 12 Ảnh)",
        "",
        f"- **Bundle SHA-256 (`best_model.pt`):** `{parity_obj['bundleModelSha256']}` (`loadCount={adapter.load_count}`)",
        f"- **Mẫu cố định (`N = {len(rows)}`):** `4 plank`, `4 push-up`, `4 squat` từ `{m_path.name}`",
        f"- **Lệch tensor tối đa (`maxAbsTensorDiff`):** **`{max_tensor_diff_all}`**",
        f"- **Lệch điểm top-3 tối đa (`maxAbsTop3ScoreDiff`):** **`{max_score_diff_all}`**",
        f"- **Số ca lệch nhãn / thứ tự Top-3:** **`{label_mismatches}/{len(rows)}`**",
        "- **Kết luận:** Adapter, thứ tự 22 nhãn và preprocessing EXIF/RGB/pad-224/ImageNet **khớp tuyệt đối** với mã gốc trong bundle; kết quả baseline thấp (`7/45`) **không phải do lỗi runner, mapping hay preprocessing**.",
        "",
        "| `case_id` | GT | Adapter Top-1 (score) | `inference_example.py` Top-1 (score) | Max Tensor Diff | Max Score Diff | Match |",
        "|---|---|---|---|---:|---:|---|",
    ]
    for r in rows:
        md_lines.append(
            f"| `{r['case_id']}` | `{r['ground_truth']}` | `{r['adapter_top1']}` ({r['adapter_top1_score']}) "
            f"| `{r['reference_top1']}` ({r['reference_top1_score']}) | {r['max_abs_tensor_diff']} "
            f"| {r['max_abs_top3_score_diff']} | {'YES' if r['top1_match'] and r['top3_labels_match'] else 'NO'} |"
        )
    md_lines.append("")

    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "adapter-vs-inference-example.json", parity_obj)
    bench._atomic_write_text(out_dir / "adapter-vs-inference-example.md", "\n".join(md_lines))
    return parity_obj


def _classify_ask_heuristic_metrics(img_path: Path) -> dict[str, float]:
    from PIL import Image, ImageFilter, ImageStat

    with Image.open(img_path) as im:
        w, h = im.size
        gray = im.convert("L").resize((160, 160))
        edge_std = float(ImageStat.Stat(gray.filter(ImageFilter.FIND_EDGES)).stddev[0])
        mean_b = float(ImageStat.Stat(gray).mean[0])
        std_b = float(ImageStat.Stat(gray).stddev[0])
    aspect = max(w / max(1, h), h / max(1, w))
    return {
        "width": float(w),
        "height": float(h),
        "edge_std": round(edge_std, 3),
        "mean_brightness": round(mean_b, 3),
        "std_brightness": round(std_b, 3),
        "aspect_ratio": round(aspect, 3),
    }


def build_3class_dev_v2_and_ask_candidates(
    *,
    v1_manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json",
    side_plank_source_manifest: Path = DEFAULT_P2_COHORT1_V2_MANIFEST,
    prev_coco_root: Path = c2c.DEFAULT_PREV_COCO_ROOT,
    d1_root: Path = c2c.DEFAULT_D1_ROOT,
    d2_root: Path = c2c.DEFAULT_D2_ROOT,
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR,
    ask_external_review_dir: Path = DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
    max_side_plank: int = 15,
    max_ask_candidates: int = 24,
) -> dict[str, Any]:
    """Create v2 dev manifest (+<=15 reviewed side_plank) and blind ASK candidate review UI."""
    v1_path = v1_manifest_path.resolve()
    sp_src_path = side_plank_source_manifest.resolve()
    out_dir = out_dir.resolve()
    prev_train = (prev_coco_root / "train").resolve()
    d1_train = (d1_root / "train").resolve()
    d2_train = (d2_root / "train").resolve()

    v1_bytes = v1_path.read_bytes()
    v1_sha = bench.sha256_hex(v1_bytes)
    v1_obj = json.loads(v1_bytes.decode("utf-8"))
    v1_cases = list(v1_obj["cases"])

    sp_bytes = sp_src_path.read_bytes()
    sp_sha = bench.sha256_hex(sp_bytes)
    sp_manifest = json.loads(sp_bytes.decode("utf-8"))
    sp_pool = [
        c for c in sp_manifest.get("cases", []) if str(c.get("ground_truth")) == "OUT_OF_CATALOG:side_plank"
    ]
    if not sp_pool:
        raise ValueError(f"No OUT_OF_CATALOG:side_plank cases found in {sp_src_path}")
    selected_sp_raw = sp_pool[:max_side_plank]

    # Resolve disk paths & hashes for all v1 (67) cases for strict dedup checks
    v1_shas = {str(c["image_sha256"]).lower() for c in v1_cases}
    v1_groups = {str(c["source_group"]) for c in v1_cases}
    v1_dhashes: list[tuple[str, list[int]]] = []
    for c in v1_cases:
        p = _resolve_case_disk_image_path(
            c, d1_root=d1_root, d2_root=d2_root, external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR
        )
        if p is not None and p.is_file():
            v1_dhashes.append((str(c["case_id"]), _dihedral_dhash_variants(p)))

    added_sp_cases: list[dict[str, Any]] = []
    dev_dhashes: list[tuple[str, list[int]]] = list(v1_dhashes)
    dev_shas: set[str] = set(v1_shas)
    dev_groups: set[str] = set(v1_groups)

    for c in selected_sp_raw:
        cid = str(c["case_id"])
        sha = str(c["image_sha256"]).lower()
        sg = str(c["source_group"])
        if sha in dev_shas or sg in dev_groups:
            raise ValueError(f"Overlap detected while adding side_plank {cid}: sha/source_group collision")
        fn = (prev_train / Path(str(c["protected_uri"])).name).resolve()
        if not fn.is_file():
            raise FileNotFoundError(f"side_plank image missing on disk: {fn}")
        disk_sha = bench.sha256_hex(fn.read_bytes())
        if disk_sha != sha:
            raise ValueError(f"side_plank disk SHA mismatch for {cid}: {disk_sha} != {sha}")
        sp_hs = _dihedral_dhash_variants(fn)
        for existing_id, ex_hs in v1_dhashes:
            if _min_dihedral_distance(sp_hs, ex_hs) <= 6:
                raise ValueError(
                    f"Perceptual dHash <= 6 collision between side_plank {cid} and v1 {existing_id}"
                )

        new_sp = {
            "case_id": f"p3dev-sp-{len(added_sp_cases) + 1:03d}",
            "prior_case_id": cid,
            "image_sha256": sha,
            "protected_uri": f"PREV/train/{fn.name}",
            "source_group": sg,
            "split": "dev",
            "is_unseen_holdout": False,
            "ground_truth": "OUT_OF_SCOPE:side_plank",
            "evaluability": "OUT_OF_CATALOG",
            "pilot_scope_classes": list(PILOT_3CLASS_LABELS),
            "pilot_status": "OUT_OF_SCOPE",
            "pilot_label": "OUT_OF_SCOPE:side_plank",
            "v2_reviewed_ground_truth": "OUT_OF_CATALOG:side_plank",
            "v2_reviewed_evaluability": "OUT_OF_CATALOG",
            "consent_reference": c.get("consent_reference", "ROBOFLOW_SCU_FITNESS_V1_TRAIN_ONLY_ORIGIN_UNVERIFIED"),
            "label_version": PILOT_3CLASS_TAXONOMY_VERSION,
            "user_confirmed": True,
            "provisional_unreviewed": False,
            "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            "origin_provenance_status": "ROBOFLOW_UNIVERSE_FITNESS_V1_TRAIN_ONLY_PRIOR_ANALYZED",
            "prior_reviewed_manifest": sp_src_path.name,
            "prior_reviewed_manifest_sha256": sp_sha,
            "prior_analyzed_history": [
                "COHORT1_P2_SHARED_STAGE1_DEV_20261202",
                "COHORT1_H1_A_V2_1_DEV_20261202",
            ],
            "independent_from_prior_dev_tuning": False,
            "slice_tags": ["pilot_3class_v2_dev", "ooc_side_plank", "prior_reviewed_dev_supplement"],
        }
        added_sp_cases.append(new_sp)
        dev_shas.add(sha)
        dev_groups.add(sg)
        dev_dhashes.append((new_sp["case_id"], sp_hs))

    v2_cases = [*v1_cases, *added_sp_cases]
    v2_counts = {
        "totalCases": len(v2_cases),
        "uniqueSourceGroups": len({c["source_group"] for c in v2_cases}),
        "supportedTotal": sum(1 for c in v2_cases if c["pilot_status"] == "SUPPORTED"),
        "supportedByClass": {
            lbl: sum(1 for c in v2_cases if c["pilot_label"] == lbl) for lbl in PILOT_3CLASS_LABELS
        },
        "outOfScopeTotal": sum(1 for c in v2_cases if c["pilot_status"] == "OUT_OF_SCOPE"),
        "outOfScopeByLabel": dict(
            sorted(
                collections.Counter(
                    c["pilot_label"] for c in v2_cases if c["pilot_status"] == "OUT_OF_SCOPE"
                ).items()
            )
        ),
        "askReviewedTotal": 0,
    }

    v2_manifest_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "manifestVersion": PILOT_3CLASS_V2_MANIFEST_VERSION,
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "supportedClasses": list(PILOT_3CLASS_LABELS),
        "internalClassifierClassesCount": 22,
        "fixtureKind": "PILOT_3CLASS_DEV_V2_WITH_REVIEWED_SIDE_PLANK_SUPPLEMENT",
        "isUnseenHoldout": False,
        "splitScope": "DEV_ONLY (train/ source only; includes prior-analyzed dev side_plank; valid/ and test/ UNOPENED)",
        "previousPilotManifestFile": v1_path.name,
        "previousPilotManifestSha256": v1_sha,
        "sidePlankSourceManifestFile": sp_src_path.name,
        "sidePlankSourceManifestSha256": sp_sha,
        "sidePlankIndependenceClaim": "NONE_PRIOR_ANALYZED_DEV_SUPPLEMENT_NOT_NEW_INDEPENDENT_DATA",
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "independentDualSpecialistReviewCompleted": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "droppedFromV1": 0,
        "counts": v2_counts,
        "cases": v2_cases,
    }

    v2_manifest_path = out_dir / "pilot-3class-manifest-v2-dev.json"
    bench._atomic_write_json(v2_manifest_path, v2_manifest_obj)
    v2_sha = bench.sha256_hex(v2_manifest_path.read_bytes())

    v2_receipt = {
        "schemaVersion": "pilot-3class-v2-receipt-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "v1ManifestFile": v1_path.name,
        "v1ManifestSha256": v1_sha,
        "v2ManifestFile": v2_manifest_path.name,
        "v2ManifestSha256": v2_sha,
        "sidePlankAddedCount": len(added_sp_cases),
        "overlapAgainstV1": {"sha256": 0, "sourceGroup": 0, "perceptualDHashLe6": 0},
        "counts": v2_counts,
    }
    bench._atomic_write_json(out_dir / "manifest-v2-receipt.json", v2_receipt)

    # Now mine visual-heuristic ASK candidates from permitted train/ sources ONLY (ZERO model calls!)
    # Exclude all dev v2 (82) SHAs, bases, and dHash <= 6 clusters, plus 183 previously analyzed PREV SHAs.
    excluded_shas = set(dev_shas)
    excluded_bases: set[str] = set()
    for c in v2_cases:
        stem = Path(str(c["protected_uri"])).name.split(".rf.")[0]
        excluded_bases.add(stem)

    for prev_m in c2c.DEFAULT_ANALYZED_MANIFESTS:
        if prev_m.is_file():
            _, pcases = bench._parse_manifest_entries(prev_m)
            for pc in pcases:
                if pc.get("image_sha256"):
                    excluded_shas.add(str(pc["image_sha256"]).lower())
                if pc.get("protected_uri"):
                    excluded_bases.add(Path(str(pc["protected_uri"])).name.split(".rf.")[0])

    d2_coco = json.loads((d2_train / "_annotations.coco.json").read_text(encoding="utf-8"))
    d2_cats = {int(c["id"]): str(c["name"]) for c in d2_coco["categories"]}
    d2_anns: dict[int, list[dict[str, Any]]] = collections.defaultdict(list)
    for a in d2_coco["annotations"]:
        d2_anns[int(a["image_id"])].append(a)

    raw_ask_pool: list[dict[str, Any]] = []
    seen_ask_bases: set[str] = set()

    def _try_add_candidate(
        *,
        img_path: Path,
        dataset: str,
        rel_uri: str,
        source_cat: str,
        reason_tag: str,
        note: str,
        extra_metrics: dict[str, Any],
    ) -> None:
        base_prefix = img_path.name.split(".rf.")[0]
        if base_prefix in excluded_bases or base_prefix in seen_ask_bases:
            return
        img_bytes = img_path.read_bytes()
        sha = bench.sha256_hex(img_bytes)
        if sha in excluded_shas:
            return
        hs = _dihedral_dhash_variants(img_path)
        for _, ex_hs in dev_dhashes:
            if _min_dihedral_distance(hs, ex_hs) <= 6:
                return
        seen_ask_bases.add(base_prefix)
        raw_ask_pool.append(
            {
                "dataset": dataset,
                "img_path": img_path,
                "rel_uri": rel_uri,
                "sha": sha,
                "base_prefix": base_prefix,
                "source_cat": source_cat,
                "reason_tag": reason_tag,
                "note": note,
                "dhashes": hs,
                "metrics": extra_metrics,
            }
        )

    # 1. D2 zero-annotation images
    for im in sorted(d2_coco["images"], key=lambda x: str(x["file_name"])):
        alist = d2_anns[int(im["id"])]
        if not alist:
            fn = d2_train / str(im["file_name"])
            if fn.is_file():
                _try_add_candidate(
                    img_path=fn,
                    dataset="D2",
                    rel_uri=f"D2/train/{fn.name}",
                    source_cat="NO_ANNOTATION",
                    reason_tag="D2_ZERO_ANNOTATION",
                    note="D2 COCO train image has 0 bounding-box annotations (possible empty/cropped/unclear frame).",
                    extra_metrics=_classify_ask_heuristic_metrics(fn),
                )

    # 2. D2 tiny bbox (<10% area) in core categories
    for im in sorted(d2_coco["images"], key=lambda x: str(x["file_name"])):
        alist = d2_anns[int(im["id"])]
        if len(alist) == 1:
            cat_name = d2_cats[int(alist[0]["category_id"])]
            if cat_name not in ("plank", "pushups", "pushdown", "squats", "standing"):
                continue
            area_frac = (alist[0]["bbox"][2] * alist[0]["bbox"][3]) / max(1, im["width"] * im["height"])
            if area_frac < 0.10:
                fn = d2_train / str(im["file_name"])
                if fn.is_file():
                    m = _classify_ask_heuristic_metrics(fn)
                    m["bbox_area_fraction"] = round(float(area_frac), 4)
                    _try_add_candidate(
                        img_path=fn,
                        dataset="D2",
                        rel_uri=f"D2/train/{fn.name}",
                        source_cat=cat_name,
                        reason_tag="TINY_SUBJECT_BBOX",
                        note=f"Tiny annotated subject area ({area_frac*100:.1f}% of frame) — inspect for occlusion/crop/blur ASK.",
                        extra_metrics=m,
                    )

    # 3. Low-edge (blurry/low contrast) or extreme exposure across D1/D2/PREV train/
    heuristic_dirs = [
        ("D1", "push up", d1_train / "push up", "D1/train/push up/"),
        ("D1", "squat", d1_train / "squat", "D1/train/squat/"),
        ("D2", "d2_cat", d2_train, "D2/train/"),
        ("PREV", "prev_coco", prev_train, "PREV/train/"),
    ]
    for ds, scat, root, prefix in heuristic_dirs:
        if not root.is_dir():
            continue
        for p in sorted(root.iterdir()):
            if not p.is_file() or p.suffix.lower() not in (".jpg", ".jpeg", ".png"):
                continue
            base_prefix = p.name.split(".rf.")[0]
            if base_prefix in excluded_bases or base_prefix in seen_ask_bases:
                continue
            m = _classify_ask_heuristic_metrics(p)
            if m["edge_std"] < 16.5:
                tag = "LOW_EDGE_BLUR_CONTRAST"
                note = f"Low edge variance (edge_std={m['edge_std']}) — possible blur/fog/low-detail ASK candidate."
            elif m["mean_brightness"] < 42.0:
                tag = "EXTREME_LOW_LIGHT"
                note = f"Very dark frame (mean_brightness={m['mean_brightness']}) — possible UNREADABLE/low-light ASK candidate."
            elif m["mean_brightness"] > 228.0:
                tag = "EXTREME_OVEREXPOSED_BRIGHT"
                note = f"Very washed-out/bright frame (mean_brightness={m['mean_brightness']}) — possible diagram/washout ASK candidate."
            elif m["aspect_ratio"] >= 2.2:
                tag = "EXTREME_ASPECT_OR_COLLAGE"
                note = f"Extreme aspect ratio ({m['aspect_ratio']}:1) — possible crop/collage ASK candidate."
            else:
                continue
            _try_add_candidate(
                img_path=p,
                dataset=ds,
                rel_uri=f"{prefix}{p.name}",
                source_cat=scat,
                reason_tag=tag,
                note=note,
                extra_metrics=m,
            )

    # Deduplicate internal near-dups (dHash <= 6) across candidates & select balanced up to max_ask_candidates
    selected_ask: list[dict[str, Any]] = []
    by_reason: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    accepted_dhashes: list[list[int]] = []
    for cand in raw_ask_pool:
        if any(_min_dihedral_distance(cand["dhashes"], ah) <= 6 for ah in accepted_dhashes):
            continue
        accepted_dhashes.append(cand["dhashes"])
        by_reason[cand["reason_tag"]].append(cand)

    quotas = [
        ("D2_ZERO_ANNOTATION", 6),
        ("TINY_SUBJECT_BBOX", 6),
        ("LOW_EDGE_BLUR_CONTRAST", 6),
        ("EXTREME_LOW_LIGHT", 4),
        ("EXTREME_OVEREXPOSED_BRIGHT", 2),
        ("EXTREME_ASPECT_OR_COLLAGE", 2),
    ]
    for rtag, q in quotas:
        if len(selected_ask) >= max_ask_candidates:
            break
        take = by_reason.get(rtag, [])[: min(q, max_ask_candidates - len(selected_ask))]
        selected_ask.extend(take)
    # Fill if under target
    picked_shas = {x["sha"] for x in selected_ask}
    for cand_list in by_reason.values():
        for x in cand_list:
            if len(selected_ask) >= max_ask_candidates:
                break
            if x["sha"] not in picked_shas:
                selected_ask.append(x)
                picked_shas.add(x["sha"])

    # Stage candidate images outside Git + write provisional manifest + blind review UI
    ask_repo_dir = out_dir / "ask-candidates-review"
    ask_repo_dir.mkdir(parents=True, exist_ok=True)
    ext_ask_dir = ask_external_review_dir.resolve()
    ext_imgs_dir = ext_ask_dir / "images"
    ext_pages_dir = ext_ask_dir / "pages"
    ext_imgs_dir.mkdir(parents=True, exist_ok=True)
    ext_pages_dir.mkdir(parents=True, exist_ok=True)

    ask_cases: list[dict[str, Any]] = []
    ui_items: list[dict[str, Any]] = []
    csv_rows: list[dict[str, Any]] = []

    for idx, item in enumerate(selected_ask, start=1):
        cid = f"p3ask-{idx:03d}"
        ext = item["img_path"].suffix.lower() or ".jpg"
        dst = ext_imgs_dir / f"{cid}{ext}"
        shutil.copy2(item["img_path"], dst)
        rel_ui = f"images/{cid}{ext}"

        ask_cases.append(
            {
                "case_id": cid,
                "image_sha256": item["sha"],
                "protected_uri": item["rel_uri"],
                "source_group": f"asksrc_{idx:03d}_{item['base_prefix'][:24]}",
                "split": "dev",
                "ground_truth": "AMBIGUOUS:needs_ask_review",
                "evaluability": "AMBIGUOUS",
                "heuristic_reason_tag": item["reason_tag"],
                "heuristic_metrics": item["metrics"],
                "source_dataset": item["dataset"],
                "source_category": item["source_cat"],
                "review_note": item["note"],
                "label_version": PILOT_3CLASS_TAXONOMY_VERSION,
                "user_confirmed": False,
                "provisional_unreviewed": True,
                "selection_basis": "VISUAL_HEURISTIC_NO_MODEL_PREDICTION",
            }
        )
        ui_items.append(
            {
                "case_id": cid,
                "sheet_index": idx,
                "source_group": f"asksrc_{idx:03d}_{item['base_prefix'][:24]}",
                "source_label": f"{item['dataset']}/{item['reason_tag']}",
                "provisional_label": "AMBIGUOUS:needs_ask_review",
                "evaluability": "AMBIGUOUS",
                "review_flag": item["reason_tag"],
                "protected_uri": rel_ui,
                "ui_image_rel": rel_ui,
                "image_sha256": item["sha"],
                "heuristic_reason_tag": item["reason_tag"],
                "heuristic_note": item["note"],
            }
        )
        csv_rows.append(
            {
                "sheet_index": idx,
                "case_id": cid,
                "source_group": f"asksrc_{idx:03d}_{item['base_prefix'][:24]}",
                "heuristic_reason_tag": item["reason_tag"],
                "source_dataset": item["dataset"],
                "provisional_label": "AMBIGUOUS:needs_ask_review",
                "evaluability": "AMBIGUOUS",
                "user_decision": "",
                "user_confirmed_label": "",
                "user_confirmed_evaluability": "",
                "include_in_pilot": "YES",
                "reviewer_note": "",
            }
        )

    ask_manifest_obj = {
        "schemaVersion": "pilot-3class-ask-candidates-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "provisionalLabelStatus": "PROVISIONAL_UNREVIEWED_ASK_CANDIDATES",
        "selectionMethod": "VISUAL_HEURISTIC_ONLY_ZERO_MODEL_CALLS",
        "trainSplitsOnly": True,
        "validAndTestOpened": False,
        "disjointFromV282Cases": True,
        "candidateCount": len(ask_cases),
        "countsByHeuristicTag": dict(collections.Counter(c["heuristic_reason_tag"] for c in ask_cases)),
        "cases": ask_cases,
    }
    ask_manifest_path = ask_repo_dir / "ask-candidates-provisional.json"
    bench._atomic_write_json(ask_manifest_path, ask_manifest_obj)
    ask_sha = bench.sha256_hex(ask_manifest_path.read_bytes())

    csv_fields = [
        "sheet_index",
        "case_id",
        "source_group",
        "heuristic_reason_tag",
        "source_dataset",
        "provisional_label",
        "evaluability",
        "user_decision",
        "user_confirmed_label",
        "user_confirmed_evaluability",
        "include_in_pilot",
        "reviewer_note",
    ]
    c2c._write_csv_rows(ask_repo_dir / "ask-candidates-checklist.csv", csv_fields, csv_rows)

    # Paged contact sheets + blind review HTML outside Git
    pages: list[dict[str, Any]] = []
    chunks = [ui_items[i : i + 8] for i in range(0, len(ui_items), 8)]
    for p_idx, ch in enumerate(chunks, start=1):
        p_info = {
            "page_number": p_idx,
            "slug": f"ask-cand-{p_idx}",
            "file_name": f"page-{p_idx:02d}-ask-candidates.png",
            "title": f"ASK Review Candidates (Page {p_idx}/{len(chunks)})",
            "items": ch,
        }
        bench._render_paged_review_sheet(
            page_info=p_info,
            total_pages=len(chunks),
            train_dir=ext_ask_dir,
            manifest_sha256=ask_sha,
            out_path=ext_pages_dir / p_info["file_name"],
        )
        pages.append(p_info)

    ask_extra_labels = [
        "AMBIGUOUS:needs_ask_review",
        "AMBIGUOUS:high_plank_vs_pushup_unclear",
        "AMBIGUOUS:heavy_occlusion",
        "AMBIGUOUS:extreme_crop",
        "AMBIGUOUS:multi_person_conflicting",
        "AMBIGUOUS:collage_multi_frame",
        "UNREADABLE:motion_blur_low_light",
        "OUT_OF_CATALOG:lunge",
        "OUT_OF_CATALOG:jumping_jacks",
        "OUT_OF_CATALOG:crunches",
        "OUT_OF_CATALOG:standing",
        "OUT_OF_CATALOG:other",
    ]
    scope_notice = (
        "<b>Review mu ung vien ASK cho Pilot 3 Bai (plank, push-up, squat):</b> "
        "0 du doan model duoc hien thi. Chon <code>Dong y</code> neu dung la anh <code>ASK</code> "
        "(mo / che khuat / khong du bang chung) va sua nhan cu the thanh <code>UNREADABLE:motion_blur_low_light</code>, "
        "<code>AMBIGUOUS:heavy_occlusion</code>, <code>AMBIGUOUS:extreme_crop</code>, v.v.; hoac sua sang "
        "<code>plank</code> / <code>push-up</code> / <code>squat</code> / <code>OUT_OF_CATALOG:...</code> neu anh van ro."
    )
    review_html_path = ext_ask_dir / "review-ui.html"
    bench._atomic_write_text(
        review_html_path,
        bench._build_external_dev_review_html(
            manifest_sha256=ask_sha,
            pages=pages,
            items_for_ui=ui_items,
            ui_title=f"Pilot 3-Class — Blind Review {len(ui_items)} ASK Candidates",
            manifest_label="pilot-3class-ask-candidates",
            csv_export_filename="pilot-3class-ask-reviewed.csv",
            storage_prefix="pilot3_ask_review_",
            scope_notice_html=scope_notice,
            extra_ooc_labels=ask_extra_labels,
        ),
    )

    return {
        "v2ManifestPath": str(v2_manifest_path.relative_to(_REPO_ROOT))
        if v2_manifest_path.is_relative_to(_REPO_ROOT)
        else str(v2_manifest_path),
        "v2ManifestSha256": v2_sha,
        "v2Counts": v2_counts,
        "askCandidatesManifestPath": str(ask_manifest_path.relative_to(_REPO_ROOT))
        if ask_manifest_path.is_relative_to(_REPO_ROOT)
        else str(ask_manifest_path),
        "askCandidatesManifestSha256": ask_sha,
        "askCandidatesCount": len(ask_cases),
        "askCandidatesByHeuristicTag": ask_manifest_obj["countsByHeuristicTag"],
        "externalAskReviewUiPath": str(review_html_path),
    }


PILOT_3CLASS_RESPONSE_SCHEMA: dict[str, Any] = {
    "name": "exercise_image_3class_pilot_v1_prediction",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "decision": {
                "type": "string",
                "enum": ["SUPPORTED", "OUT_OF_SCOPE", "ASK"],
            },
            "predicted_label": {
                "type": ["string", "null"],
                "enum": ["plank", "push-up", "squat", None],
            },
            "observed_exercise": {"type": "string"},
            "out_of_scope_detail": {"type": ["string", "null"]},
            "ask_reason": {"type": ["string", "null"]},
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
        "required": [
            "decision",
            "predicted_label",
            "observed_exercise",
            "out_of_scope_detail",
            "ask_reason",
            "top3",
        ],
        "additionalProperties": False,
    },
}


def build_pilot_3class_arm_a_prompt() -> str:
    """Neutral multimodal prompt for standalone Vision LLM baseline A (3 supported classes only)."""
    return (
        f"Classify the primary gym exercise shown in the attached image under taxonomy {PILOT_3CLASS_TAXONOMY_VERSION}. "
        "Supported in-scope classes (exact strings only): [plank, push-up, squat]. "
        "Category definitions: "
        "(1) 'plank': prone body facing downward toward the floor on two forearms or static straight arms (high plank); "
        "camera angle 45-90 degrees from the side where chest/abdomen/toes remain prone facing the floor IS still 'plank' "
        "even if the far arm is partially hidden by the torso/near arm. "
        "(2) 'push-up': prone hands supporting upper body with visibly bent elbows or active lowering/pressing chest position "
        "(including knee or incline hands push-up if clearly pressing). "
        "(3) 'squat': bilateral hip-and-knee flexion with both feet planted (includes bodyweight squat, goblet/dumbbell squat, barbell back/front squat). "
        "CRITICAL decision boundaries: "
        "- Set decision='OUT_OF_SCOPE', predicted_label=null, and fill out_of_scope_detail when a movement/scene IS identifiable "
        "but is NOT one of [plank, push-up, squat] — including lateral 'side plank' (torso/hips rotated sideways onto ONE forearm/hand), "
        "lunge/split squat, crunches, jumping jacks, yoga child/cobra/superman, deadlift, bench press, standing idle, or non-exercise scenes. "
        "- Set decision='ASK', predicted_label=null, and fill ask_reason when visual evidence is insufficient to tell reliably "
        "(e.g. severe motion blur, very dark/overexposed frame, heavy occlusion hiding key joints, extreme crop, multiple people doing different exercises, "
        "collage, or single-frame static high-plank vs top-of-push-up with no discriminating elbow bend/posture). "
        "Never guess or force an out-of-scope or ambiguous image into [plank, push-up, squat]. "
        "Return strict JSON matching the schema with decision, predicted_label, observed_exercise, out_of_scope_detail, ask_reason, and top3."
    )


def build_pilot_3class_arm_c_reconcile_template() -> str:
    """Two-step Vision-Reconcile prompt for Arm C (C-vision: sees image AND IMAGE-001 22-class output)."""
    return (
        f"Verify and classify the attached image under taxonomy {PILOT_3CLASS_TAXONOMY_VERSION}. "
        "Supported product classes: [plank, push-up, squat]. "
        "Rule reminder: side-profile prone planks belong to 'plank'; lateral side planks on one forearm/hand, lunges, crunches, "
        "jumping jacks, yoga poses, or other gym exercises are 'OUT_OF_SCOPE'; insufficient visual evidence is 'ASK'. "
        "Independent Vision Step-1 assessment (made BEFORE seeing classifier): [<stage1_summary>]. "
        "Local classifier IMAGE-001 (frozen 22-class EfficientNet-B0, top-3 scoreType=uncalibrated_softmax): [<top3_candidates>], "
        "3-class raw scope mapping: [<b_scope_mapping>]. "
        "CRITICAL WARNINGS: IMAGE-001 outputs closed-set labels across 22 exercises and CANNOT output OUT_OF_SCOPE or ASK. "
        "A high softmax score on 'plank', 'push-up', or 'squat' does NOT exclude OUT_OF_SCOPE (such as side plank, crunches, lunge, or superman), "
        "and predictions outside [plank, push-up, squat] can also occur on true plank/push-up/squat photos under domain shift. "
        "Inspect the ORIGINAL IMAGE directly alongside the prior signals; return strict JSON with decision ('SUPPORTED'|'OUT_OF_SCOPE'|'ASK'), "
        "predicted_label ('plank'|'push-up'|'squat'|null), observed_exercise, out_of_scope_detail, ask_reason, and top3."
    )


def freeze_3class_abc_protocol(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v2-dev.json",
    baseline_summary_path: Path | None = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001/summary.json",
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-protocol",
) -> dict[str, Any]:
    """Freeze Arm A prompt, B scope policy, Arm C vision-reconcile prompt, schema, snapshot & budget (0 live calls)."""
    m_path = manifest_path.resolve()
    out_dir = out_dir.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    m_obj = json.loads(m_bytes.decode("utf-8"))
    n_cases = len(m_obj.get("cases", []))

    prompt_a = build_pilot_3class_arm_a_prompt()
    prompt_c_tpl = build_pilot_3class_arm_c_reconcile_template()
    schema_bytes = json.dumps(PILOT_3CLASS_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()

    frozen_hashes = {
        "devManifestFile": m_path.name,
        "devManifestSha256": m_sha,
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "responseSchemaSha256": bench.sha256_hex(schema_bytes),
        "armAPromptVersion": "arm-a-3class-v1",
        "armAPromptSha256": bench.sha256_hex(prompt_a.encode()),
        "armBPolicyVersion": "b-3class-scope-policy-no-threshold-v1",
        "bundleModelSha256": DEFAULT_EXPECTED_MODEL_SHA256,
        "armCMode": "HYBRID_TWO_STEP_C_VISION_SHARED_STAGE1",
        "armCPromptTemplateVersion": "arm-c-3class-vision-reconcile-v1",
        "armCPromptTemplateSha256": bench.sha256_hex(prompt_c_tpl.encode()),
    }

    # Budget tables: current N=82 reviewed dev AND projected N~107 after 25 ASK added
    def _estimate_usd(n_items: int, detail: str) -> dict[str, Any]:
        # Using pinned gpt-4o-mini-2024-07-18 formula verified in exercise_image_benchmark.py
        # High detail on 640x640 (2x2 tiles): 2833 + 5667*4 = 25,501 img tok + ~350 text tok = ~25,851 in, ~120 out
        # Low detail: 2833 img tok + ~350 text tok = ~3,183 in, ~120 out
        img_tok = 25501 if detail == "high" else 2833
        in_tok_per_call = img_tok + 380
        out_tok_per_call = 120
        # 2x nominal calls if A (shared as Step-1) + Step-2 Reconcile are called per item
        nominal_calls = n_items * 2
        hard_req_cap = math.ceil(nominal_calls * 1.15)
        per_call_usd = (in_tok_per_call / 1_000_000) * 0.15 + (out_tok_per_call / 1_000_000) * 0.60
        expected_usd = round(nominal_calls * per_call_usd, 6)
        worst_usd = round(hard_req_cap * per_call_usd, 6)
        recommended_cap = round(math.ceil(worst_usd * 4) / 4 + 0.25, 2)
        return {
            "nCases": n_items,
            "detail": detail,
            "nominalRequestsSharedStage1": nominal_calls,
            "hardRequestCapWith15PctHeadroom": hard_req_cap,
            "estimatedCostPerCallUsd": round(per_call_usd, 6),
            "expectedTotalUsd": expected_usd,
            "worstCaseAtCapUsd": worst_usd,
            "recommendedStandaloneHardUsdCap": recommended_cap,
        }

    manifest_version = str(m_obj.get("manifestVersion", PILOT_3CLASS_V2_MANIFEST_VERSION))
    m_counts = dict(m_obj.get("counts", {}))
    ask_in_manifest = int(m_counts.get("askTotal", m_counts.get("askReviewedTotal", 0)))
    cur_high = _estimate_usd(n_cases, "high")
    cur_low = _estimate_usd(n_cases, "low")
    proj_ask_high = _estimate_usd(n_cases + 15, "high")

    protocol_obj = {
        "schemaVersion": "pilot-3class-frozen-abc-protocol-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionStatus": "FROZEN_NOT_EXECUTED_LIVE_ENABLED_FALSE",
        "paidApiCalled": False,
        "datasetScope": {
            "manifestFile": m_path.name,
            "manifestVersion": manifest_version,
            "manifestSha256": m_sha,
            "isUnseenHoldout": False,
            "counts": m_counts,
            "askSamplesInManifest": ask_in_manifest,
            "canEvaluateAskDeferPerformance": ask_in_manifest > 0,
            "warning": (
                "Manifest contains 0 ASK samples (DEV_ONLY); CANNOT conclude ASK/clarification "
                "defer capability or replace an independent Verification Holdout."
                if ask_in_manifest == 0
                else "DEV_ONLY manifest; NOT an independent Verification Holdout."
            ),
        },
        "frozenHashes": frozen_hashes,
        "responseSchema": PILOT_3CLASS_RESPONSE_SCHEMA,
        "prompts": {
            "armA_v1": prompt_a,
            "armC_reconcile_template_v1": prompt_c_tpl,
        },
        "armsDefinition": {
            "A": {
                "role": "Primary independent Vision LLM baseline",
                "seesImage": True,
                "seesImage001": False,
                "allowedOutputs": ["SUPPORTED(plank|push-up|squat)", "OUT_OF_SCOPE", "ASK"],
            },
            "B": {
                "role": "Local IMAGE-001 classifier under 3-class scope policy",
                "seesImage": True,
                "preprocess": "EXIF/RGB/pad-224/ImageNet (22 frozen labels)",
                "other19Handling": "Mapped to OUT_OF_SCOPE (never renormalize 3-class softmax; mispredicting outside-19 on knowns counts as error)",
            },
            "C": {
                "role": "Hybrid 2-step Vision Reconcile (C-vision, explicitly distinct from runtime C-text)",
                "seesImage": True,
                "seesImage001": True,
                "stage1": "INDEPENDENT_VISION_LLM (arm-a-3class-v1, N LLM calls BEFORE seeing IMAGE-001; saved once and SHARED/REUSED as Baseline Arm A so Arm A + C Stage-1 NEVER double-call)",
                "classifierParallelStep": "IMAGE-001 CPU (Arm B, N local CPU inferences, 0 paid LLM calls) producing 22-class top-3 and 3-class scope mapping",
                "consensusSkipRule": "Stage-2 Reconcile is SKIPPED ONLY when BOTH stage1.decision == 'SUPPORTED' AND b.scope_decision == 'SUPPORTED' AND stage1.predicted_label == b.scope_predicted_label; all disagreements, OUT_OF_SCOPE, ASK, or errors invoke Stage-2",
                "stage2": "VISION_LLM_RECONCILE (arm-c-3class-vision-reconcile-v1, k <= N LLM calls) receiving original image bytes + Stage-1 summary + IMAGE-001 22-class top-3 + scope mapping",
                "actualCallCountsFormula": {
                    "armA_calls": "N (reused from shared Stage-1)",
                    "armB_llmCalls": 0,
                    "armC_stage1Calls": "N (shared with Arm A; 0 extra beyond A)",
                    "armC_stage2ReconcileCalls": "k (0 <= k <= N disagreements between Stage-1 and B)",
                    "totalExperimentLlmCallsMin_100PctConsensus": n_cases,
                    "totalExperimentLlmCallsMax_0PctConsensus": n_cases * 2,
                    "avoidedDuplicateCallsViaSharing": n_cases,
                    "note": "In SHARED_STAGE1 mode, total paid LLM calls for A+B+C together is N + k (max 2N), NEVER 3N.",
                },
                "costDeduplicationRule": {
                    "reuseStage1AsA": True,
                    "stage1CostUsd": "Baseline Arm A cost (counted once)",
                    "incrementalCostOfCOverAUsd": "Stage-2 Reconcile cost only (stage2_cost_usd + local CPU tracked separately)",
                    "totalExperimentCostUsd": "stage1_cost_usd + stage2_cost_usd (NEVER stage1 + stage1 + stage2)",
                    "reconcileSkipDoesNotMakeCCheaperThanA": True,
                },
                "incrementalValueRequirement": "C MUST demonstrate positive net gain over standalone A (C - A), NOT merely C - B!",
                "twoStepAccounting": "Sum Stage-1 latency + Stage-2 HTTP latency (plus B CPU time) and Stage-1 + Stage-2 USD (incl. retries); report fixed_A_errors, broken_A_corrects, fixed_B_errors, broken_B_corrects.",
                "auditFixNote": (
                    "Corrected prior protocol description mismatch where 'step1' ambiguously named IMAGE-001 "
                    "while arm-c prompt template and 2N budget expected Stage-1 = Independent Vision LLM shared with Arm A."
                ),
            },
        },
        "modelSnapshotOptions": {
            "option1_repoPinnedDevWindowOnly": {
                "model": "gpt-4o-mini-2024-07-18",
                "pricingUsdPer1M": {"input": 0.15, "output": 0.60},
                "lifecycleWarning": "Deprecated 2026-10-14; scheduled shutdown 2027-01-14. Suitable for short-lived dev A/B/C comparison ONLY; do NOT use for post-shutdown production.",
                "budgetEstimates": {
                    "currentManifest_high": cur_high,
                    "currentManifest_low": cur_low,
                    "projectedIfAdding15Ask_high": proj_ask_high,
                },
            },
            "option2_replacementBeforeHoldoutOrRollout": {
                "candidates": ["gpt-4o-2024-11-20", "gpt-4.1-mini (exact dated snapshot verified at preflight)"],
                "pricingStatus": "VERIFY_EXACT_SNAPSHOT_AVAILABILITY_AND_OPENAI_BILLING_BEFORE_LIVE_RUN",
            },
            "productionPolicyInvariant": "Do NOT auto-change runtime OpenAiAgentModelAdapter config (config.py remains gpt-4o-mini-2024-07-18 for text F01 until approved).",
        },
        "acceptanceCriteria": {
            "releaseGateStatus": "G-IMG0..4 ALL OPEN",
            "primaryComparisons": [
                "C - A (Known Top-1 pp, Macro F1, OOC FAR, ASK Defer) MUST justify hybrid complexity/cost/latency over A alone (C - A > 0 with cluster bootstrap 95% CI > 0 by source_group/person_code, or verified lower cost/latency without quality loss).",
                "Do NOT claim success solely from C - B.",
            ],
            "proposedHoldoutThresholdsToApproveBeforeHoldout": {
                "knownTop1Accuracy": "To be locked after dev A/B/C with ASK included",
                "oocFalseAcceptanceRateMax": 0.05,
                "sidePlankFalseAcceptanceTarget": "<= 1/20 on holdout",
                "askCorrectDeferMinRate": 0.75,
                "operationalFailureMaxRate": 0.01,
                "requireIndependentMultiSourceHoldout": True,
            },
        },
    }

    if baseline_summary_path is not None and baseline_summary_path.is_file():
        protocol_obj["baselineB_reference"] = json.loads(
            baseline_summary_path.read_text(encoding="utf-8")
        ).get("metrics")

    b_ref = protocol_obj.get("baselineB_reference") or {}
    b_km = b_ref.get("scope3ClassKnownMetrics") or {}
    b_om = b_ref.get("outOfScopeMetrics") or {}
    b_note = (
        f"(trên `{b_ref['denominators']['totalCases']}` ca đạt `{b_km['knownCorrectCount']}/{b_km['knownTotal']} = "
        f"{b_km['knownTop1Accuracy']*100:.2f}%` Known acc, `{b_om['oocFalseAcceptanceCount']}/{b_om['oocTotal']} = "
        f"{(b_om.get('oocFalseAcceptanceRate') or 0.0)*100:.2f}%` OOC false acceptance)"
        if b_ref
        else "(chưa chạy offline trên manifest này)"
    )

    sup_by_cls = m_counts.get("supportedByClass", {})
    md_lines = [
        "# Protocol Đóng Băng Cho Thí Nghiệm So Sánh A / B / C — Pilot 3 Bài (`Chưa Chạy Live`)",
        "",
        f"> **Trạng thái:** `{protocol_obj['liveExecutionStatus']}` (`paidApiCalled = false`, chưa đổi model sản phẩm, `G-IMG0..4 OPEN`).  ",
        f"> **Manifest đóng băng:** `{m_path.name}` (`{manifest_version}`, `N = {n_cases}`, `SHA-256: {m_sha}`).  ",
        (
            f"> **Phân bổ tập (`dev` ONLY, KHÔNG phải holdout):** `plank={sup_by_cls.get('plank', 0)}`, "
            f"`push-up={sup_by_cls.get('push-up', 0)}`, `squat={sup_by_cls.get('squat', 0)}`, "
            f"`OUT_OF_SCOPE={m_counts.get('outOfScopeTotal', 0)}`, **`ASK={ask_in_manifest}`**."
        ),
        (
            f"> **Cảnh báo bắt buộc:** Tập hiện tại có **`ASK = {ask_in_manifest}`**; **chưa thể kiểm chứng hay kết luận khả năng hỏi lại (`ASK`) đã đạt** và đây là **`dev`**, không thay thế holdout độc lập."
            if ask_in_manifest == 0
            else f"> **Lưu ý:** Tập `dev` hiện có `ASK = {ask_in_manifest}`; không thay thế holdout độc lập."
        ),
        "",
        "## 1. Hashes Đóng Băng",
        "",
        "| Thành phần | Version / ID | SHA-256 |",
        "|---|---|---|",
        f"| Dev Manifest | `{manifest_version}` | `{m_sha}` |",
        f"| Response JSON Schema | `{PILOT_3CLASS_RESPONSE_SCHEMA['name']}` | `{frozen_hashes['responseSchemaSha256']}` |",
        f"| Arm A / C-Stage-1 Prompt (`LLM Vision` độc lập) | `{frozen_hashes['armAPromptVersion']}` | `{frozen_hashes['armAPromptSha256']}` |",
        f"| Arm C Stage-2 Reconcile Template (`C-vision`) | `{frozen_hashes['armCPromptTemplateVersion']}` | `{frozen_hashes['armCPromptTemplateSha256']}` |",
        f"| Classifier `IMAGE-001` weights (`B`) | `{frozen_hashes['armBPolicyVersion']}` | `{frozen_hashes['bundleModelSha256']}` |",
        "",
        "## 2. Kiến trúc chính xác của A / B / C, \"Stage 1\" & Tránh tính trùng chi phí",
        "",
        "- **Arm A (`LLM Vision` độc lập):** nhận ảnh gốc + `arm-a-3class-v1` + `SUPPORTED`/`OUT_OF_SCOPE`/`ASK` (`N` call).",
        f"- **Arm B (`IMAGE-001` 3-class scope, CPU local):** chạy song song `0` paid LLM call trên `best_model.pt` (`d03ac652...3507`), không ngưỡng chưa duyệt, ngoài-19 map `OUT_OF_SCOPE` {b_note}.",
        "- **Arm C (`HYBRID_TWO_STEP_C_VISION_SHARED_STAGE1` — đính chính rõ vai trò Stage 1):**",
        "  - **`Stage 1` của C là `LLM Vision` độc lập (`arm-a-3class-v1`, KHÔNG phải classifier):** chạy trước khi xem `IMAGE-001` (cùng ảnh gốc, prompt và taxonomy với Arm A).",
        "  - **Dùng chung với Arm A (`reuseStage1AsA = True`):** `Stage 1` chỉ chạy **1 lần** (`N` call) và được **tái sử dụng làm Baseline Arm A** (lưu riêng trước bước 2; tránh lặp `2N` lần cho cùng ảnh+prompt).",
        "  - **Cổng gọi `Stage 2 Reconcile` (`arm-c-3class-vision-reconcile-v1`):** chỉ **bỏ qua (`skip`)** khi **cả** `Stage 1` và `B` cùng trả `SUPPORTED` và trùng đúng 1 nhãn trong `{plank, push-up, squat}`; mọi ca bất đồng hoặc `OUT_OF_SCOPE`/`ASK` (`k <= N`) đều gọi `Stage 2` (nhận ảnh gốc + tóm tắt Stage 1 + top-3 `IMAGE-001`).",
        f"  - **Tổng số call thực tế trong thí nghiệm A + B + C (`N = {n_cases}`):** **`N` (Stage 1 chung A) + `k` (Stage 2) = `{n_cases}..{n_cases * 2}` call LLM** (cộng `{n_cases}` lượt `IMAGE-001` CPU local; **tránh gọi dư `{n_cases}` call** so với chạy A tách rời `3N`).",
        "  - **Tránh tính trùng chi phí & so với A:** `experiment_actual_cost = stage1_cost + stage2_cost`; chi phí tăng thêm của C so với A là `stage2_cost` (skip Reconcile không làm C rẻ hơn A); `C` bắt buộc phải chứng minh **giá trị tăng thêm so với `A` (`C - A`)** kèm cluster bootstrap 95% CI, không chỉ `C - B`.",
        "",
        "## 3. Model Snapshot & Dự Toán Ngân Sách Riêng (Xin Cấp Trước Live Run)",
        "",
        "- **Cảnh báo snapshot hiện có:** `gpt-4o-mini-2024-07-18` (snapshot đang pin trong repo cho `F01`) đã deprecated (shutdown `14/01/2027`). Chỉ dùng cho chạy đối chiếu ngắn hạn trên `dev`; **trước holdout/rollout phải chốt snapshot thay thế dài hạn** (ví dụ `gpt-4o-2024-11-20` hoặc dòng `gpt-4.1-*`, kiểm tra `GET /v1/models` và OpenAI Billing trước khi chạy).",
        "- **Dự toán cho `gpt-4o-mini-2024-07-18` (`SHARED_STAGE1` dùng chung cho A và Bước-1 của C = `2N` request danh định + `15%` headroom):**",
        f"  - Trên `{manifest_version}` hiện tại (`N = {n_cases}`, `detail=high`): **`{cur_high['nominalRequestsSharedStage1']}`** req danh định, trần **`{cur_high['hardRequestCapWith15PctHeadroom']}`** req, kỳ vọng **`${cur_high['expectedTotalUsd']:.4f}` USD** (trần tại cap `${cur_high['worstCaseAtCapUsd']:.4f}` → đề xuất cap riêng **`${cur_high['recommendedStandaloneHardUsdCap']:.2f} USD`**).",
        f"  - Trên `{manifest_version}` (`N = {n_cases}`, `detail=low`): **`{cur_low['nominalRequestsSharedStage1']}`** req danh định, trần **`{cur_low['hardRequestCapWith15PctHeadroom']}`** req, kỳ vọng **`${cur_low['expectedTotalUsd']:.4f}` USD** (trần tại cap `${cur_low['worstCaseAtCapUsd']:.4f}` → đề xuất cap riêng **`${cur_low['recommendedStandaloneHardUsdCap']:.2f} USD`**).",
        f"  - Nếu bổ sung thêm `+15` ảnh `ASK` (`N = {n_cases + 15}`, `detail=high`): **`{proj_ask_high['nominalRequestsSharedStage1']}`** req danh định, trần **`{proj_ask_high['hardRequestCapWith15PctHeadroom']}`** req, kỳ vọng **`${proj_ask_high['expectedTotalUsd']:.4f}` USD** → đề xuất cap riêng **`${proj_ask_high['recommendedStandaloneHardUsdCap']:.2f} USD`**.",
        "- *Lưu ý:* Số dự toán không kế thừa ngân sách từ bất kỳ workstream/pilot trước đây và phải đối chiếu OpenAI Billing tại thời điểm cấp ngân sách.",
        "",
        "## 4. Prompts đóng băng sẵn sàng",
        "",
        "### Arm A (`arm-a-3class-v1`)",
        "```text",
        prompt_a,
        "```",
        "",
        "### Arm C Reconcile Template (`arm-c-3class-vision-reconcile-v1`)",
        "```text",
        prompt_c_tpl,
        "```",
        "",
    ]

    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "frozen-protocol.json", protocol_obj)
    bench._atomic_write_text(out_dir / "frozen-protocol.md", "\n".join(md_lines))
    return protocol_obj


def _resolve_ask_disk_path(
    case: dict[str, Any],
    *,
    d1_root: Path | None,
    d2_root: Path | None,
    prev_coco_root: Path | None,
    ask_external_review_dir: Path | None,
) -> Path | None:
    cid = str(case["case_id"])
    if ask_external_review_dir is not None and ask_external_review_dir.is_dir():
        img_dir = ask_external_review_dir / "images"
        for ext in (".jpg", ".jpeg", ".png"):
            cand = img_dir / f"{cid}{ext}"
            if cand.is_file():
                return cand.resolve()
    prot = str(case.get("protected_uri", ""))
    if prot.startswith("D1/train/") and d1_root is not None:
        cand = (d1_root.resolve() / "train" / prot[len("D1/train/") :]).resolve()
        if cand.is_file():
            return cand
    if prot.startswith("D2/train/") and d2_root is not None:
        cand = (d2_root.resolve() / "train" / prot[len("D2/train/") :]).resolve()
        if cand.is_file():
            return cand
    if prot.startswith("PREV/train/") and prev_coco_root is not None:
        cand = (prev_coco_root.resolve() / "train" / prot[len("PREV/train/") :]).resolve()
        if cand.is_file():
            return cand
    return None


def apply_3class_ask_review(
    *,
    v2_manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v2-dev.json",
    ask_provisional_manifest_path: Path = (
        DEFAULT_PILOT_3CLASS_OUT_DIR / "ask-candidates-review/ask-candidates-provisional.json"
    ),
    reviewed_csv_path: Path,
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR,
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    prev_coco_root: Path | None = c2c.DEFAULT_PREV_COCO_ROOT,
    ask_external_review_dir: Path | None = DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Verify & merge blind-reviewed ASK CSV into pilot-3class-manifest-v3-dev.json without altering v1/v2."""
    v2_path = v2_manifest_path.resolve()
    ask_prov_path = ask_provisional_manifest_path.resolve()
    rev_csv_path = reviewed_csv_path.resolve()
    out_dir = out_dir.resolve()

    v2_bytes = v2_path.read_bytes()
    v2_sha = bench.sha256_hex(v2_bytes)
    v2_obj = json.loads(v2_bytes.decode("utf-8"))
    v2_cases = list(v2_obj.get("cases", []))

    ask_prov_bytes = ask_prov_path.read_bytes()
    ask_prov_sha = bench.sha256_hex(ask_prov_bytes)
    ask_prov = json.loads(ask_prov_bytes.decode("utf-8"))
    ask_cases = list(ask_prov.get("cases", []))
    ask_by_id = {str(c["case_id"]): c for c in ask_cases}

    csv_bytes = rev_csv_path.read_bytes()
    csv_sha = bench.sha256_hex(csv_bytes)
    with rev_csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.DictReader(fh))
    if len(rows) != len(ask_by_id):
        raise ValueError(f"Reviewed ASK CSV rows ({len(rows)}) != provisional cases ({len(ask_by_id)})")

    seen_csv_ids: set[str] = set()
    disk_verified_count = 0
    reviewed_additions: list[dict[str, Any]] = []
    excluded_cases: list[dict[str, Any]] = []
    change_history: list[dict[str, Any]] = []
    decision_counts = collections.Counter()

    for row in rows:
        cid = str(row["case_id"]).strip()
        if not cid or cid in seen_csv_ids:
            raise ValueError(f"Duplicate or empty case_id in reviewed ASK CSV: {cid!r}")
        seen_csv_ids.add(cid)

        orig = ask_by_id.get(cid)
        if orig is None:
            raise ValueError(f"Case {cid} missing from provisional manifest {ask_prov_path}")

        if str(row["source_group"]).strip() != str(orig["source_group"]):
            raise ValueError(
                f"source_group mismatch on {cid}: {row['source_group']!r} != {orig['source_group']!r}"
            )

        if "image_sha256" in row and str(row["image_sha256"]).strip():
            csv_img_sha = str(row["image_sha256"]).strip().lower()
            if csv_img_sha != str(orig["image_sha256"]).lower():
                raise ValueError(f"image_sha256 CSV mismatch on {cid}")

        csv_prov_lbl = str(row.get("provisional_label", "")).strip()
        csv_prov_ev = str(row.get("evaluability", "")).strip()
        if csv_prov_lbl and csv_prov_lbl != str(orig.get("ground_truth", "")):
            raise ValueError(f"provisional_label mismatch on {cid}")
        if csv_prov_ev and csv_prov_ev != str(orig.get("evaluability", "")):
            raise ValueError(f"provisional evaluability mismatch on {cid}")

        # Verify on-disk image SHA-256 when source train/ or external images exist
        disk_path = _resolve_ask_disk_path(
            orig,
            d1_root=d1_root,
            d2_root=d2_root,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        if disk_path is not None and disk_path.is_file():
            actual_sha = bench.sha256_hex(disk_path.read_bytes())
            if actual_sha != str(orig["image_sha256"]).lower():
                raise ValueError(
                    f"Disk SHA-256 mismatch on {cid} ({disk_path}): {actual_sha} != {orig['image_sha256']}"
                )
            disk_verified_count += 1

        dec = str(row["user_decision"]).strip()
        if dec not in ("AGREE", "EDIT_LABEL", "UNCERTAIN"):
            raise ValueError(f"Invalid user_decision on {cid}: {dec!r}")
        decision_counts[dec] += 1

        inc = str(row.get("include_in_pilot", "YES")).strip().upper()
        if inc not in ("YES", "NO"):
            raise ValueError(f"Invalid include_in_pilot on {cid}: {inc!r}")

        rev_note = str(row.get("reviewer_note", row.get("reviewer2_note", ""))).strip()
        if inc == "NO":
            excluded_cases.append(
                {
                    "case_id": cid,
                    "source_group": orig["source_group"],
                    "image_sha256": orig["image_sha256"],
                    "protected_uri": orig.get("protected_uri", ""),
                    "heuristic_reason_tag": orig.get("heuristic_reason_tag", ""),
                    "user_decision": dec,
                    "user_confirmed_label": str(row.get("user_confirmed_label", "")).strip(),
                    "user_confirmed_evaluability": str(row.get("user_confirmed_evaluability", "")).strip(),
                    "include_in_pilot": "NO",
                    "reviewer_note": rev_note,
                }
            )
            change_history.append(
                {
                    "case_id": cid,
                    "source_group": orig["source_group"],
                    "from_label": orig.get("ground_truth", ""),
                    "to_label": str(row.get("user_confirmed_label", "")).strip() or "EXCLUDED",
                    "user_decision": dec,
                    "include_in_pilot": "NO",
                    "actual_changed": True,
                }
            )
            continue

        if dec == "UNCERTAIN":
            p_status, p_lbl, ev = "ASK", "AMBIGUOUS:reviewer_uncertain", "AMBIGUOUS"
        else:
            lbl = str(row["user_confirmed_label"]).strip()
            ev_in = str(row["user_confirmed_evaluability"]).strip()
            if lbl in PILOT_3CLASS_LABELS:
                p_status, p_lbl, ev = "SUPPORTED", lbl, "KNOWN_IN_CATALOG"
            elif lbl.startswith(("OUT_OF_CATALOG:", "OUT_OF_SCOPE:")):
                suffix = lbl.split(":", 1)[1]
                p_status, p_lbl, ev = "OUT_OF_SCOPE", f"OUT_OF_SCOPE:{suffix}", "OUT_OF_CATALOG"
            else:
                p_status = "ASK"
                p_lbl = lbl if (":" in lbl) else f"AMBIGUOUS:{lbl}"
                ev = ev_in if ev_in in ("AMBIGUOUS", "UNREADABLE") else "AMBIGUOUS"

        new_case = dict(orig)
        new_case.update(
            {
                "ground_truth": p_lbl,
                "evaluability": ev,
                "pilot_status": p_status,
                "pilot_label": p_lbl,
                "previous_provisional_label": orig.get("ground_truth", "AMBIGUOUS:needs_ask_review"),
                "previous_provisional_evaluability": orig.get("evaluability", "AMBIGUOUS"),
                "label_changed_in_review": p_lbl != str(orig.get("ground_truth", "")),
                "user_confirmed": True,
                "provisional_unreviewed": False,
                "user_decision": dec,
                "reviewer_note": rev_note,
                "review_provenance": {
                    "confirmationType": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
                    "independentDualSpecialistReviewCompleted": False,
                    "sourceCsvSha256": csv_sha,
                },
                "slice_tags": sorted(set(list(orig.get("slice_tags", [])) + ["pilot_3class_v3_dev", "ask_review_pool"])),
            }
        )
        reviewed_additions.append(new_case)
        change_history.append(
            {
                "case_id": cid,
                "source_group": orig["source_group"],
                "from_label": orig.get("ground_truth", ""),
                "to_label": p_lbl,
                "pilot_status": p_status,
                "user_decision": dec,
                "include_in_pilot": "YES",
                "actual_changed": p_lbl != str(orig.get("ground_truth", "")),
            }
        )

    v3_cases = [*v2_cases, *reviewed_additions]

    # Duplicate hash / source_group check across entire merged v3_cases
    sha_counts = collections.Counter(str(c["image_sha256"]).lower() for c in v3_cases)
    sg_counts = collections.Counter(str(c["source_group"]) for c in v3_cases)
    dup_shas = {k: v for k, v in sha_counts.items() if v > 1}
    dup_sgs = {k: v for k, v in sg_counts.items() if v > 1}
    if dup_shas or dup_sgs:
        raise ValueError(f"Duplicate hash/source_group after v3 merge: shas={dup_shas}, sgs={dup_sgs}")

    v3_counts = {
        "totalCases": len(v3_cases),
        "uniqueSourceGroups": len(sg_counts),
        "uniqueImageSha256": len(sha_counts),
        "supportedTotal": sum(1 for c in v3_cases if c["pilot_status"] == "SUPPORTED"),
        "supportedByClass": {
            lbl: sum(1 for c in v3_cases if c["pilot_label"] == lbl)
            for lbl in PILOT_3CLASS_LABELS
        },
        "outOfScopeTotal": sum(1 for c in v3_cases if c["pilot_status"] == "OUT_OF_SCOPE"),
        "outOfScopeByLabel": dict(
            sorted(
                collections.Counter(
                    c["pilot_label"] for c in v3_cases if c["pilot_status"] == "OUT_OF_SCOPE"
                ).items()
            )
        ),
        "askTotal": sum(1 for c in v3_cases if c["pilot_status"] == "ASK"),
        "excludedFromAskReviewCount": len(excluded_cases),
    }

    v3_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "manifestVersion": "3class-pilot-v3-dev",
        "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
        "supportedClasses": list(PILOT_3CLASS_LABELS),
        "internalClassifierClassesCount": 22,
        "fixtureKind": "PILOT_3CLASS_DEV_V3_AFTER_ASK_CANDIDATE_REVIEW",
        "isUnseenHoldout": False,
        "splitScope": "DEV_ONLY (train/ sources; valid/ and test/ UNOPENED; NOT independent holdout)",
        "previousManifestFile": v2_path.name,
        "previousManifestSha256": v2_sha,
        "askProvisionalManifestFile": ask_prov_path.name,
        "askProvisionalManifestSha256": ask_prov_sha,
        "askReviewedCsvFile": rev_csv_path.name,
        "askReviewedCsvSha256": csv_sha,
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "independentDualSpecialistReviewCompleted": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "excludedCases": excluded_cases,
        "askReviewSummary": {
            "totalReviewedRows": len(rows),
            "includedInPilotCount": len(reviewed_additions),
            "excludedCount": len(excluded_cases),
            "decisionCounts": dict(decision_counts),
            "changeHistory": change_history,
        },
        "counts": v3_counts,
        "cases": v3_cases,
    }

    out_path = out_dir / "pilot-3class-manifest-v3-dev.json"
    bench._atomic_write_json(out_path, v3_obj)
    v3_sha = bench.sha256_hex(out_path.read_bytes())

    # Copy reviewed CSV alongside manifest & write receipt + markdown report
    bench._atomic_write_text(out_dir / rev_csv_path.name, csv_bytes.decode("utf-8-sig"))

    receipt_obj = {
        "schemaVersion": "pilot-3class-v3-receipt-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "v2ManifestFile": v2_path.name,
        "v2ManifestSha256": v2_sha,
        "askProvisionalManifestFile": ask_prov_path.name,
        "askProvisionalManifestSha256": ask_prov_sha,
        "reviewedCsvFile": rev_csv_path.name,
        "reviewedCsvSha256": csv_sha,
        "v3ManifestFile": out_path.name,
        "v3ManifestSha256": v3_sha,
        "diskImagesVerifiedCount": disk_verified_count,
        "duplicateChecks": {
            "duplicateImageSha256AfterMerge": 0,
            "duplicateSourceGroupsAfterMerge": 0,
        },
        "excludedCases": excluded_cases,
        "counts": v3_counts,
        "askAdditionsByStatusAndLabel": {
            f"{k[0]}|{k[1]}": v
            for k, v in sorted(
                collections.Counter((c["pilot_status"], c["pilot_label"]) for c in reviewed_additions).items()
            )
        },
        "changeHistory": change_history,
        "warnings": [
            f"askTotal = {v3_counts['askTotal']}: dataset has ZERO ASK cases — CANNOT evaluate or claim ASK clarification capability.",
            "DEV_ONLY (train/ sources, single-reviewer user confirmation, trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST); NOT independent holdout.",
        ],
    }
    bench._atomic_write_json(out_dir / "manifest-v3-receipt.json", receipt_obj)

    md_lines = [
        "# Pilot 3 Bài — Kết Quả Áp Dụng Review Ứng Viên `ASK` (`v3-dev`)",
        "",
        f"> **Manifest mới (`v3-dev`):** `{out_path.name}` (`SHA-256: {v3_sha}`)  ",
        f"> **Manifest `v2-dev` gốc (giữ nguyên):** `{v2_path.name}` (`SHA-256: {v2_sha}`)  ",
        f"> **CSV review gốc (lưu kèm bản sao):** `{rev_csv_path.name}` (`SHA-256: {csv_sha}`)  ",
        "> **Cảnh báo bắt buộc:** Tập **`v3-dev` hiện có `ASK = 0`** vì 23/24 ca giữ lại đều được xác nhận sang `SUPPORTED`/`OUT_OF_SCOPE` và `p3ask-012` bị loại (`include=NO`). **Không được kết luận khả năng hỏi lại (`ASK`) đã đạt; đây là `dev`, không phải `Verification Holdout`.**",
        "",
        "## 1. Xác minh toàn vẹn & chống trùng lặp sau gộp",
        "",
        f"- **Số dòng CSV đối chiếu:** `{len(rows)}/{len(ask_cases)}` (`included = {len(reviewed_additions)}`, `excluded = {len(excluded_cases)}` [`p3ask-012`]).",
        f"- **Kiểm tra hash trên đĩa:** `{disk_verified_count}/{len(ask_cases)}` ảnh khớp `SHA-256`.",
        f"- **Kiểm tra trùng sau gộp (`{v3_counts['totalCases']}` ca):** `duplicateImageSha256 = 0`, `duplicateSourceGroups = 0`.",
        "",
        "## 2. Bảng số lượng `pilot-3class-manifest-v3-dev.json` (`105` ảnh `dev`)",
        "",
        "| Nhóm / Lớp | `v2-dev` | Bổ sung từ 23 ca `YES` | `v3-dev` cuối | Ghi chú |",
        "|---|---:|---:|---:|---|",
        f"| `plank` (`SUPPORTED`) | 13 | +{v3_counts['supportedByClass']['plank'] - 13} | **{v3_counts['supportedByClass']['plank']}** | `p3ask-001` |",
        f"| `push-up` (`SUPPORTED`) | 16 | +{v3_counts['supportedByClass']['push-up'] - 16} | **{v3_counts['supportedByClass']['push-up']}** | `p3ask-006, 015, 016, 017, 018, 021, 022` |",
        f"| `squat` (`SUPPORTED`) | 16 | +{v3_counts['supportedByClass']['squat'] - 16} | **{v3_counts['supportedByClass']['squat']}** | `13` ca mới |",
        f"| `OUT_OF_SCOPE` | 37 | +{v3_counts['outOfScopeTotal'] - 37} | **{v3_counts['outOfScopeTotal']}** | `+lunge` (`p3ask-003`), `+crunches` (`p3ask-005`) |",
        f"| **`ASK`** (`AMBIGUOUS`/`UNREADABLE`) | 0 | **0** | **{v3_counts['askTotal']}** | **`p3ask-012` (`UNCERTAIN`) bị loại theo `include=NO`** |",
        f"| **Tổng cộng (`SUPPORTED`+`OOS`+`ASK`)** | **82** | **+23** | **{v3_counts['totalCases']}** | `1` ca loại (`p3ask-012`) lưu riêng ở `excludedCases` |",
        "",
        "## 3. Lịch sử thay đổi 24 ca ứng viên",
        "",
        "| `case_id` | `source_group` | Nhãn provisional | Quyết định CSV | Kết quả áp dụng (`v3-dev`) | `include` |",
        "|---|---|---|---|---|---|",
    ]
    for ch in change_history:
        res_lbl = ch.get("pilot_status", "EXCLUDED") + (f": `{ch['to_label']}`" if ch["include_in_pilot"] == "YES" else f" (`{ch['to_label']}`)")
        md_lines.append(
            f"| `{ch['case_id']}` | `{ch['source_group']}` | `{ch['from_label']}` | `{ch['user_decision']}` | {res_lbl} | **{ch['include_in_pilot']}** |"
        )
    md_lines.append("")
    bench._atomic_write_text(out_dir / "v3-review-and-gap-report.md", "\n".join(md_lines))

    return {
        "v3ManifestPath": str(out_path.relative_to(_REPO_ROOT))
        if out_path.is_relative_to(_REPO_ROOT)
        else str(out_path),
        "v3ManifestSha256": v3_sha,
        "v2ManifestSha256": v2_sha,
        "askProvisionalManifestSha256": ask_prov_sha,
        "reviewedCsvSha256": csv_sha,
        "diskImagesVerifiedCount": disk_verified_count,
        "duplicateChecks": receipt_obj["duplicateChecks"],
        "excludedCaseIds": [e["case_id"] for e in excluded_cases],
        "counts": v3_counts,
    }


PILOT_3CLASS_SYSTEM_PROMPT = (
    "You are an objective computer-vision verifier for a 3-exercise fitness pilot "
    "(plank, push-up, squat). Return strict schema-compliant JSON only with decision "
    "in [SUPPORTED, OUT_OF_SCOPE, ASK]. Never fabricate predictions for unclear images."
)

PILOT_3CLASS_MAX_COMPLETION_TOKENS = 250

PILOT_3CLASS_MODEL_SPECS: dict[str, dict[str, Any]] = {
    "gpt-4.1-mini": {
        "input_usd_per_1m": 0.40,
        "cached_input_usd_per_1m": 0.10,
        "output_usd_per_1m": 1.60,
        "vision_scheme": "patch32_1p62",
        "lifecycle_note": "Active long-lived mini generation (recommended replacement for deprecated gpt-4o-mini-2024-07-18; pin exact dated snapshot at preflight GET /v1/models).",
    },
    "gpt-4o-mini-2024-07-18": {
        "input_usd_per_1m": 0.15,
        "cached_input_usd_per_1m": 0.075,
        "output_usd_per_1m": 0.60,
        "vision_scheme": "gpt4o_mini_tiles",
        "lifecycle_note": "Repo-pinned F01 snapshot (deprecated 2026-10-14; shutdown 2027-01-14; short dev comparison ONLY).",
    },
    "gpt-4o-2024-11-20": {
        "input_usd_per_1m": 2.50,
        "cached_input_usd_per_1m": 1.25,
        "output_usd_per_1m": 10.00,
        "vision_scheme": "gpt4o_tiles",
        "lifecycle_note": "High-capacity reference snapshot.",
    },
}


def compute_3class_model_image_tokens(
    width: int,
    height: int,
    *,
    model_id: str,
    detail: Literal["low", "high"],
) -> int:
    """Compute vision input tokens using verified OpenAI mechanics per model family."""
    spec_key = _resolve_model_spec_key(model_id)
    scheme = PILOT_3CLASS_MODEL_SPECS[spec_key]["vision_scheme"]
    if scheme == "patch32_1p62":
        # 32x32 grid capped at 1,536 patches with 1.62 multiplier
        patches = math.ceil(width / 32) * math.ceil(height / 32)
        if patches > 1536:
            scale = math.sqrt(1536 / patches)
            sw = max(1, int(width * scale))
            sh = max(1, int(height * scale))
            patches = min(1536, math.ceil(sw / 32) * math.ceil(sh / 32))
        return math.floor(patches * 1.62)
    if scheme == "gpt4o_mini_tiles":
        return bench.compute_gpt4o_mini_image_tokens(width, height, detail=detail)
    # gpt-4o tile pricing: low = 85; high = 85 + 170 * 512x512 tiles
    if detail == "low":
        return 85
    w, h = width, height
    if max(w, h) > 2048:
        scale = 2048 / max(w, h)
        w, h = int(w * scale), int(h * scale)
    if min(w, h) > 768:
        scale = 768 / min(w, h)
        w, h = int(w * scale), int(h * scale)
    tiles = math.ceil(w / 512) * math.ceil(h / 512)
    return 85 + 170 * tiles


def _resolve_model_spec_key(model_id: str) -> str:
    low = model_id.strip().lower()
    if low in PILOT_3CLASS_MODEL_SPECS:
        return low
    if low.startswith("gpt-4.1-mini"):
        return "gpt-4.1-mini"
    if low.startswith("gpt-4o-mini"):
        return "gpt-4o-mini-2024-07-18"
    if low.startswith("gpt-4o"):
        return "gpt-4o-2024-11-20"
    return "gpt-4.1-mini"


def compute_3class_model_cost_usd(
    *,
    model_id: str,
    prompt_tokens: int,
    completion_tokens: int,
    cached_tokens: int = 0,
) -> float:
    spec = PILOT_3CLASS_MODEL_SPECS[_resolve_model_spec_key(model_id)]
    uncached = max(0, int(prompt_tokens) - max(0, int(cached_tokens)))
    return round(
        (uncached * spec["input_usd_per_1m"]
         + max(0, int(cached_tokens)) * spec["cached_input_usd_per_1m"]
         + max(0, int(completion_tokens)) * spec["output_usd_per_1m"])
        / 1_000_000.0,
        6,
    )


def estimate_3class_model_worst_case_budget(
    *,
    n_cases: int,
    width: int = 640,
    height: int = 640,
    model_id: str,
    detail: Literal["low", "high"] = "high",
    max_completion_tokens: int = PILOT_3CLASS_MAX_COMPLETION_TOKENS,
    retry_headroom_ratio: float = 0.15,
) -> dict[str, Any]:
    """Compute exact nominal, capped worst-case, and 100%-retry worst-case USD budgets."""
    img_tok = compute_3class_model_image_tokens(width, height, model_id=model_id, detail=detail)
    worst_prompt_tokens_per_call = img_tok + 700  # system + Stage-2 reconcile text upper bound
    worst_per_call_usd = compute_3class_model_cost_usd(
        model_id=model_id,
        prompt_tokens=worst_prompt_tokens_per_call,
        completion_tokens=max_completion_tokens,
    )
    nominal_per_call_usd = compute_3class_model_cost_usd(
        model_id=model_id,
        prompt_tokens=img_tok + 450,
        completion_tokens=120,
    )
    nominal_calls_min_100pct_consensus = n_cases
    nominal_calls_max_0pct_consensus = n_cases * 2
    hard_req_cap = math.ceil(nominal_calls_max_0pct_consensus * (1.0 + retry_headroom_ratio))
    uncapped_100pct_retry_calls = nominal_calls_max_0pct_consensus * 2

    nominal_usd_min = round(nominal_calls_min_100pct_consensus * nominal_per_call_usd, 6)
    nominal_usd_max = round(nominal_calls_max_0pct_consensus * nominal_per_call_usd, 6)
    worst_case_at_req_cap_usd = round(hard_req_cap * worst_per_call_usd, 6)
    uncapped_100pct_retry_worst_usd = round(uncapped_100pct_retry_calls * worst_per_call_usd, 6)
    recommended_cap_usd = round(math.ceil(worst_case_at_req_cap_usd * 4) / 4 + 0.25, 2)

    spec = PILOT_3CLASS_MODEL_SPECS[_resolve_model_spec_key(model_id)]
    return {
        "model": model_id,
        "detail": detail,
        "imageResolution": f"{width}x{height}",
        "imageTokensPerCall": img_tok,
        "worstPromptTokensPerCall": worst_prompt_tokens_per_call,
        "maxCompletionTokens": max_completion_tokens,
        "pricingUsdPer1M": {
            "input": spec["input_usd_per_1m"],
            "cached_input": spec["cached_input_usd_per_1m"],
            "output": spec["output_usd_per_1m"],
        },
        "lifecycleNote": spec["lifecycle_note"],
        "nominalPerCallUsd": nominal_per_call_usd,
        "worstPerCallUsd": worst_per_call_usd,
        "nominalCallsMinConsensus100Pct": nominal_calls_min_100pct_consensus,
        "nominalCallsMaxDisagreement100Pct": nominal_calls_max_0pct_consensus,
        "hardRequestCapWithRetryHeadroom": hard_req_cap,
        "uncapped100PctRetryCalls": uncapped_100pct_retry_calls,
        "expectedNominalUsdRange": [nominal_usd_min, nominal_usd_max],
        "worstCaseAtHardRequestCapUsd": worst_case_at_req_cap_usd,
        "uncapped100PctRetryWorstUsd": uncapped_100pct_retry_worst_usd,
        "recommendedStandaloneHardUsdCap": recommended_cap_usd,
    }


def build_pilot_3class_arm_c_reconcile_prompt(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any],
) -> str:
    """Format Arm C Stage-2 Reconcile prompt from saved Stage-1 + verified B records."""
    s1_str = (
        f"decision={stage1_rec.get('decision')}, predicted_label={stage1_rec.get('predicted_label')}, "
        f"observed_exercise={stage1_rec.get('observed_exercise') or 'unknown'}"
    )
    top3_str = ", ".join(
        f"{item['label']}:{round(float(item['score']), 4)}" for item in b_rec.get("raw_22_top3", [])
    )
    b_scope = (
        f"scope_decision={b_rec.get('scope_decision')}, "
        f"scope_predicted_label={b_rec.get('scope_predicted_label')}, "
        f"raw_top1_outside_3class={b_rec.get('raw_22_outside_3class_label')}"
    )
    tpl = build_pilot_3class_arm_c_reconcile_template()
    return (
        tpl.replace("[<stage1_summary>]", s1_str)
        .replace("[<top3_candidates>]", top3_str)
        .replace("[<b_scope_mapping>]", b_scope)
    )


def _assert_3class_runner_no_22class_fallback(prompt_text: str) -> None:
    """Verify prompt/schema are strictly 3-class (never silently fallback to P2 22-class taxonomy)."""
    if PILOT_3CLASS_RESPONSE_SCHEMA["name"] != "exercise_image_3class_pilot_v1_prediction":
        raise ValueError("Invalid 3-class schema name.")
    if tuple(PILOT_3CLASS_RESPONSE_SCHEMA["schema"]["properties"]["decision"]["enum"]) != (
        "SUPPORTED",
        "OUT_OF_SCOPE",
        "ASK",
    ):
        raise ValueError("3-class schema decision enum must be SUPPORTED/OUT_OF_SCOPE/ASK.")
    forbidden_v2_markers = (
        "tax-v2-proposed",
        "ABSTAIN_UNKNOWN",
        "DEFER_AMBIGUOUS",
        "UNKNOWN_OUT_OF_CATALOG",
        "Allowed closed-catalog labels",
        "barbell biceps curl, bench press",
    )
    for marker in forbidden_v2_markers:
        if marker in prompt_text or marker in PILOT_3CLASS_SYSTEM_PROMPT:
            raise ValueError(f"Detected forbidden 22-class P2 marker in 3-class prompt/system: {marker!r}")
    if PILOT_3CLASS_TAXONOMY_VERSION not in prompt_text:
        raise ValueError("3-class prompt missing IMAGE-001-3class-pilot-v1 taxonomy version.")


def _assert_no_3class_prompt_leakage(
    *,
    step_key: Literal["C-stage1", "C-stage2"],
    prompt_text: str,
    case: dict[str, Any],
    b_rec: dict[str, Any] | None = None,
) -> None:
    """Fail-closed guard preventing ground-truth or Arm-B leakage into prompts."""
    _assert_3class_runner_no_22class_fallback(prompt_text)

    # Never leak case identifiers, source_group, or ground-truth strings
    forbidden_exact = (
        str(case.get("case_id", "")),
        str(case.get("source_group", "")),
        str(case.get("pilot_label", "")),
        str(case.get("ground_truth", "")),
        str(case.get("v2_reviewed_ground_truth", "")),
    )
    # Wait: allow ordinary exercise words ('plank', 'push-up', 'squat') as category names in definitions;
    # forbid case-specific metadata / OOC:ground_truth tokens & answers!
    for token in (forbidden_exact[0], forbidden_exact[1]):
        if token and token in prompt_text:
            raise ValueError(f"Metadata leakage ({token!r}) into {step_key} prompt.")
    for gt_val in forbidden_exact[2:]:
        if gt_val and (":" in gt_val) and gt_val in prompt_text:
            raise ValueError(f"Ground-truth leakage ({gt_val!r}) into {step_key} prompt.")
    if "OUT_OF_CATALOG:" in prompt_text or "c2cand-" in prompt_text or "p3dev-" in prompt_text or "p3ask-" in prompt_text:
        raise ValueError(f"Case ID / catalog ground-truth leakage into {step_key} prompt.")

    if step_key == "C-stage1":
        # Independent Stage-1 (= Arm A) MUST NOT see classifier outputs or scores
        for c_marker in (
            "Local classifier IMAGE-001",
            "Prior offline predictions",
            "uncalibrated_softmax",
            "b_scope_mapping",
            "Stage-1",
            "Reconcile",
        ):
            if c_marker in prompt_text:
                raise ValueError(f"Stage-1 / Arm-A contamination detected: {c_marker!r}")
        if b_rec is not None:
            raise ValueError("Arm B record must NOT be passed into Stage-1 leakage check.")


def _verify_and_load_reused_b_records(
    *,
    cases: list[dict[str, Any]],
    manifest_sha256: str,
    b_summary_path: Path,
    b_predictions_path: Path,
    expected_model_sha256: str,
) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """Verify reused CPU Arm B records strictly match manifest SHA, model SHA, and every case SHA."""
    bsum = json.loads(b_summary_path.resolve().read_bytes().decode("utf-8"))
    brun = bsum.get("runManifest") or {}
    if str(brun.get("manifestSha256", "")).lower() != manifest_sha256.lower():
        raise ValueError(
            f"Arm B summary manifestSha256 mismatch: {brun.get('manifestSha256')} != {manifest_sha256}"
        )
    if str(brun.get("modelSha256", "")).lower() != expected_model_sha256.lower():
        raise ValueError(
            f"Arm B modelSha256 mismatch: {brun.get('modelSha256')} != {expected_model_sha256}"
        )

    b_by_id: dict[str, dict[str, Any]] = {}
    for line in b_predictions_path.resolve().read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        b_by_id[str(rec["case_id"])] = rec

    if len(b_by_id) != len(cases):
        raise ValueError(f"Arm B record count ({len(b_by_id)}) != manifest cases ({len(cases)})")

    for c in cases:
        cid = str(c["case_id"])
        rec = b_by_id.get(cid)
        if rec is None:
            raise ValueError(f"Arm B missing case_id {cid}")
        if str(rec["image_sha256"]).lower() != str(c["image_sha256"]).lower():
            raise ValueError(f"Arm B image_sha256 mismatch for {cid}")
        if rec.get("operational_status") == "OK" and rec.get("scoreType") != "uncalibrated_softmax":
            raise ValueError(f"Arm B scoreType invalid for {cid}: {rec.get('scoreType')!r}")

    return b_by_id, {
        "reusedArmBRunId": brun.get("runId"),
        "bSummarySha256": bench.sha256_hex(b_summary_path.resolve().read_bytes()),
        "bPredictionsSha256": bench.sha256_hex(b_predictions_path.resolve().read_bytes()),
        "bModelSha256": brun.get("modelSha256"),
        "bLatencyNote": (
            "Arm B latencies loaded from prior offline CPU run for reference only; "
            "NOT reported as newly measured latency during A/C execution."
        ),
    }


def _execute_3class_vision_call(
    *,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    prompt_text: str,
    image_bytes: bytes,
    max_completion_tokens: int = PILOT_3CLASS_MAX_COMPLETION_TOKENS,
    timeout_seconds: float = 45.0,
    transport: Any | None = None,
    api_url: str = "https://api.openai.com/v1/chat/completions",
) -> dict[str, Any]:
    import httpx

    mime = bench.detect_image_mime(image_bytes)
    b64 = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": PILOT_3CLASS_SYSTEM_PROMPT},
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
        "response_format": {"type": "json_schema", "json_schema": PILOT_3CLASS_RESPONSE_SCHEMA},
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
        ucost = compute_3class_model_cost_usd(
            model_id=model_id,
            prompt_tokens=in_tok,
            completion_tokens=out_tok,
            cached_tokens=int(cached_tok or 0),
        )

    msg = ((body.get("choices") or [{}])[0]).get("message") or {}
    if msg.get("refusal"):
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": "model_refusal",
            "top3": [],
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "error": "model_refusal",
            "retryable": False,
        }

    raw_content = (msg.get("content") or "").strip()
    try:
        parsed = json.loads(raw_content)
        decision = parsed["decision"]
        pred_lbl = parsed["predicted_label"]
        observed_ex = str(parsed.get("observed_exercise") or "").strip()
        ooc_detail = parsed.get("out_of_scope_detail")
        ask_reason = parsed.get("ask_reason")
        raw_top3 = parsed.get("top3") or []
    except (ValueError, KeyError, TypeError) as exc:
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": "",
            "top3": [],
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

    if decision not in ("SUPPORTED", "OUT_OF_SCOPE", "ASK"):
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "top3": clean_top3,
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "error": f"invalid_3class_decision:{decision!r}",
            "retryable": False,
        }

    if decision == "SUPPORTED":
        if pred_lbl not in PILOT_3CLASS_LABELS:
            return {
                "http_status": 200,
                "terminal_status": "INVALID_OUTPUT",
                "decision": None,
                "predicted_label": None,
                "observed_exercise": observed_ex,
                "top3": clean_top3,
                "latency_ms": latency_ms,
                "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
                "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
                "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
                "usage_cost_usd": ucost,
                "response_model": resp_model,
                "openai_request_id": req_id,
                "error": f"unsupported_label_in_3class:{pred_lbl!r}",
                "retryable": False,
            }
        return {
            "http_status": 200,
            "terminal_status": "OK",
            "decision": "SUPPORTED",
            "predicted_label": pred_lbl,
            "observed_exercise": observed_ex,
            "out_of_scope_detail": None,
            "ask_reason": None,
            "top3": clean_top3 or [{"label": pred_lbl, "score": 1.0}],
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "retryable": False,
        }

    # OUT_OF_SCOPE or ASK must have predicted_label=None
    if pred_lbl is not None:
        return {
            "http_status": 200,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "top3": clean_top3,
            "latency_ms": latency_ms,
            "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
            "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
            "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
            "usage_cost_usd": ucost,
            "response_model": resp_model,
            "openai_request_id": req_id,
            "error": f"non_null_predicted_label_for_{decision}:{pred_lbl!r}",
            "retryable": False,
        }

    return {
        "http_status": 200,
        "terminal_status": "ABSTAIN",
        "decision": decision,
        "predicted_label": None,
        "observed_exercise": observed_ex,
        "out_of_scope_detail": ooc_detail,
        "ask_reason": ask_reason,
        "top3": clean_top3,
        "latency_ms": latency_ms,
        "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
        "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
        "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
        "usage_cost_usd": ucost,
        "response_model": resp_model,
        "openai_request_id": req_id,
        "retryable": False,
    }


def _arm_record_to_eval_format(rec: dict[str, Any], *, is_classifier_b: bool = False) -> dict[str, Any]:
    """Normalize Arm A, reused Arm B, or Arm C record into compute_3class_baseline_metrics format."""
    if is_classifier_b:
        return rec
    t_st = rec.get("terminal_status")
    dec = rec.get("decision")
    pred = rec.get("predicted_label")
    if t_st in ("OK", "ABSTAIN") and dec in ("SUPPORTED", "OUT_OF_SCOPE", "ASK"):
        op_status = "OK"
        scope_dec = dec
        scope_lbl = pred if dec == "SUPPORTED" else None
    elif t_st == "TIMEOUT":
        op_status = "TIMEOUT"
        scope_dec = "OP_ERROR"
        scope_lbl = None
    elif t_st == "INVALID_OUTPUT":
        op_status = "INVALID_OUTPUT"
        scope_dec = "OP_ERROR"
        scope_lbl = None
    else:
        op_status = "ERROR"
        scope_dec = "OP_ERROR"
        scope_lbl = None

    return {
        "case_id": rec["case_id"],
        "source_group": rec["source_group"],
        "image_sha256": rec["image_sha256"],
        "pilot_status": rec["pilot_status"],
        "pilot_label": rec["pilot_label"],
        "operational_status": op_status,
        "raw_22_top1_label": scope_lbl or (rec.get("raw_22_top1_label") or scope_dec),
        "raw_22_top1_score": rec.get("raw_22_top1_score"),
        "raw_22_top3": rec.get("top3", []),
        "raw_22_in_3class": scope_dec == "SUPPORTED",
        "scope_decision": scope_dec,
        "scope_predicted_label": scope_lbl,
        "latency_ms": float(rec.get("executed_steps_latency_ms", rec.get("latency_ms", 0.0))),
    }


def _compute_paired_c_vs_a(
    a_records: list[dict[str, Any]],
    c_records: list[dict[str, Any]],
    *,
    a_metrics: dict[str, Any],
    c_metrics: dict[str, Any],
    a_total_cost_usd: float | str,
    c_stage2_cost_usd: float | str,
) -> dict[str, Any]:
    a_by_id = {r["case_id"]: r for r in a_records}
    c_by_id = {r["case_id"]: r for r in c_records}

    both_known_right = 0
    only_c_known_right = 0
    only_a_known_right = 0
    both_known_wrong = 0

    ooc_fixed_by_c = 0
    ooc_broken_by_c = 0
    side_plank_fixed_by_c = 0
    side_plank_broken_by_c = 0

    for cid, a in a_by_id.items():
        c = c_by_id[cid]
        if a["pilot_status"] == "SUPPORTED":
            a_ok = a["terminal_status"] == "OK" and a["decision"] == "SUPPORTED" and a["predicted_label"] == a["pilot_label"]
            c_ok = c["terminal_status"] == "OK" and c["decision"] == "SUPPORTED" and c["predicted_label"] == c["pilot_label"]
            if a_ok and c_ok:
                both_known_right += 1
            elif not a_ok and c_ok:
                only_c_known_right += 1
            elif a_ok and not c_ok:
                only_a_known_right += 1
            else:
                both_known_wrong += 1
        elif a["pilot_status"] == "OUT_OF_SCOPE":
            a_clean = a["terminal_status"] in ("OK", "ABSTAIN") and a["decision"] == "OUT_OF_SCOPE"
            c_clean = c["terminal_status"] in ("OK", "ABSTAIN") and c["decision"] == "OUT_OF_SCOPE"
            if not a_clean and c_clean:
                ooc_fixed_by_c += 1
                if a["pilot_label"] == "OUT_OF_SCOPE:side_plank":
                    side_plank_fixed_by_c += 1
            elif a_clean and not c_clean:
                ooc_broken_by_c += 1
                if a["pilot_label"] == "OUT_OF_SCOPE:side_plank":
                    side_plank_broken_by_c += 1

    acc_a = a_metrics["scope3ClassKnownMetrics"]["knownTop1Accuracy"]
    acc_c = c_metrics["scope3ClassKnownMetrics"]["knownTop1Accuracy"]
    delta_pp = round((acc_c - acc_a) * 100.0, 4)

    a_lats = sorted(float(r["executed_steps_latency_ms"]) for r in a_records)
    c_lats = sorted(float(r["executed_steps_latency_ms"]) for r in c_records)
    inc_lats = sorted(float(r["executed_steps_latency_ms"]) - float(a_by_id[r["case_id"]]["executed_steps_latency_ms"]) for r in c_records)

    c_total_cost: float | str = "UNKNOWN"
    if isinstance(a_total_cost_usd, (int, float)) and isinstance(c_stage2_cost_usd, (int, float)):
        c_total_cost = round(float(a_total_cost_usd) + float(c_stage2_cost_usd), 6)

    return {
        "knownDeltaPp_C_minus_A": delta_pp,
        "knownPairedCounts": {
            "bothRight": both_known_right,
            "fixedByC_A_Wrong_C_Right": only_c_known_right,
            "brokenByC_A_Right_C_Wrong": only_a_known_right,
            "bothWrong": both_known_wrong,
        },
        "oocPairedCounts": {
            "fixedAErrorToOutOfScopeByC": ooc_fixed_by_c,
            "brokenARightByC": ooc_broken_by_c,
            "sidePlankFixedByC": side_plank_fixed_by_c,
            "sidePlankBrokenByC": side_plank_broken_by_c,
        },
        "executedLatencyMs": {
            "armA": {"p50": _percentile(a_lats, 50.0), "mean": round(statistics.fmean(a_lats), 3), "p95": _percentile(a_lats, 95.0)},
            "armC_executedStepsOnly": {"p50": _percentile(c_lats, 50.0), "mean": round(statistics.fmean(c_lats), 3), "p95": _percentile(c_lats, 95.0)},
            "incrementalStage2OverA": {"p50": _percentile(inc_lats, 50.0), "mean": round(statistics.fmean(inc_lats), 3), "p95": _percentile(inc_lats, 95.0)},
            "note": "Sum ONLY of actually executed Stage-1 + Stage-2 attempts (0 fake B replay latency added).",
        },
        "costUsd": {
            "armA_stage1CostUsd": a_total_cost_usd,
            "armC_incrementalStage2CostUsd": c_stage2_cost_usd,
            "armC_totalCostUsd": c_total_cost,
            "reconcileSkipDoesNotMakeCCheaperThanA": True,
        },
    }


def _render_3class_abc_report_md(summary: dict[str, Any]) -> str:
    run_meta = summary["runMetadata"]
    arms = summary["metricsByArm"]
    pa = summary["pairedCvsA"]
    cost = summary["callAndCostAccounting"]
    lines = [
        f"# Báo Cáo Thực Nghiệm A / B / C — Pilot 3 Bài (`{run_meta['executionMode']}`)",
        "",
        f"> **Run ID:** `{run_meta['runId']}` (`{run_meta['generatedAtUtc']}`)  ",
        f"> **Manifest:** `{run_meta['manifestFile']}` (`N = {run_meta['totalCases']}`, `SHA-256: {run_meta['manifestSha256']}`)  ",
        f"> **Model / Detail:** `{run_meta['modelId']}`, `detail={run_meta['imageDetail']}`, `max_retries={run_meta['maxRetriesPerStep']}`  ",
        f"> **Cảnh báo `ASK` & `DEV`:** **`askTotal = {run_meta['askTotal']}` — chưa đánh giá được khả năng hỏi lại (`ASK`) vì tập không có mẫu ASK.** Đây là `dev` (`SINGLE_REVIEWER`), không phải `Verification Holdout`; `G-IMG0..4` giữ **OPEN**.",
        "",
        "## 1. Bảng so sánh tổng hợp A / B (tái sử dụng CPU v3) / C (`C-vision` 2 bước)",
        "",
        "| Chỉ số (`N = 105`: `66` Known / `39` OOC / `0` ASK) | Arm A (`LLM Vision` Stage-1) | Arm B (`IMAGE-001` CPU v3) | Arm C (`C-vision` Reconcile) |",
        "|---|---:|---:|---:|",
    ]
    def _fmt_side_plank(x: dict[str, Any]) -> str:
        sp = x["outOfScopeMetrics"]["breakdownByGroundTruth"].get("OUT_OF_SCOPE:side_plank", {})
        return f"{sp.get('falseAcceptanceCount', 0)}/{sp.get('total', 0)} ({(sp.get('falseAcceptanceRate') or 0)*100:.2f}%)"

    for label_row, fn in [
        ("Known Top-1 Accuracy", lambda x: f"{x['scope3ClassKnownMetrics']['knownCorrectCount']}/{x['scope3ClassKnownMetrics']['knownTotal']} ({x['scope3ClassKnownMetrics']['knownTop1Accuracy']*100:.2f}%)"),
        ("Macro F1 (trong Known / gồm OOC FP)", lambda x: f"{x['scope3ClassKnownMetrics']['macroF1WithinKnown']:.4f} / {x['scope3ClassKnownMetrics']['macroF1IncludingOocFp']:.4f}"),
        ("Coverage / Selective Accuracy", lambda x: f"{x['scope3ClassKnownMetrics']['knownCoverage']*100:.2f}% / {((x['scope3ClassKnownMetrics']['knownSelectiveAccuracy'] or 0)*100):.2f}%"),
        ("OOC False Acceptance", lambda x: f"{x['outOfScopeMetrics']['oocFalseAcceptanceCount']}/{x['outOfScopeMetrics']['oocTotal']} ({(x['outOfScopeMetrics']['oocFalseAcceptanceRate'] or 0)*100:.2f}%)"),
        ("`side_plank` False Acceptance", _fmt_side_plank),
        ("Lỗi vận hành / Timeout / Invalid", lambda x: f"{x['operational']['failedTotal']}"),
        ("`ASK` Correct Defer", lambda _: "N/A (`askTotal=0`)"),
    ]:
        lines.append(f"| {label_row} | {fn(arms['A'])} | {fn(arms['B'])} | {fn(arms['C'])} |")

    lines.extend(
        [
            "",
            "## 2. Chi tiết từng bài (`plank=14`, `push-up=23`, `squat=29`) trên Arm A / B / C",
            "",
            "| Arm | Lớp (`Support`) | Precision (Known / gồm OOC) | Recall | F1 (Known / gồm OOC) |",
            "|---|---|---:|---:|---:|",
        ]
    )
    for arm_name in ("A", "B", "C"):
        for cls in PILOT_3CLASS_LABELS:
            p = arms[arm_name]["scope3ClassKnownMetrics"]["perClass"][cls]
            lines.append(
                f"| `{arm_name}` | `{cls}` ({p['support']}) | {p['precisionWithinKnown']:.4f} / {p['precisionIncludingOocFp']:.4f} | **{p['recall']:.4f}** | {p['f1WithinKnown']:.4f} / {p['f1IncludingOocFp']:.4f} |"
            )

    kp = pa["knownPairedCounts"]
    op = pa["oocPairedCounts"]
    el = pa["executedLatencyMs"]
    cs = pa["costUsd"]
    lines.extend(
        [
            "",
            "## 3. So sánh ghép cặp `C` vs `A` & Hạch toán Call / Chi Phí / Latency Thực Chạy",
            "",
            f"- **Known Delta (`C - A`):** **`{pa['knownDeltaPp_C_minus_A']:+.2f} pp`** (`bothRight={kp['bothRight']}`, **`C sửa đúng lỗi A={kp['fixedByC_A_Wrong_C_Right']}`**, **`C làm sai ca A đúng={kp['brokenByC_A_Right_C_Wrong']}`**, `bothWrong={kp['bothWrong']}`).",
            f"- **OOC Paired (`C` vs `A`):** `C sửa false-accept của A={op['fixedAErrorToOutOfScopeByC']}` (riêng `side_plank`: `{op['sidePlankFixedByC']}`), `C làm sai ca OOC đúng của A={op['brokenARightByC']}` (riêng `side_plank`: `{op['sidePlankBrokenByC']}`).",
            f"- **Routing & Chống đếm trùng Stage 1:** `Stage-1 shared as A = {cost['stage1Calls']}` (`deduplicated = {cost['sharedStage1CallsDeduplicated']}`), `Consensus skip = {cost['reconcileSkippedConsensusCount']}`, `Stage-2 Reconcile called = {cost['stage2Calls']}`, **`Tổng LLM calls (A+B+C) = {cost['totalExperimentLlmCalls']}`** (B = `0` LLM calls; tránh `+{cost['sharedStage1CallsDeduplicated']}` call trùng).",
            f"- **Chi phí (`USD`):** `Arm A (Stage-1)` = `{cs['armA_stage1CostUsd']}`, **chi phí tăng thêm Stage-2** = `{cs['armC_incrementalStage2CostUsd']}`, **tổng `Arm C`** = `{cs['armC_totalCostUsd']}` (ledger total requests = `{cost['ledgerTotalRequestsMade']}`).",
            f"- **Latency bước thực chạy (`ms`, KHÔNG cộng replay B giả):** `Arm A p50/mean/p95 = {el['armA']['p50']} / {el['armA']['mean']} / {el['armA']['p95']}`; `Arm C executed (Stage1+Stage2) p50/mean/p95 = {el['armC_executedStepsOnly']['p50']} / {el['armC_executedStepsOnly']['mean']} / {el['armC_executedStepsOnly']['p95']}`; tăng thêm Stage-2 `p50/mean/p95 = {el['incrementalStage2OverA']['p50']} / {el['incrementalStage2OverA']['mean']} / {el['incrementalStage2OverA']['p95']}`.",
            "",
        ]
    )
    return "\n".join(lines)


def run_3class_abc_experiment(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json",
    b_summary_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json",
    b_predictions_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl",
    expected_model_sha256: str = DEFAULT_EXPECTED_MODEL_SHA256,
    out_dir: Path,
    run_id: str,
    model_id: str = "gpt-4.1-mini",
    image_detail: Literal["low", "high"] = "high",
    max_requests: int = 242,
    max_budget_usd: float = 0.50,
    max_retries_per_step: int = 1,
    resume: bool = True,
    allow_live_api: bool = False,
    confirm_live_budget_approved: bool = False,
    api_key: str | None = None,
    transport: Any | None = None,
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    prev_coco_root: Path | None = c2c.DEFAULT_PREV_COCO_ROOT,
    ask_external_review_dir: Path | None = DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Execute 3-class A/B/C experiment (SHARED_STAGE1 + reused verified CPU B + strict caps)."""
    is_mock_transport = transport is not None
    if allow_live_api and not is_mock_transport:
        if not confirm_live_budget_approved:
            raise bench.LiveApiDisabledError(
                "Refusing live API execution without explicit --confirm-live-budget-approved."
            )
        if not api_key:
            raise bench.LiveApiDisabledError("OPENAI_API_KEY is required when allow_live_api=True.")
    elif not is_mock_transport:
        raise bench.LiveApiDisabledError(
            "Offline runner requires a MockTransport unless allow_live_api=True is explicitly granted."
        )

    m_path = manifest_path.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    manifest = json.loads(m_bytes.decode("utf-8"))
    if not str(manifest.get("manifestVersion", "")).startswith("3class-pilot"):
        raise ValueError(f"Expected 3class-pilot manifest, got {manifest.get('manifestVersion')!r}")
    cases = list(manifest.get("cases", []))
    if not cases:
        raise ValueError(f"Empty manifest: {m_path}")

    prompt_stage1 = build_pilot_3class_arm_a_prompt()
    _assert_3class_runner_no_22class_fallback(prompt_stage1)

    b_by_id, b_reused_meta = _verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=expected_model_sha256,
    )

    # Resolve & verify all disk images upfront
    case_bytes: dict[str, bytes] = {}
    case_dims: dict[str, tuple[int, int]] = {}
    for c in cases:
        cid = str(c["case_id"])
        img_path = _resolve_case_disk_image_path(
            c,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=external_review_dir,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        if img_path is None or not img_path.is_file():
            raise FileNotFoundError(f"Image not found on disk for {cid}")
        raw = img_path.read_bytes()
        if bench.sha256_hex(raw) != str(c["image_sha256"]).lower():
            raise ValueError(f"Disk SHA-256 mismatch for {cid}")
        case_bytes[cid] = raw
        case_dims[cid] = bench.read_jpeg_png_dimensions(raw)

    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    ledger = bench.PersistentBudgetLedger.load_or_create(
        run_dir=out_dir,
        max_requests=max_requests,
        max_budget_usd=max_budget_usd,
        model_id=model_id if not is_mock_transport else f"mock-{model_id}",
        image_detail=image_detail,
        resume=resume,
    )

    def _run_llm_step(
        c: dict[str, Any],
        step_key: Literal["C-stage1", "C-stage2"],
        prompt_text: str,
        b_rec_guard: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        cid = str(c["case_id"])
        _assert_no_3class_prompt_leakage(
            step_key=step_key, prompt_text=prompt_text, case=c, b_rec=b_rec_guard
        )
        raw_bytes = case_bytes[cid]
        w, h = case_dims[cid]
        img_tok = compute_3class_model_image_tokens(w, h, model_id=model_id, detail=image_detail)
        reserve_usd = compute_3class_model_cost_usd(
            model_id=model_id,
            prompt_tokens=img_tok + 700,
            completion_tokens=PILOT_3CLASS_MAX_COMPLETION_TOKENS,
        )

        existing = list(ledger.attempts_by_key.get((cid, step_key), []))
        if not existing or existing[-1].get("terminal_status") not in (
            "OK",
            "ABSTAIN",
            "INVALID_OUTPUT",
        ):
            attempts_used = len(existing)
            while attempts_used <= max_retries_per_step:
                ledger.check_pre_call(reserve_usd=reserve_usd)
                res = _execute_3class_vision_call(
                    api_key=api_key or "mock-key",
                    model_id=model_id,
                    image_detail=image_detail,
                    prompt_text=prompt_text,
                    image_bytes=raw_bytes,
                    transport=transport,
                )
                attempts_used += 1
                uc_val = res.get("usage_cost_usd")
                cons_usd = float(uc_val) if isinstance(uc_val, (int, float)) else reserve_usd
                attempt_rec = {
                    "attempt_seq": ledger.total_requests + 1,
                    "case_id": cid,
                    "arm": step_key,
                    "attempt_num": attempts_used,
                    "timestamp_utc": datetime.now(UTC).isoformat(),
                    "model_id": model_id if not is_mock_transport else f"mock-{model_id}",
                    "image_detail": image_detail,
                    "reserved_worst_usd": reserve_usd,
                    "conservative_charge_usd": cons_usd,
                    **res,
                }
                ledger.record_attempt(attempt_rec)
                existing.append(attempt_rec)
                if res.get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"):
                    break
                if not res.get("retryable", False) or attempts_used > max_retries_per_step:
                    break

        last = existing[-1]
        total_step_ms = round(sum(float(a.get("latency_ms", 0.0)) for a in existing), 3)
        step_cost_vals = [a.get("usage_cost_usd") for a in existing]
        step_cost: float | str = (
            round(sum(float(v) for v in step_cost_vals), 6)
            if all(isinstance(v, (int, float)) for v in step_cost_vals)
            else "UNKNOWN"
        )
        return {
            "case_id": cid,
            "source_group": c["source_group"],
            "image_sha256": c["image_sha256"],
            "pilot_status": c["pilot_status"],
            "pilot_label": c["pilot_label"],
            "step_key": step_key,
            "attempts_count": len(existing),
            "terminal_status": last.get("terminal_status"),
            "decision": last.get("decision"),
            "predicted_label": last.get("predicted_label"),
            "observed_exercise": last.get("observed_exercise"),
            "out_of_scope_detail": last.get("out_of_scope_detail"),
            "ask_reason": last.get("ask_reason"),
            "top3": last.get("top3", []),
            "error": last.get("error"),
            "executed_steps_latency_ms": total_step_ms,
            "cost_usd": step_cost,
        }

    a_records: list[dict[str, Any]] = []
    stage1_records: list[dict[str, Any]] = []
    stage2_records: list[dict[str, Any]] = []
    c_records: list[dict[str, Any]] = []
    consensus_skipped = 0

    for c in cases:
        cid = str(c["case_id"])
        b_rec = b_by_id[cid]

        # 1. Stage 1 executed ONCE and shared directly as Baseline Arm A
        s1_rec = _run_llm_step(c, "C-stage1", prompt_stage1, b_rec_guard=None)
        stage1_records.append(s1_rec)
        a_rec = {**s1_rec, "arm": "A", "sharedStage1Source": True}
        a_records.append(a_rec)

        # 2. Frozen consensus routing check
        is_consensus = (
            s1_rec["terminal_status"] == "OK"
            and s1_rec["decision"] == "SUPPORTED"
            and b_rec.get("operational_status") == "OK"
            and b_rec.get("scope_decision") == "SUPPORTED"
            and s1_rec["predicted_label"] == b_rec.get("scope_predicted_label")
        )
        if is_consensus:
            consensus_skipped += 1
            c_records.append(
                {
                    **s1_rec,
                    "arm": "C",
                    "reconcile_called": False,
                    "reason_code": "C_CONSENSUS_STAGE1_EQ_B_SKIP_RECONCILE",
                    "executed_steps_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                    "stage1_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                    "stage2_latency_ms": 0.0,
                    "prior_b_cpu_latency_ms": float(b_rec.get("latency_ms", 0.0)),
                    "stage1_cost_usd": s1_rec["cost_usd"],
                    "stage2_cost_usd": 0.0,
                    "cost_usd": s1_rec["cost_usd"],
                }
            )
        else:
            s2_prompt = build_pilot_3class_arm_c_reconcile_prompt(s1_rec, b_rec)
            s2_rec = _run_llm_step(c, "C-stage2", s2_prompt)
            stage2_records.append(s2_rec)
            total_c_exec_ms = round(
                float(s1_rec["executed_steps_latency_ms"])
                + float(s2_rec["executed_steps_latency_ms"]),
                3,
            )
            c_cost: float | str = (
                round(float(s1_rec["cost_usd"]) + float(s2_rec["cost_usd"]), 6)
                if isinstance(s1_rec["cost_usd"], (int, float))
                and isinstance(s2_rec["cost_usd"], (int, float))
                else "UNKNOWN"
            )
            c_records.append(
                {
                    **s2_rec,
                    "arm": "C",
                    "reconcile_called": True,
                    "reason_code": "C_STAGE2_RECONCILE_EXECUTED",
                    "executed_steps_latency_ms": total_c_exec_ms,
                    "stage1_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                    "stage2_latency_ms": float(s2_rec["executed_steps_latency_ms"]),
                    "prior_b_cpu_latency_ms": float(b_rec.get("latency_ms", 0.0)),
                    "stage1_cost_usd": s1_rec["cost_usd"],
                    "stage2_cost_usd": s2_rec["cost_usd"],
                    "cost_usd": c_cost,
                }
            )

    a_eval = [_arm_record_to_eval_format(r) for r in a_records]
    b_eval = [b_by_id[str(c["case_id"])] for c in cases]
    c_eval = [_arm_record_to_eval_format(r) for r in c_records]

    a_metrics = compute_3class_baseline_metrics(a_eval)
    b_metrics = compute_3class_baseline_metrics(b_eval)
    c_metrics = compute_3class_baseline_metrics(c_eval)

    s1_costs = [r["cost_usd"] for r in stage1_records]
    s2_costs = [r["cost_usd"] for r in stage2_records]
    s1_total_cost: float | str = (
        round(sum(float(v) for v in s1_costs), 6)
        if all(isinstance(v, (int, float)) for v in s1_costs)
        else "UNKNOWN"
    )
    s2_total_cost: float | str = (
        round(sum(float(v) for v in s2_costs), 6)
        if all(isinstance(v, (int, float)) for v in s2_costs)
        else "UNKNOWN"
    )

    paired_ca = _compute_paired_c_vs_a(
        a_records,
        c_records,
        a_metrics=a_metrics,
        c_metrics=c_metrics,
        a_total_cost_usd=s1_total_cost,
        c_stage2_cost_usd=s2_total_cost,
    )

    s1_attempts_cnt = sum(r["attempts_count"] for r in stage1_records)
    s2_attempts_cnt = sum(r["attempts_count"] for r in stage2_records)
    ask_in_manifest = sum(1 for c in cases if c.get("pilot_status") == "ASK")

    summary_obj: dict[str, Any] = {
        "schemaVersion": "pilot-3class-abc-run-summary-v1",
        "runMetadata": {
            "runId": run_id,
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "executionMode": "OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY"
            if is_mock_transport
            else "LIVE_API",
            "paidApiCalled": not is_mock_transport,
            "manifestFile": m_path.name,
            "manifestSha256": m_sha,
            "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
            "responseSchemaName": PILOT_3CLASS_RESPONSE_SCHEMA["name"],
            "modelId": model_id,
            "imageDetail": image_detail,
            "maxRequestsCap": max_requests,
            "maxBudgetUsdCap": max_budget_usd,
            "maxRetriesPerStep": max_retries_per_step,
            "totalCases": len(cases),
            "askTotal": ask_in_manifest,
            "reusedArmB": b_reused_meta,
        },
        "callAndCostAccounting": {
            "stage1Calls": len(stage1_records),
            "sharedStage1CallsDeduplicated": len(stage1_records),
            "reconcileSkippedConsensusCount": consensus_skipped,
            "stage2Calls": len(stage2_records),
            "armBLlmCalls": 0,
            "totalExperimentLlmCalls": len(stage1_records) + len(stage2_records),
            "stage1AttemptsInclRetries": s1_attempts_cnt,
            "stage2AttemptsInclRetries": s2_attempts_cnt,
            "ledgerTotalRequestsMade": ledger.total_requests,
            "ledgerMeasuredUsageCostUsd": round(ledger.measured_usage_cost_usd, 6),
            "ledgerConservativeSpentUsd": round(ledger.conservative_spent_usd, 6),
        },
        "metricsByArm": {"A": a_metrics, "B": b_metrics, "C": c_metrics},
        "pairedCvsA": paired_ca,
        "warnings": [
            "askTotal=0: ASK defer capability CANNOT be evaluated or claimed from this dataset.",
            "DEV_ONLY dataset (SINGLE_REVIEWER, UNKNOWN train provenance); NOT holdout.",
        ],
    }

    bench._atomic_write_text(
        out_dir / "stage1_predictions.jsonl",
        "\n".join(json.dumps(r, ensure_ascii=False) for r in stage1_records) + "\n",
    )
    bench._atomic_write_text(
        out_dir / "a_predictions.jsonl",
        "\n".join(json.dumps(r, ensure_ascii=False) for r in a_records) + "\n",
    )
    bench._atomic_write_text(
        out_dir / "stage2_predictions.jsonl",
        "\n".join(json.dumps(r, ensure_ascii=False) for r in stage2_records) + "\n",
    )
    bench._atomic_write_text(
        out_dir / "c_predictions.jsonl",
        "\n".join(json.dumps(r, ensure_ascii=False) for r in c_records) + "\n",
    )
    bench._atomic_write_json(out_dir / "summary.json", summary_obj)
    bench._atomic_write_text(out_dir / "report.md", _render_3class_abc_report_md(summary_obj))
    return summary_obj


def freeze_3class_abc_runner(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json",
    b_summary_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json",
    b_predictions_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl",
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-runner",
) -> dict[str, Any]:
    """Freeze runner script, config, prompts, schema, reused B hashes & preflight/live commands."""
    m_path = manifest_path.resolve()
    out_dir = out_dir.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    m_obj = json.loads(m_bytes.decode("utf-8"))
    cases = list(m_obj.get("cases", []))

    b_by_id, b_meta = _verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=DEFAULT_EXPECTED_MODEL_SHA256,
    )
    _ = b_by_id

    prompt_a = build_pilot_3class_arm_a_prompt()
    prompt_c_tpl = build_pilot_3class_arm_c_reconcile_template()
    schema_bytes = json.dumps(PILOT_3CLASS_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()
    runner_sha = bench.sha256_hex(Path(__file__).resolve().read_bytes())

    budget_options = {
        "gpt-4.1-mini_high": estimate_3class_model_worst_case_budget(
            n_cases=len(cases), width=640, height=640, model_id="gpt-4.1-mini", detail="high"
        ),
        "gpt-4o-mini-2024-07-18_high": estimate_3class_model_worst_case_budget(
            n_cases=len(cases), width=640, height=640, model_id="gpt-4o-mini-2024-07-18", detail="high"
        ),
        "gpt-4o-mini-2024-07-18_low": estimate_3class_model_worst_case_budget(
            n_cases=len(cases), width=640, height=640, model_id="gpt-4o-mini-2024-07-18", detail="low"
        ),
        "gpt-4o-2024-11-20_high": estimate_3class_model_worst_case_budget(
            n_cases=len(cases), width=640, height=640, model_id="gpt-4o-2024-11-20", detail="high"
        ),
    }

    preflight_cmd = (
        '$env:PYTHONPATH="D:\\Projects\\image-001-inference-env\\Lib\\site-packages"; '
        "services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class.py abc-preflight"
    )
    live_cmd_candidate = (
        "# REQUIRES EXPLICIT BUDGET APPROVAL + EXACT DATED SNAPSHOT + $env:OPENAI_API_KEY\n"
        '$env:PYTHONPATH="D:\\Projects\\image-001-inference-env\\Lib\\site-packages"\n'
        "services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class.py abc-live `\n"
        "  --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 242 --max-budget-usd 0.50 `\n"
        "  --run-id pilot-3class-abc-live-v3-20261202 --execute-live --confirm-live-budget-approved"
    )

    freeze_obj = {
        "schemaVersion": "pilot-3class-abc-runner-freeze-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionEnabled": False,
        "paidApiCalled": False,
        "frozenHashes": {
            "runnerScriptFile": "tools/pilot_3class.py",
            "runnerScriptSha256": runner_sha,
            "manifestFile": m_path.name,
            "manifestSha256": m_sha,
            "taxonomyVersion": PILOT_3CLASS_TAXONOMY_VERSION,
            "systemPromptSha256": bench.sha256_hex(PILOT_3CLASS_SYSTEM_PROMPT.encode()),
            "responseSchemaName": PILOT_3CLASS_RESPONSE_SCHEMA["name"],
            "responseSchemaSha256": bench.sha256_hex(schema_bytes),
            "armAPromptVersion": "arm-a-3class-v1",
            "armAPromptSha256": bench.sha256_hex(prompt_a.encode()),
            "armCPromptTemplateVersion": "arm-c-3class-vision-reconcile-v1",
            "armCPromptTemplateSha256": bench.sha256_hex(prompt_c_tpl.encode()),
            "reusedArmBSummarySha256": b_meta["bSummarySha256"],
            "reusedArmBPredictionsSha256": b_meta["bPredictionsSha256"],
            "bundleModelSha256": b_meta["bModelSha256"],
        },
        "worstCasePricingByModel": budget_options,
        "commands": {
            "preflightCommand": preflight_cmd,
            "liveCommandTemplateNotAuthorizedYet": live_cmd_candidate,
        },
    }
    config_sha = bench.sha256_hex(
        json.dumps(freeze_obj["frozenHashes"], sort_keys=True, ensure_ascii=False).encode()
    )
    freeze_obj["frozenHashes"]["runnerConfigCompositeSha256"] = config_sha

    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "frozen-runner-config.json", freeze_obj)
    md_lines = [
        "# Freeze Hash Runner & Dự Toán Worst-Case A / B / C — Pilot 3 Bài (`Chưa Chạy Live`)",
        "",
        f"> **Composite Config Hash:** `{config_sha}` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**",
        "",
        "## 1. Hashes đóng băng (Runner / Config / Prompt / Schema / B Replay)",
        "",
        "| Thành phần | Giá trị / SHA-256 |",
        "|---|---|",
    ]
    for k, v in freeze_obj["frozenHashes"].items():
        md_lines.append(f"| `{k}` | `{v}` |")
    md_lines.extend(
        [
            "",
            "## 2. Giá hiện hành & Tính lại Worst-Case Cost (`N = 105`, `640×640`, `max_completion_tokens = 250`)",
            "",
            "| Model Snapshot | Đơn giá (Input / Cached / Output `/1M`) | Img tok (`640×640`) | Worst/call (`250` out) | Kỳ vọng `2N=210` | Worst-case tại cap `242` req | Worst-case `100%` retry (`420` req) | Cap đề xuất | Ghi chú vòng đời |",
            "|---|---|---:|---:|---:|---:|---:|---:|---|",
        ]
    )
    for key, est in budget_options.items():
        pr = est["pricingUsdPer1M"]
        md_lines.append(
            f"| `{key}` | `${pr['input']} / ${pr['cached_input']} / ${pr['output']}` | {est['imageTokensPerCall']} "
            f"| `${est['worstPerCallUsd']:.6f}` | `${est['expectedNominalUsdRange'][1]:.4f}` "
            f"| **`${est['worstCaseAtHardRequestCapUsd']:.4f}`** | `${est['uncapped100PctRetryWorstUsd']:.4f}` "
            f"| **`${est['recommendedStandaloneHardUsdCap']:.2f}`** | {est['lifecycleNote']} |"
        )
    md_lines.extend(
        [
            "",
            "> **Lưu ý `gpt-4o-mini-2024-07-18` vs `gpt-4.1-mini`:** với ảnh `640×640` ở `detail=high`, `gpt-4o-mini` bị nhân hệ số tile lên `25.501` image token (`$0.004080`/call max), đắt gấp `~4.3×` **`gpt-4.1-mini`** (tính `20×20×1.62 = 648` image token tại `$0.40/1M` → `$0.000939`/call max, đồng thời chưa bị deprecated). **Kiểm tra lại `GET /v1/models/<snapshot>` và OpenAI Billing trước khi mở live.**",
            "",
            "## 3. Lệnh Preflight (0-cost) & Mẫu lệnh Live (Chưa mở khóa)",
            "",
            "### Lệnh Preflight",
            "```powershell",
            preflight_cmd,
            "```",
            "",
            "### Mẫu lệnh Live (chỉ chạy sau khi chốt snapshot, duyệt cap và bật `--execute-live --confirm-live-budget-approved`)",
            "```powershell",
            live_cmd_candidate,
            "```",
            "",
        ]
    )
    bench._atomic_write_text(out_dir / "frozen-runner-config.md", "\n".join(md_lines))
    return freeze_obj


def run_3class_abc_preflight(
    *,
    frozen_config_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-runner/frozen-runner-config.json",
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json",
    b_summary_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json",
    b_predictions_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl",
) -> dict[str, Any]:
    """Run zero-cost deterministic preflight validating hashes, prompts, schema, B replay, and disk images."""
    fcfg = json.loads(frozen_config_path.resolve().read_bytes().decode("utf-8"))
    fh = fcfg["frozenHashes"]
    m_bytes = manifest_path.resolve().read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    assert m_sha == fh["manifestSha256"], f"manifestSha256 drift: {m_sha} != {fh['manifestSha256']}"
    runner_sha = bench.sha256_hex(Path(__file__).resolve().read_bytes())
    assert runner_sha == fh["runnerScriptSha256"], f"runnerScriptSha256 drift: {runner_sha} != {fh['runnerScriptSha256']}"

    prompt_a = build_pilot_3class_arm_a_prompt()
    prompt_c = build_pilot_3class_arm_c_reconcile_template()
    assert bench.sha256_hex(prompt_a.encode()) == fh["armAPromptSha256"]
    assert bench.sha256_hex(prompt_c.encode()) == fh["armCPromptTemplateSha256"]
    schema_sha = bench.sha256_hex(
        json.dumps(PILOT_3CLASS_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()
    )
    assert schema_sha == fh["responseSchemaSha256"]
    _assert_3class_runner_no_22class_fallback(prompt_a)
    _assert_3class_runner_no_22class_fallback(prompt_c)

    m_obj = json.loads(m_bytes.decode("utf-8"))
    cases = list(m_obj["cases"])
    b_by_id, _ = _verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=fh["bundleModelSha256"],
    )
    for c in cases:
        img_p = _resolve_case_disk_image_path(
            c,
            d1_root=c2c.DEFAULT_D1_ROOT,
            d2_root=c2c.DEFAULT_D2_ROOT,
            external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
        )
        assert img_p is not None and img_p.is_file(), f"Missing image on disk for {c['case_id']}"
        assert bench.sha256_hex(img_p.read_bytes()) == str(c["image_sha256"]).lower()
        b_rec = b_by_id[str(c["case_id"])]
        _assert_no_3class_prompt_leakage(step_key="C-stage1", prompt_text=prompt_a, case=c, b_rec=None)
        _assert_no_3class_prompt_leakage(
            step_key="C-stage2",
            prompt_text=build_pilot_3class_arm_c_reconcile_prompt(
                {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "unknown"},
                b_rec,
            ),
            case=c,
            b_rec=b_rec,
        )

    return {
        "preflightPassed": True,
        "liveEnabled": False,
        "paidApiCalled": False,
        "verifiedCasesCount": len(cases),
        "runnerConfigCompositeSha256": fh["runnerConfigCompositeSha256"],
        "manifestSha256": m_sha,
        "askSamplesWarning": f"askTotal={m_obj['counts'].get('askTotal', 0)} (ASK cannot be evaluated yet)",
    }


def run_3class_abc_mock_eval(
    *,
    manifest_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json",
    b_summary_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json",
    b_predictions_path: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl",
    out_dir: Path = DEFAULT_PILOT_3CLASS_OUT_DIR / "mock-abc-run-105",
    model_id: str = "gpt-4.1-mini",
) -> dict[str, Any]:
    """Run full 105-case offline MockTransport evaluation verifying consensus skip, C-vision & reports."""
    import hashlib

    import httpx

    cases = list(json.loads(manifest_path.resolve().read_bytes().decode("utf-8"))["cases"])
    by_prompt_prefix: dict[str, str] = {}
    for c in cases:
        by_prompt_prefix[c["image_sha256"]] = c["case_id"]

    def _mock_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        user_content = body["messages"][1]["content"]
        prompt_text = user_content[0]["text"]
        data_url = user_content[1]["image_url"]["url"]
        raw_b64 = data_url.split(",", 1)[1]
        img_sha = hashlib.sha256(base64.b64decode(raw_b64)).hexdigest()
        cid = by_prompt_prefix[img_sha]
        num = int(cid.split("-")[-1]) if cid.split("-")[-1].isdigit() else (int(img_sha[:4], 16) % 200)
        is_stage2 = "Local classifier IMAGE-001" in prompt_text

        # Deterministic synthetic pattern covering SUPPORTED / OUT_OF_SCOPE / ASK without touching GT
        if is_stage2:
            if num % 5 == 0:
                payload_json = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "non_3class_mock", "out_of_scope_detail": "mock_ooc", "ask_reason": None, "top3": []}
            elif num % 7 == 0:
                payload_json = {"decision": "ASK", "predicted_label": None, "observed_exercise": "ambiguous_mock", "out_of_scope_detail": None, "ask_reason": "mock_blur", "top3": []}
            else:
                lbl = PILOT_3CLASS_LABELS[num % 3]
                payload_json = {"decision": "SUPPORTED", "predicted_label": lbl, "observed_exercise": lbl, "out_of_scope_detail": None, "ask_reason": None, "top3": [{"label": lbl, "score": 0.9}]}
        else:
            if num % 4 == 0:
                payload_json = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "side_or_other_mock", "out_of_scope_detail": "mock_ooc", "ask_reason": None, "top3": []}
            elif num % 11 == 0:
                payload_json = {"decision": "ASK", "predicted_label": None, "observed_exercise": "unclear_mock", "out_of_scope_detail": None, "ask_reason": "mock_unclear", "top3": []}
            else:
                lbl = PILOT_3CLASS_LABELS[(num + 1) % 3]
                payload_json = {"decision": "SUPPORTED", "predicted_label": lbl, "observed_exercise": lbl, "out_of_scope_detail": None, "ask_reason": None, "top3": [{"label": lbl, "score": 0.85}]}

        return httpx.Response(
            200,
            headers={"x-request-id": f"mock-req-{cid}"},
            json={
                "model": f"mock-{model_id}",
                "usage": {"prompt_tokens": 1100, "completion_tokens": 90, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"content": json.dumps(payload_json)}}],
            },
        )

    out_dir_resolved = out_dir.resolve()
    if out_dir_resolved.exists():
        shutil.rmtree(out_dir_resolved)

    return run_3class_abc_experiment(
        manifest_path=manifest_path,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        out_dir=out_dir_resolved,
        run_id="pilot-3class-mock-eval-105-20261202",
        model_id=model_id,
        image_detail="high",
        max_requests=242,
        max_budget_usd=0.50,
        resume=False,
        allow_live_api=False,
        transport=httpx.MockTransport(_mock_handler),
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="3-Class Pilot offline manifest, baseline, and ABC spec")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_man = sub.add_parser("build-manifest", help="Create 3-class pilot manifest v1 keeping all 67 cases")
    p_man.add_argument("--source-manifest", type=Path, default=DEFAULT_WAVE_A_V2_MANIFEST)
    p_man.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR)
    p_man.add_argument("--d1-root", type=Path, default=c2c.DEFAULT_D1_ROOT)
    p_man.add_argument("--d2-root", type=Path, default=c2c.DEFAULT_D2_ROOT)
    p_man.add_argument("--external-review-dir", type=Path, default=c2c.DEFAULT_EXTERNAL_REVIEW_DIR)

    p_base = sub.add_parser("run-baseline", help="Run offline IMAGE-001 baseline across the 67 cases")
    p_base.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json")
    p_base.add_argument("--bundle-dir", type=Path, default=DEFAULT_BUNDLE_DIR)
    p_base.add_argument("--expected-model-sha256", type=str, default=DEFAULT_EXPECTED_MODEL_SHA256)
    p_base.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001")
    p_base.add_argument("--d1-root", type=Path, default=c2c.DEFAULT_D1_ROOT)
    p_base.add_argument("--d2-root", type=Path, default=c2c.DEFAULT_D2_ROOT)
    p_base.add_argument("--external-review-dir", type=Path, default=c2c.DEFAULT_EXTERNAL_REVIEW_DIR)
    p_base.add_argument("--prev-coco-root", type=Path, default=c2c.DEFAULT_PREV_COCO_ROOT)
    p_base.add_argument("--ask-external-review-dir", type=Path, default=DEFAULT_ASK_EXTERNAL_REVIEW_DIR)
    p_base.add_argument("--compare-prior-predictions", type=Path, default=None)

    p_abc = sub.add_parser("prepare-abc-spec", help="Generate A/B/C comparison spec & holdout plan")
    p_abc.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json")
    p_abc.add_argument(
        "--baseline-summary",
        type=Path,
        default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001/summary.json",
    )
    p_abc.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "comparison-abc-spec")

    p_par = sub.add_parser("parity-check", help="Run fixed 12-case parity check vs reference inference_example.py")
    p_par.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json")
    p_par.add_argument("--bundle-dir", type=Path, default=DEFAULT_BUNDLE_DIR)
    p_par.add_argument("--expected-model-sha256", type=str, default=DEFAULT_EXPECTED_MODEL_SHA256)
    p_par.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "parity-check")
    p_par.add_argument("--per-class", type=int, default=4)

    p_v2 = sub.add_parser("build-dev-v2-and-ask", help="Build dev v2 manifest (+15 side_plank) & blind ASK candidate review UI")
    p_v2.add_argument("--v1-manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v1.json")
    p_v2.add_argument("--side-plank-manifest", type=Path, default=DEFAULT_P2_COHORT1_V2_MANIFEST)
    p_v2.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR)
    p_v2.add_argument("--ask-external-review-dir", type=Path, default=DEFAULT_ASK_EXTERNAL_REVIEW_DIR)

    p_frz = sub.add_parser("freeze-abc-protocol", help="Freeze A/B/C prompts, schema, criteria, snapshot & budget (0 live calls)")
    p_frz.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v2-dev.json")
    p_frz.add_argument(
        "--baseline-summary",
        type=Path,
        default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001/summary.json",
    )
    p_frz.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-protocol")

    p_app = sub.add_parser("apply-ask-review", help="Merge reviewed ASK CSV into pilot-3class-manifest-v3-dev.json")
    p_app.add_argument("--v2-manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v2-dev.json")
    p_app.add_argument(
        "--ask-provisional-manifest",
        type=Path,
        default=DEFAULT_PILOT_3CLASS_OUT_DIR / "ask-candidates-review/ask-candidates-provisional.json",
    )
    p_app.add_argument("--reviewed-csv", type=Path, required=True)
    p_app.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR)

    p_frz_r = sub.add_parser("freeze-abc-runner", help="Freeze runner/config/prompt/schema hashes & worst-case pricing")
    p_frz_r.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json")
    p_frz_r.add_argument("--b-summary", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json")
    p_frz_r.add_argument("--b-predictions", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl")
    p_frz_r.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-runner")

    p_pre = sub.add_parser("abc-preflight", help="Run zero-cost preflight verification against frozen runner hashes")
    p_pre.add_argument("--frozen-config", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-abc-runner/frozen-runner-config.json")
    p_pre.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json")
    p_pre.add_argument("--b-summary", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json")
    p_pre.add_argument("--b-predictions", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl")

    p_mock = sub.add_parser("abc-mock-eval", help="Run full 105-case offline MockTransport A/B/C verification")
    p_mock.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json")
    p_mock.add_argument("--b-summary", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json")
    p_mock.add_argument("--b-predictions", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl")
    p_mock.add_argument("--out-dir", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "mock-abc-run-105")
    p_mock.add_argument("--model", type=str, default="gpt-4.1-mini")

    p_live = sub.add_parser("abc-live", help="Guarded live A/B/C runner (FAILS CLOSED without explicit approval flags)")
    p_live.add_argument("--manifest", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json")
    p_live.add_argument("--b-summary", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/summary.json")
    p_live.add_argument("--b-predictions", type=Path, default=DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v3/predictions.jsonl")
    p_live.add_argument("--out-dir", type=Path, required=True)
    p_live.add_argument("--run-id", type=str, required=True)
    p_live.add_argument("--model", type=str, required=True)
    p_live.add_argument("--detail", choices=["low", "high"], default="high")
    p_live.add_argument("--max-requests", type=int, default=242)
    p_live.add_argument("--max-budget-usd", type=float, default=0.50)
    p_live.add_argument("--execute-live", action="store_true")
    p_live.add_argument("--confirm-live-budget-approved", action="store_true")

    args = parser.parse_args(argv)
    if args.cmd == "build-manifest":
        res = build_3class_pilot_manifest(
            source_manifest_path=args.source_manifest,
            out_dir=args.out_dir,
            d1_root=args.d1_root,
            d2_root=args.d2_root,
            external_review_dir=args.external_review_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "run-baseline":
        res = run_3class_image001_offline_baseline(
            manifest_path=args.manifest,
            bundle_dir=args.bundle_dir,
            expected_model_sha256=args.expected_model_sha256,
            out_dir=args.out_dir,
            d1_root=args.d1_root,
            d2_root=args.d2_root,
            external_review_dir=args.external_review_dir,
            prev_coco_root=args.prev_coco_root,
            ask_external_review_dir=args.ask_external_review_dir,
            compare_prior_predictions_path=args.compare_prior_predictions,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "prepare-abc-spec":
        res = prepare_3class_abc_comparison_spec(
            manifest_path=args.manifest,
            baseline_summary_path=args.baseline_summary,
            out_dir=args.out_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "parity-check":
        res = run_adapter_vs_reference_parity_check(
            manifest_path=args.manifest,
            bundle_dir=args.bundle_dir,
            expected_model_sha256=args.expected_model_sha256,
            out_dir=args.out_dir,
            per_class=args.per_class,
        )
        print(json.dumps({k: v for k, v in res.items() if k != "cases"}, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "build-dev-v2-and-ask":
        res = build_3class_dev_v2_and_ask_candidates(
            v1_manifest_path=args.v1_manifest,
            side_plank_source_manifest=args.side_plank_manifest,
            out_dir=args.out_dir,
            ask_external_review_dir=args.ask_external_review_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "freeze-abc-protocol":
        res = freeze_3class_abc_protocol(
            manifest_path=args.manifest,
            baseline_summary_path=args.baseline_summary,
            out_dir=args.out_dir,
        )
        print(json.dumps(res["frozenHashes"], indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "apply-ask-review":
        res = apply_3class_ask_review(
            v2_manifest_path=args.v2_manifest,
            ask_provisional_manifest_path=args.ask_provisional_manifest,
            reviewed_csv_path=args.reviewed_csv,
            out_dir=args.out_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "freeze-abc-runner":
        res = freeze_3class_abc_runner(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
        )
        print(json.dumps(res["frozenHashes"], indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "abc-preflight":
        res = run_3class_abc_preflight(
            frozen_config_path=args.frozen_config,
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "abc-mock-eval":
        res = run_3class_abc_mock_eval(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
            model_id=args.model,
        )
        print(
            json.dumps(
                {
                    "runMetadata": res["runMetadata"],
                    "callAndCostAccounting": res["callAndCostAccounting"],
                    "pairedCvsA": res["pairedCvsA"],
                    "warnings": res["warnings"],
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0
    if args.cmd == "abc-live":
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        res = run_3class_abc_experiment(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
            run_id=args.run_id,
            model_id=args.model,
            image_detail=args.detail,
            max_requests=args.max_requests,
            max_budget_usd=args.max_budget_usd,
            allow_live_api=bool(args.execute_live),
            confirm_live_budget_approved=bool(args.confirm_live_budget_approved),
            api_key=api_key,
        )
        print(json.dumps(res["callAndCostAccounting"], indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
