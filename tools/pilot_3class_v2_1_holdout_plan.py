#!/usr/bin/env python3
"""Lock A2/C v2.1 verification candidates, normalize v2.1 cost report, and prepare blind holdout plan.

Hard boundaries:
- Zero paid API calls, zero modifications to frozen v2.1 / exec-v2 / v5 configs or live ledgers.
- Zero access to valid/ or test/ directories (fails closed via _assert_no_valid_test_path).
- Zero product/API/Mobile changes; zero model/LLM predictions allowed in holdout review templates or UI.
"""

from __future__ import annotations

import argparse
import csv
import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_TOOLS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _TOOLS_DIR.parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

_VISION_SITE_PACKAGES = Path(r"D:\Projects\image-001-inference-env\Lib\site-packages")


def _ensure_pil_available() -> None:
    """Ensure Pillow is importable even when invoked directly from services/ai-service/.venv."""
    try:
        import PIL
        _ = PIL
    except ModuleNotFoundError:
        if _VISION_SITE_PACKAGES.is_dir() and str(_VISION_SITE_PACKAGES) not in sys.path:
            sys.path.insert(0, str(_VISION_SITE_PACKAGES))
        import PIL
        _ = PIL


import cohort2_candidates as c2c
import exercise_image_benchmark as bench
import pilot_3class as p3
import pilot_3class_aba2c_v5 as v5
import pilot_3class_v2_1_exp as v21

DEFAULT_HOLDOUT_PLAN_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "holdout-plan-20261202"
DEFAULT_EXEC_V2_FROZEN_JSON = v21.DEFAULT_V2_1_EXEC_V2_FROZEN_DIR / "frozen-runner-config.json"
DEFAULT_EXTERNAL_DEV_REVIEW_DIR = Path(r"D:\Projects\external-dev-label-review-20261202")
DEFAULT_V4_REVIEW_DIR = Path(r"D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-review")
DEFAULT_V4_SUPP_REVIEW_DIR = Path(r"D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-supplement-review")
DEFAULT_IMAGE001_TEST_SET_DIR = Path(r"C:\Users\Admin\Downloads\IMAGE-001_test_set")

FORBIDDEN_PATH_TOKENS: frozenset[str] = frozenset({"valid", "val", "test", "valid_split", "test_split"})
FORBIDDEN_BLIND_KEYS: tuple[str, ...] = (
    "predicted_label",
    "b_top1",
    "b_top3",
    "a_decision",
    "a2_decision",
    "c_decision",
    "model_prediction",
    "llm_prediction",
    "softmax_score",
)

TUNING_MANIFEST_REL_PATHS: tuple[str, ...] = (
    "reports/evaluation/exercise-image/pilot-3class-20261202/pilot-3class-manifest-v1.json",
    "reports/evaluation/exercise-image/pilot-3class-20261202/pilot-3class-manifest-v2-dev.json",
    "reports/evaluation/exercise-image/pilot-3class-20261202/pilot-3class-manifest-v3-dev.json",
    "reports/evaluation/exercise-image/pilot-3class-20261202/pilot-3class-manifest-v4-dev.json",
    "reports/evaluation/exercise-image/pilot-3class-20261202/pilot-3class-manifest-v5-dev.json",
    "reports/evaluation/exercise-image/pilot-3class-20261202/ask-candidates-review/ask-candidates-provisional.json",
    "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/wave-a-candidates-20261202/candidate-manifest-67-provisional.json",
    "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/wave-a-candidates-20261202-v2-reviewed/cohort2-wave-a-manifest-v2-reviewed.json",
    "reports/evaluation/exercise-image/external-dev-pilot-20261202/pilot-manifest.json",
    "reports/evaluation/exercise-image/external-dev-pilot-20261202/excluded-controversial-47-manifest.json",
    "reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/pilot-manifest.json",
    "reports/evaluation/exercise-image/p2-dev-experiment-20261202-v2-reviewed/unseen-train-holdaside-75-manifest-v2-reviewed.json",
    "reports/evaluation/exercise-image/fitness-coco-dev-20261201/dev-manifest-full-851.json",
    "reports/evaluation/exercise-image/internal-pilot-20261201/pilot-manifest.json",
    "reports/evaluation/exercise-image/internal-pilot-20261201/error-analysis-196-manifest.json",
)


def _assert_no_valid_test_path(path: Path) -> Path:
    """Fail closed if any caller tries to point the holdout planner/auditor at valid/ or test/ directories."""
    resolved = path.resolve()
    parts_lower = [p.lower() for p in resolved.parts]
    for seg in parts_lower:
        if seg in FORBIDDEN_PATH_TOKENS:
            raise PermissionError(
                f"Holdout planning/audit refused access to sealed split path segment {seg!r}: {resolved}"
            )
    return resolved


def _extract_rf_base(text: str) -> str | None:
    if not text:
        return None
    name = text.replace("\\", "/").rsplit("/", 1)[-1]
    if ".rf." in name:
        return name.split(".rf.", 1)[0]
    return None


def _uri_video_cluster(uri_or_name: str) -> str | None:
    if not uri_or_name:
        return None
    stem = _extract_rf_base(uri_or_name) or uri_or_name.replace("\\", "/").rsplit("/", 1)[-1]
    for ds_tag in ("D1", "D2", "PREV"):
        vf = c2c._video_family_key(ds_tag, stem)
        if vf is not None:
            return f"{vf[0]}:{vf[1]}"
    return None


def build_normalized_cost_report(
    *,
    v21_live_dir: Path = v21.DEFAULT_V2_1_LIVE_DIR,
    v5_live_dir: Path = v21.DEFAULT_V5_LIVE_DIR,
    write_outputs: bool = True,
) -> dict[str, Any]:
    """Generate normalized cost report (measured OK usage vs conservative reserve vs UNKNOWN) without editing frozen/raw logs."""
    v21_dir = v21_live_dir.resolve()
    v5_dir = v5_live_dir.resolve()
    att_rows = [json.loads(ln) for ln in (v21_dir / "attempts.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    budget_state = json.loads((v21_dir / "budget-state.json").read_text(encoding="utf-8"))
    summary_v21 = json.loads((v21_dir / "summary.json").read_text(encoding="utf-8"))
    summary_v5 = json.loads((v5_dir / "summary.json").read_text(encoding="utf-8"))

    step_stats: dict[str, dict[str, Any]] = {}
    for st in ("stage1", "stage2_a2", "stage2_c"):
        step_stats[st] = {
            "okCallsCount": 0,
            "measuredOkUsageUsd": 0.0,
            "unknownCostAttemptsCount": 0,
            "conservativeReserveForUnknownUsd": 0.0,
            "totalConservativeLedgerUsd": 0.0,
            "okInputTokens": 0,
            "okCachedInputTokens": 0,
            "okOutputTokens": 0,
            "http429Count": 0,
            "otherErrorCount": 0,
        }

    for rec in att_rows:
        st = str(rec["arm"])
        d = step_stats[st]
        cons = float(rec.get("conservative_charge_usd") or 0.0)
        d["totalConservativeLedgerUsd"] += cons
        ucost = rec.get("usage_cost_usd")
        if rec.get("http_status") == 200 and isinstance(ucost, (int, float)):
            d["okCallsCount"] += 1
            d["measuredOkUsageUsd"] += float(ucost)
            d["okInputTokens"] += int(rec.get("input_tokens") or 0)
            d["okCachedInputTokens"] += int(rec.get("cached_tokens") or 0)
            d["okOutputTokens"] += int(rec.get("output_tokens") or 0)
        else:
            d["unknownCostAttemptsCount"] += 1
            d["conservativeReserveForUnknownUsd"] += cons
            if rec.get("http_status") == 429:
                d["http429Count"] += 1
            else:
                d["otherErrorCount"] += 1

    for d in step_stats.values():
        d["measuredOkUsageUsd"] = round(d["measuredOkUsageUsd"], 6)
        d["conservativeReserveForUnknownUsd"] = round(d["conservativeReserveForUnknownUsd"], 6)
        d["totalConservativeLedgerUsd"] = round(d["totalConservativeLedgerUsd"], 6)

    s1 = step_stats["stage1"]
    a2s = step_stats["stage2_a2"]
    cs = step_stats["stage2_c"]

    def _arm_row(ok_usd: float, reserve_usd: float, unk_cnt: int, ok_calls: int, billing_note: str) -> dict[str, Any]:
        return {
            "okCalls": ok_calls,
            "measuredOkUsageUsd": round(ok_usd, 6),
            "unknownCostAttempts": unk_cnt,
            "conservativeReserveForUnknownUsd": round(reserve_usd, 6),
            "totalConservativeLedgerUsd": round(ok_usd + reserve_usd, 6),
            "billingReconciliationStatus": billing_note,
        }

    arms_v21 = {
        "A_stage1Shared": _arm_row(
            s1["measuredOkUsageUsd"],
            s1["conservativeReserveForUnknownUsd"],
            s1["unknownCostAttemptsCount"],
            s1["okCallsCount"],
            "MEASURED_OK_USAGE_KNOWN_429_BILLED_STATUS_UNKNOWN",
        ),
        "B_cpuOffline": {
            "okCalls": 0,
            "measuredOkUsageUsd": 0.0,
            "unknownCostAttempts": 0,
            "conservativeReserveForUnknownUsd": 0.0,
            "totalConservativeLedgerUsd": 0.0,
            "billingReconciliationStatus": "OFFLINE_CPU_REPLAY_NO_LLM_API",
        },
        "A2_endToEnd": _arm_row(
            s1["measuredOkUsageUsd"] + a2s["measuredOkUsageUsd"],
            s1["conservativeReserveForUnknownUsd"] + a2s["conservativeReserveForUnknownUsd"],
            s1["unknownCostAttemptsCount"] + a2s["unknownCostAttemptsCount"],
            s1["okCallsCount"] + a2s["okCallsCount"],
            "MEASURED_OK_USAGE_KNOWN_429_BILLED_STATUS_UNKNOWN",
        ),
        "C_endToEnd": _arm_row(
            s1["measuredOkUsageUsd"] + cs["measuredOkUsageUsd"],
            s1["conservativeReserveForUnknownUsd"] + cs["conservativeReserveForUnknownUsd"],
            s1["unknownCostAttemptsCount"] + cs["unknownCostAttemptsCount"],
            s1["okCallsCount"] + cs["okCallsCount"],
            "MEASURED_OK_USAGE_KNOWN_429_BILLED_STATUS_UNKNOWN",
        ),
    }

    total_ok_usd = round(sum(d["measuredOkUsageUsd"] for d in step_stats.values()), 6)
    total_reserve_usd = round(sum(d["conservativeReserveForUnknownUsd"] for d in step_stats.values()), 6)
    total_cons_usd = round(total_ok_usd + total_reserve_usd, 6)
    assert total_ok_usd == round(float(budget_state["measuredUsageCostUsd"]), 6)
    assert total_cons_usd == round(float(budget_state["conservativeSpentOrReservedUsd"]), 6)

    v5_ca = summary_v5["costAccountingUsd"]
    report_obj = {
        "schemaVersion": "pilot-3class-normalized-cost-report-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "runId": summary_v21["runMetadata"]["runId"],
        "legacySummaryNote": (
            "summary.json showed UNKNOWN on arm*_totalCostUsd because legacy per-step rollup flagged any step with "
            "a historical 429 retry; this report keeps summary.json immutable and separates measured OK usage, "
            "conservative reserve for 429 unknown-cost attempts, and UNKNOWN billing status cleanly."
        ),
        "experimentTotals": {
            "totalRequestsMade": int(budget_state["totalRequestsMade"]),
            "maxRequestsCap": int(budget_state["maxRequests"]),
            "okCallsCount": sum(d["okCallsCount"] for d in step_stats.values()),
            "measuredOkUsageUsd": total_ok_usd,
            "unknownCostAttemptsCount": int(budget_state["unknownCostAttempts"]),
            "conservativeReserveForUnknownUsd": total_reserve_usd,
            "totalConservativeLedgerUsd": total_cons_usd,
            "maxBudgetUsdCap": float(budget_state["maxBudgetUsd"]),
            "billingReconciledUsd": budget_state["billingReconciledUsd"],
        },
        "byStep": step_stats,
        "byArmV2_1": arms_v21,
        "v5BaselineReference": {
            "runId": summary_v5["runMetadata"]["runId"],
            "okCallsCount": int(summary_v5["routingAndCalls"]["ledgerTotalRequestsMade"]),
            "unknownCostAttempts": int(v5_ca["unknownCostAttempts"]),
            "armA_usageUsd": float(v5_ca["armA_stage1CostUsd"]),
            "armA2_usageUsd": float(v5_ca["armA2_totalCostUsd"]),
            "armC_usageUsd": float(v5_ca["armC_totalCostUsd"]),
            "totalExperimentUsageUsd": float(v5_ca["totalExperimentLedgerUsageCostUsd"]),
        },
    }

    if write_outputs:
        bench._atomic_write_json(v21_dir / "cost-accounting-normalized.json", report_obj)
        md_lines = [
            f"# Báo Cáo Chi Phí Chuẩn Hóa — `{report_obj['runId']}`",
            "",
            "> **Nguyên tắc tách 3 cột chi phí:** `(1) Usage đo được` từ token các call `200 OK` · `(2) Dự phòng bảo thủ trên ledger` cho các lần `429`/lỗi · `(3) UNKNOWN` (chưa đối soát OpenAI Billing). File `summary.json` và ledger gốc được giữ nguyên.",
            "",
            "## 1. Tổng hợp toàn thí nghiệm `v2.1` vs `v5`",
            "",
            "| Chỉ số | `v2.1` (354 OK + 334 lỗi `429` cũ) | `v5` (356 OK + 0 lỗi) | Ghi chú |",
            "|---|---:|---:|---|",
            f"| Tổng requests trên ledger | **{report_obj['experimentTotals']['totalRequestsMade']} / {report_obj['experimentTotals']['maxRequestsCap']}** | `356 / 463` | Tái sử dụng 48 ca + resume 86 ca trong 224 req |",
            f"| **(1) Usage đo được (`200 OK`)** | **`${total_ok_usd:.6f}`** | `${v5_ca['totalExperimentLedgerUsageCostUsd']:.6f}` | Cộng từ token thực tế của `354` call `200 OK` |",
            f"| **(2) Dự phòng bảo thủ (`429`)** | **`${total_reserve_usd:.6f}`** | `$0.000000` | `{budget_state['unknownCostAttempts']}` × `$0.001588` trên ledger (không reset) |",
            f"| Tổng bảo thủ (`1 + 2`) trên ledger | **`${total_cons_usd:.6f} / ${budget_state['maxBudgetUsd']:.2f}`** | `${v5_ca['totalExperimentConservativeUsd']:.6f}` | Giới hạn fail-closed khi chạy live |",
            f"| **(3) Số call `UNKNOWN` chưa đối soát** | **`{budget_state['unknownCostAttempts']}`** (`HTTP 429`) | `0` | `{budget_state['billingReconciledUsd']}` |",
            "",
            "## 2. Chi tiết theo Bước & Nhánh (`v2.1`)",
            "",
            "| Bước / Nhánh | Call `200 OK` | (1) Usage đo được (`200 OK`) | (2) Dự phòng `429` (`UNKNOWN` count) | Tổng bảo thủ ledger |",
            "|---|---:|---:|---:|---:|",
            f"| `Stage 1 / Arm A` | {s1['okCallsCount']} | **${s1['measuredOkUsageUsd']:.6f}** | ${s1['conservativeReserveForUnknownUsd']:.6f} ({s1['unknownCostAttemptsCount']}) | ${s1['totalConservativeLedgerUsd']:.6f} |",
            f"| `Stage 2 — A2` (incremental) | {a2s['okCallsCount']} | **${a2s['measuredOkUsageUsd']:.6f}** | ${a2s['conservativeReserveForUnknownUsd']:.6f} ({a2s['unknownCostAttemptsCount']}) | ${a2s['totalConservativeLedgerUsd']:.6f} |",
            f"| `Stage 2 — C` (incremental) | {cs['okCallsCount']} | **${cs['measuredOkUsageUsd']:.6f}** | ${cs['conservativeReserveForUnknownUsd']:.6f} ({cs['unknownCostAttemptsCount']}) | ${cs['totalConservativeLedgerUsd']:.6f} |",
            f"| **`Arm A2 v2.1` (End-to-End)** | {arms_v21['A2_endToEnd']['okCalls']} | **${arms_v21['A2_endToEnd']['measuredOkUsageUsd']:.6f}** | ${arms_v21['A2_endToEnd']['conservativeReserveForUnknownUsd']:.6f} ({arms_v21['A2_endToEnd']['unknownCostAttempts']}) | ${arms_v21['A2_endToEnd']['totalConservativeLedgerUsd']:.6f} |",
            f"| **`Arm C v2.1` (End-to-End)** | {arms_v21['C_endToEnd']['okCalls']} | **${arms_v21['C_endToEnd']['measuredOkUsageUsd']:.6f}** | ${arms_v21['C_endToEnd']['conservativeReserveForUnknownUsd']:.6f} ({arms_v21['C_endToEnd']['unknownCostAttempts']}) | ${arms_v21['C_endToEnd']['totalConservativeLedgerUsd']:.6f} |",
            "| `Arm B` (CPU offline replay) | 0 | **$0.000000** | $0.000000 (0) | $0.000000 |",
            "",
        ]
        bench._atomic_write_text(v21_dir / "cost-accounting-normalized.md", "\n".join(md_lines))
    return report_obj


def count_native_black_cutouts(img_path: Path) -> int:
    """Count near-pure-black 16x16 cutout patches at native resolution (avoids bilinear blur misses)."""
    _ensure_pil_available()
    from PIL import Image

    with Image.open(img_path) as im:
        g = im.convert("L")
        w, h = g.size
        px = g.load()
        if w < 24 or h < 24:
            return 0
        cnt = 0
        for gy in range(1, 15):
            y0 = int(gy * (h - 20) / 15) + 4
            for gx in range(1, 15):
                x0 = int(gx * (w - 20) / 15) + 4
                vals = [px[min(w - 1, x0 + dx), min(h - 1, y0 + dy)] for dy in range(0, 16, 4) for dx in range(0, 16, 4)]
                if max(vals) <= 10:
                    cnt += 1
        return cnt


def _resolve_tuning_case_disk_path(
    case: dict[str, Any],
    *,
    d1_root: Path,
    d2_root: Path,
    prev_coco_root: Path,
    wave_a_external_review_dir: Path | None,
    ask_external_review_dir: Path | None,
    extra_review_dirs: tuple[Path, ...] = (
        DEFAULT_EXTERNAL_DEV_REVIEW_DIR,
        DEFAULT_V4_REVIEW_DIR,
        DEFAULT_V4_SUPP_REVIEW_DIR,
    ),
    image001_test_set_dir: Path | None = DEFAULT_IMAGE001_TEST_SET_DIR,
) -> Path | None:
    case_like = case if "case_id" in case else {"case_id": str(case.get("source_group") or "grp"), **case}
    img_p = p3._resolve_case_disk_image_path(
        case_like,
        d1_root=d1_root,
        d2_root=d2_root,
        external_review_dir=wave_a_external_review_dir,
        prev_coco_root=prev_coco_root,
        ask_external_review_dir=ask_external_review_dir,
    )
    if img_p is not None and img_p.is_file():
        return img_p

    cid = str(case_like.get("case_id") or "")
    for rdir in extra_review_dirs:
        if rdir is not None and rdir.is_dir():
            for ext in (".jpg", ".jpeg", ".png"):
                cand = rdir / "images" / f"{cid}{ext}"
                if cand.is_file():
                    return cand.resolve()

    prot = str(case.get("protected_uri") or "").strip()
    if prot and prev_coco_root is not None:
        cand_prev = (prev_coco_root.resolve() / "train" / prot).resolve()
        if cand_prev.is_file():
            return cand_prev

    src_uri = str(case.get("source_uri") or "").strip()
    if src_uri and image001_test_set_dir is not None and image001_test_set_dir.is_dir():
        cand_ts = (image001_test_set_dir.resolve() / src_uri).resolve()
        if cand_ts.is_file():
            return cand_ts

    for mf in case.get("member_files") or []:
        cand_mf = (prev_coco_root.resolve() / "train" / str(mf)).resolve()
        if cand_mf.is_file():
            return cand_mf
    return None


def build_tuning_exclusion_index(
    *,
    manifest_paths: tuple[Path, ...] | None = None,
    d1_root: Path = c2c.DEFAULT_D1_ROOT,
    d2_root: Path = c2c.DEFAULT_D2_ROOT,
    prev_coco_root: Path = c2c.DEFAULT_PREV_COCO_ROOT,
    wave_a_external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    ask_external_review_dir: Path | None = p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Build SHA-256, cluster, source_group, and 8-way dHash exclusion index strictly from dev/tuning manifests (zero valid/test)."""
    _ensure_pil_available()
    using_default_manifests = manifest_paths is None
    mpaths = manifest_paths or tuple(_REPO_ROOT / rel for rel in TUNING_MANIFEST_REL_PATHS)
    for mp in mpaths:
        _assert_no_valid_test_path(mp)

    sha_sources: dict[str, set[str]] = {}
    group_sources: dict[str, set[str]] = {}
    rf_bases: set[str] = set()
    video_clusters: set[str] = set()
    dhash_map: dict[str, list[int]] = {}
    manifest_digests: list[dict[str, Any]] = []

    for mp in mpaths:
        mp_res = mp.resolve()
        if not mp_res.is_file():
            continue
        raw = mp_res.read_bytes()
        obj = json.loads(raw.decode("utf-8"))
        cases = list(obj.get("cases", [])) + list(obj.get("excludedCases", [])) + list(obj.get("groups", []))
        rel_str = str(mp_res.relative_to(_REPO_ROOT)).replace("\\", "/") if mp_res.is_relative_to(_REPO_ROOT) else mp_res.name
        manifest_digests.append(
            {"path": rel_str, "sha256": bench.sha256_hex(raw), "casesPlusExcludedCount": len(cases)}
        )
        for c in cases:
            sha = str(c.get("image_sha256") or c.get("representative_sha256") or "").lower()
            if sha:
                sha_sources.setdefault(sha, set()).add(rel_str)
            sg = str(c.get("source_group") or "").strip()
            if sg:
                group_sources.setdefault(sg, set()).add(rel_str)
            for uri_key in ("protected_uri", "source_uri", "file_name"):
                val = str(c.get(uri_key) or "")
                rf = _extract_rf_base(val)
                if rf:
                    rf_bases.add(rf)
                vc = _uri_video_cluster(val)
                if vc:
                    video_clusters.add(vc)
            for mf in c.get("member_files") or []:
                rf = _extract_rf_base(str(mf))
                if rf:
                    rf_bases.add(rf)
                vc = _uri_video_cluster(str(mf))
                if vc:
                    video_clusters.add(vc)

            if sha and sha not in dhash_map:
                img_p = _resolve_tuning_case_disk_path(
                    c,
                    d1_root=d1_root,
                    d2_root=d2_root,
                    prev_coco_root=prev_coco_root,
                    wave_a_external_review_dir=wave_a_external_review_dir,
                    ask_external_review_dir=ask_external_review_dir,
                )
                if img_p is not None and img_p.is_file():
                    _assert_no_valid_test_path(img_p)
                    dhashes8, _ = c2c._dihedral_dhash8(img_p)
                    dhash_map[sha] = list(dhashes8)

    if using_default_manifests and prev_coco_root is not None and (prev_coco_root / "train").is_dir():
        prev_train_dir = _assert_no_valid_test_path(prev_coco_root / "train")
        for r in c2c._load_coco_train(prev_coco_root, dataset_tag="PREV"):
            sha_sources.setdefault(r.image_sha256, set()).add("PREV/train/*")
            if r.base_prefix:
                rf_bases.add(r.base_prefix)
            vc = _uri_video_cluster(r.file_name)
            if vc:
                video_clusters.add(vc)
            if r.image_sha256 not in dhash_map:
                dhash_map[r.image_sha256] = list(r.dhashes_8way)
        _ = prev_train_dir

    return {
        "schemaVersion": "pilot-3class-tuning-exclusion-index-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "validAndTestTouched": False,
        "manifestsIndexed": manifest_digests,
        "counts": {
            "uniqueTuningImageSha256": len(sha_sources),
            "uniqueTuningSourceGroups": len(group_sources),
            "uniqueTuningRfBases": len(rf_bases),
            "uniqueTuningVideoClusters": len(video_clusters),
            "resolvedDhash8Vectors": len(dhash_map),
        },
        "sha256s": sorted(sha_sources.keys()),
        "sourceGroups": sorted(group_sources.keys()),
        "rfBases": sorted(rf_bases),
        "videoClusters": sorted(video_clusters),
        "dhash8BySha256": dhash_map,
    }


def _dhash8_min_hamming(a8: tuple[int, ...] | list[int], b8: tuple[int, ...] | list[int]) -> int:
    return min((x ^ y).bit_count() for x in a8 for y in b8)


def audit_holdout_intake_directory(
    *,
    intake_dir: Path,
    exclusion_index: dict[str, Any],
    near_dup_max_hamming: int = 6,
    train_manifest_supplied: bool = False,
    enforce_internal_dedup: bool = True,
) -> dict[str, Any]:
    """Check an offline candidate intake directory for exact/near duplicates vs dev tuning sets and internal clusters."""
    _ensure_pil_available()
    root = _assert_no_valid_test_path(intake_dir)
    if not root.is_dir():
        raise FileNotFoundError(f"Intake directory not found: {root}")

    tuning_shas = set(exclusion_index.get("sha256s", []))
    tuning_groups = set(exclusion_index.get("sourceGroups", []))
    tuning_rf = set(exclusion_index.get("rfBases", []))
    tuning_vclusters = set(exclusion_index.get("videoClusters", []))
    tuning_dhashes = exclusion_index.get("dhash8BySha256", {})

    meta_by_rel: dict[str, dict[str, Any]] = {}
    meta_path = root / "intake-metadata.json"
    if meta_path.is_file():
        raw_meta = json.loads(meta_path.read_text(encoding="utf-8"))
        for item in raw_meta.get("items", raw_meta) if isinstance(raw_meta, dict) else raw_meta:
            if isinstance(item, dict) and item.get("rel_uri"):
                meta_by_rel[str(item["rel_uri"])] = item

    exts = {".jpg", ".jpeg", ".png"}
    files = sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in exts)
    for f in files:
        _assert_no_valid_test_path(f)

    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    seen_intake_shas: dict[str, str] = {}
    seen_intake_rf: dict[str, str] = {}
    seen_intake_vc: dict[str, str] = {}
    seen_intake_sg: dict[str, str] = {}
    accepted_dhashes: list[tuple[str, str, list[int]]] = []

    for f in files:
        rel = f.relative_to(root).as_posix()
        raw = f.read_bytes()
        sha = bench.sha256_hex(raw)
        try:
            w, h = bench.read_jpeg_png_dimensions(raw)
        except ValueError as exc:
            rejected.append({"rel_uri": rel, "image_sha256": sha, "reason": f"INVALID_IMAGE:{exc}"})
            continue
        if w * h > 25_000_000:
            rejected.append({"rel_uri": rel, "image_sha256": sha, "reason": "PIXEL_BOMB_LIMIT_EXCEEDED"})
            continue

        meta = meta_by_rel.get(rel, {})
        rf = str(meta.get("origin_rf_base") or _extract_rf_base(f.name) or "").strip() or None
        vc = str(meta.get("origin_video_cluster") or _uri_video_cluster(f.name) or "").strip() or None
        sg = str(meta.get("source_group") or "").strip() or None
        dhash8, _ = c2c._dihedral_dhash8(f)
        black_blocks = count_native_black_cutouts(f)

        overlap_reasons: list[str] = []
        if sha in tuning_shas:
            overlap_reasons.append("EXACT_SHA256_OVERLAP_WITH_TUNING_SET")
        if sha in seen_intake_shas:
            overlap_reasons.append(f"EXACT_SHA256_INTERNAL_DUPLICATE_OF:{seen_intake_shas[sha]}")
        if rf and rf in tuning_rf:
            overlap_reasons.append(f"RF_BASE_OVERLAP_WITH_TUNING:{rf}")
        if enforce_internal_dedup and rf and rf in seen_intake_rf:
            overlap_reasons.append(f"RF_BASE_INTERNAL_DUPLICATE_OF:{seen_intake_rf[rf]}")
        if vc and vc in tuning_vclusters:
            overlap_reasons.append(f"VIDEO_CLUSTER_OVERLAP_WITH_TUNING:{vc}")
        if enforce_internal_dedup and vc and vc in seen_intake_vc:
            overlap_reasons.append(f"VIDEO_CLUSTER_INTERNAL_DUPLICATE_OF:{seen_intake_vc[vc]}")
        if sg and sg in tuning_groups:
            overlap_reasons.append(f"SOURCE_GROUP_OVERLAP:{sg}")
        if enforce_internal_dedup and sg and sg in seen_intake_sg:
            overlap_reasons.append(f"SOURCE_GROUP_INTERNAL_DUPLICATE_OF:{seen_intake_sg[sg]}")
        for parent_part in f.relative_to(root).parts[:-1]:
            if parent_part in tuning_groups:
                overlap_reasons.append(f"SOURCE_GROUP_OVERLAP:{parent_part}")

        min_tuning_dh = None
        closest_tuning_sha = None
        for t_sha, t_dh in tuning_dhashes.items():
            dist = _dhash8_min_hamming(dhash8, t_dh)
            if min_tuning_dh is None or dist < min_tuning_dh:
                min_tuning_dh = dist
                closest_tuning_sha = t_sha
        if min_tuning_dh is not None and min_tuning_dh <= near_dup_max_hamming:
            overlap_reasons.append(f"NEAR_DUP_DHASH_TO_TUNING:dist={min_tuning_dh}:sha={closest_tuning_sha}")

        internal_cluster_partner = None
        min_int_dh = None
        for prev_id, prev_rel, prev_dh in accepted_dhashes:
            dist = _dhash8_min_hamming(dhash8, prev_dh)
            if min_int_dh is None or dist < min_int_dh:
                min_int_dh = dist
            if dist <= near_dup_max_hamming and internal_cluster_partner is None:
                internal_cluster_partner = f"{prev_id}({prev_rel})"
        if enforce_internal_dedup and internal_cluster_partner is not None:
            overlap_reasons.append(f"NEAR_DUP_DHASH_INTERNAL_DUPLICATE_OF:{internal_cluster_partner}:dist={min_int_dh}")

        seen_intake_shas[sha] = rel
        if overlap_reasons:
            rejected.append({"rel_uri": rel, "image_sha256": sha, "reasons": overlap_reasons})
            continue

        cid = f"holdout-cand-{len(accepted) + 1:04d}"
        if rf:
            seen_intake_rf[rf] = rel
        if vc:
            seen_intake_vc[vc] = rel
        if sg:
            seen_intake_sg[sg] = rel
        accepted_dhashes.append((cid, rel, list(dhash8)))
        accepted.append(
            {
                "case_id": cid,
                "protected_uri": rel,
                "image_sha256": sha,
                "width": w,
                "height": h,
                "rf_base": rf,
                "video_cluster": vc,
                "source_group": sg,
                "origin_dataset": meta.get("origin_dataset"),
                "target_bucket_hint": meta.get("target_bucket"),
                "black_cutout_blocks": black_blocks,
                "min_dhash_to_tuning": min_tuning_dh,
                "min_dhash_internal": min_int_dh,
                "internal_near_dup_group_with": internal_cluster_partner,
                "proposed_label_blind": "UNLABELED",
            }
        )

    return {
        "schemaVersion": "pilot-3class-holdout-intake-audit-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "validAndTestTouched": False,
        "trainProvenanceStatus": (
            "VERIFIED_AGAINST_SUPPLIED_TRAIN_MANIFEST" if train_manifest_supplied else "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
        ),
        "totalScannedImages": len(files),
        "cleanAcceptedCandidatesCount": len(accepted),
        "rejectedOverlapOrInvalidCount": len(rejected),
        "acceptedCandidates": accepted,
        "rejectedItems": rejected,
    }


def render_blind_holdout_review_html(*, candidates: list[dict[str, Any]], audit_sha256: str) -> str:
    """Render 100% blind holdout labeling HTML UI (zero model/LLM predictions)."""
    payload = {"auditSha256": audit_sha256, "cases": candidates}
    payload_json = json.dumps(payload, ensure_ascii=False)
    for forbidden in FORBIDDEN_BLIND_KEYS:
        assert forbidden not in payload_json, f"Forbidden prediction key leaked into blind UI: {forbidden}"

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>Blind Holdout Verification Review UI — 3-Class Pilot (R1 / R2 / Adjudicator)</title>
<style>
body {{ font-family: system-ui, sans-serif; margin: 20px; background: #f8fafc; color: #0f172a; }}
.bar {{ position: sticky; top: 0; background: #ffffff; border: 1px solid #cbd5e1; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; z-index: 10; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 16px; }}
.card {{ background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }}
.card img {{ width: 100%; max-height: 280px; object-fit: contain; background: #0f172a; border-radius: 6px; }}
label {{ font-size: 12px; font-weight: 600; display: block; margin-top: 8px; }}
select, input, textarea {{ width: 100%; box-sizing: border-box; padding: 6px; margin-top: 2px; border: 1px solid #94a3b8; border-radius: 4px; font-size: 13px; }}
button {{ background: #1d4ed8; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 600; }}
button.secondary {{ background: #334155; }}
.note {{ background: #fffbeb; border-left: 4px solid #f59e0b; padding: 8px 12px; margin-bottom: 14px; font-size: 13px; }}
</style>
</head>
<body>
<div class="note">
  <strong>GIAO DIỆN REVIEW MÙ TUYỆT ĐỐI (KHÔNG HIỂN THỊ DỰ ĐOÁN AI / IMAGE-001).</strong><br>
  Chế độ khuyến nghị: hai người gán nhãn độc lập (<code>R1</code>, <code>R2</code>) tách người/nguồn trước khi xuất CSV và phân xử bất đồng. Audit SHA-256: <code>{audit_sha256}</code>
</div>
<div class="bar">
  <div>
    <strong>Vai trò reviewer:</strong>
    <select id="reviewerRole" style="width:auto;display:inline-block;">
      <option value="R1">Reviewer 1 (R1)</option>
      <option value="R2">Reviewer 2 (R2)</option>
      <option value="ADJUDICATOR">Adjudicator</option>
    </select>
  </div>
  <div id="progressText">0 / {len(candidates)} đã gán nhãn</div>
  <button id="exportCsvBtn">Xuất CSV Blind Review</button>
  <button id="exportJsonBtn" class="secondary">Xuất JSON</button>
</div>
<div class="grid" id="cards"></div>
<script>
const DATA = {payload_json};
const stateKey = "holdout_blind_review_" + DATA.auditSha256;
const saved = JSON.parse(localStorage.getItem(stateKey) || "{{}}");

function persist() {{ localStorage.setItem(stateKey, JSON.stringify(saved)); updateProgress(); }}
function getRec(id) {{
  saved[id] = saved[id] || {{ status: "UNREVIEWED", label: "", sub_reason: "", person_code: "", source_group: "", orientation_flag: "NORMAL", note: "" }};
  return saved[id];
}}

function updateProgress() {{
  const done = DATA.cases.filter(c => getRec(c.case_id).status !== "UNREVIEWED").length;
  document.getElementById("progressText").textContent = done + " / " + DATA.cases.length + " đã gán nhãn";
}}

function render() {{
  const root = document.getElementById("cards");
  root.innerHTML = "";
  if (DATA.cases.length === 0) {{
    root.innerHTML = "<div class='card'><strong>Template trống:</strong> Chạy <code>tools/pilot_3class_v2_1_holdout_plan.py audit-intake --intake-dir &lt;thư_mục_ảnh_holdout_mới&gt;</code> để nạp danh sách ảnh sau khi kiểm tra trùng/nguồn.</div>";
    return;
  }}
  for (const c of DATA.cases) {{
    const r = getRec(c.case_id);
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `
      <div><strong>${{c.case_id}}</strong> · <code>${{c.protected_uri}}</code></div>
      <div style="font-size:11px;color:#475569;margin:4px 0;">sha256: <code>${{c.image_sha256.slice(0,12)}}...</code> | ${{c.width}}x${{c.height}}</div>
      <img src="images/${{c.protected_uri}}" alt="${{c.case_id}}" loading="lazy">
      <label>Trạng thái quyết định</label>
      <select data-field="status">
        <option value="UNREVIEWED">UNREVIEWED</option>
        <option value="SUPPORTED">SUPPORTED (3 bài)</option>
        <option value="OUT_OF_SCOPE">OUT_OF_SCOPE (ngoài 3 bài)</option>
        <option value="ASK">ASK (thiếu bằng chứng phân biệt)</option>
        <option value="EXCLUDE">EXCLUDE (loại: trùng/hỏng/thiếu consent)</option>
      </select>
      <label>Nhãn chính (plank / push-up / squat hoặc tên bài OOC)</label>
      <input data-field="label" placeholder="vd: plank | push-up | squat | side_plank | lunge | high_plank_vs_pushup_unclear" value="">
      <label>Person / Source group code</label>
      <input data-field="source_group" placeholder="vd: hc_person_01" value="">
      <label>Ghi chú hướng khung (NORMAL / ROTATED_90_OR_180_DISPUTED)</label>
      <select data-field="orientation_flag">
        <option value="NORMAL">NORMAL</option>
        <option value="ROTATED_90_OR_180_DISPUTED">ROTATED_90_OR_180_DISPUTED</option>
      </select>
      <label>Lý do / Ghi chú reviewer</label>
      <textarea data-field="note" rows="2"></textarea>
    `;
    for (const inp of el.querySelectorAll("[data-field]")) {{
      const fk = inp.dataset.field;
      inp.value = r[fk] || "";
      inp.onchange = (e) => {{ getRec(c.case_id)[fk] = e.target.value; persist(); }};
    }}
    root.appendChild(el);
  }}
  updateProgress();
}}

function download(name, text, mime) {{
  const blob = new Blob([text], {{ type: mime }});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}}

document.getElementById("exportCsvBtn").onclick = () => {{
  const role = document.getElementById("reviewerRole").value;
  const cols = ["case_id","image_sha256","protected_uri","reviewer_role","reviewed_status","reviewed_label","source_group","orientation_flag","reviewer_note","audit_sha256"];
  const lines = [cols.join(",")];
  for (const c of DATA.cases) {{
    const r = getRec(c.case_id);
    const vals = [c.case_id, c.image_sha256, c.protected_uri, role, r.status, r.label, r.source_group, r.orientation_flag, r.note, DATA.auditSha256]
      .map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"');
    lines.push(vals.join(","));
  }}
  download("holdout-reviewed-" + role.toLowerCase() + ".csv", lines.join("\\n"), "text/csv;charset=utf-8");
}};

document.getElementById("exportJsonBtn").onclick = () => {{
  const role = document.getElementById("reviewerRole").value;
  download("holdout-reviewed-" + role.toLowerCase() + ".json", JSON.stringify({{ role, auditSha256: DATA.auditSha256, cases: DATA.cases.map(c => ({{ ...c, review: getRec(c.case_id) }})) }}, null, 2), "application/json;charset=utf-8");
}};

render();
</script>
</body>
</html>
"""


def build_holdout_plan_package(
    *,
    out_dir: Path = DEFAULT_HOLDOUT_PLAN_DIR,
    frozen_exec_v2_path: Path = DEFAULT_EXEC_V2_FROZEN_JSON,
    v21_live_dir: Path = v21.DEFAULT_V2_1_LIVE_DIR,
    v5_live_dir: Path = v21.DEFAULT_V5_LIVE_DIR,
) -> dict[str, Any]:
    """Lock A2 v2.1 & C v2.1 candidates, write normalized cost report, and emit full offline holdout plan."""
    _assert_no_valid_test_path(out_dir)
    out_resolved = out_dir.resolve()
    out_resolved.mkdir(parents=True, exist_ok=True)

    fcfg = json.loads(frozen_exec_v2_path.resolve().read_bytes().decode("utf-8"))
    fh = fcfg["frozenHashes"]

    norm_cost = build_normalized_cost_report(v21_live_dir=v21_live_dir, v5_live_dir=v5_live_dir, write_outputs=True)
    excl_idx = build_tuning_exclusion_index()
    bench._atomic_write_json(out_resolved / "tuning-exclusion-index.json", excl_idx)

    locked_candidates = {
        "schemaVersion": "pilot-3class-v2_1-locked-candidates-v1",
        "lockedAtUtc": datetime.now(UTC).isoformat(),
        "frozenExecV2CompositeSha256": fh["runnerConfigCompositeSha256"],
        "frozenPromptV2_1CompositeSha256": fh["priorPromptV2_1FreezeCompositeSha256"],
        "modelId": v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
        "imageDetail": "high",
        "routingRule": "Stage1.SUPPORTED == B.SUPPORTED -> consensus skip Stage2; otherwise run both A2 and C blindly on identical Stage1+image context.",
        "verificationCandidates": [
            {
                "candidateId": "A2_v2_1",
                "description": "Stage 1 shared LLM + blind Stage 2 visual review (NO IMAGE-001 output shown)",
                "devN134KnownAccuracy": "86.90% (73/84)",
                "devN134MacroF1InclOocFp": 0.890983,
                "devN134OocFalseAcceptance": "6.12% (3/49)",
                "devN133ExclC2cand006OocFalseAcceptance": "6.25% (3/48)",
                "devSidePlankFa": "0/19",
                "devMeasuredOkUsageUsd": norm_cost["byArmV2_1"]["A2_endToEnd"]["measuredOkUsageUsd"],
            },
            {
                "candidateId": "C_v2_1",
                "description": "Stage 1 shared LLM + Stage 2 Reconcile seeing IMAGE-001 top3 CPU output",
                "devN134KnownAccuracy": "86.90% (73/84)",
                "devN134MacroF1InclOocFp": 0.890983,
                "devN134OocFalseAcceptance": "8.16% (4/49)",
                "devN133ExclC2cand006OocFalseAcceptance": "6.25% (3/48)",
                "devSidePlankFa": "0/19",
                "devMeasuredOkUsageUsd": norm_cost["byArmV2_1"]["C_endToEnd"]["measuredOkUsageUsd"],
            },
        ],
        "frozenHashesPreserved": fh,
    }
    bench._atomic_write_json(out_resolved / "locked-candidates.json", locked_candidates)

    plan_spec = {
        "schemaVersion": "pilot-3class-v2_1-holdout-plan-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "paidApiCalled": False,
        "validAndTestTouched": False,
        "productPolicyModified": False,
        "lockedCandidates": ["A2_v2_1", "C_v2_1"],
        "execV2CompositeSha256": fh["runnerConfigCompositeSha256"],
        "targetHoldoutComposition": {
            "totalTargetImages": 145,
            "activeTargetImages": 145,
            "fullPlanWithDeferredAskImages": 160,
            "supportedKnownTarget": {
                "total": 90,
                "plank": 30,
                "push-up": 30,
                "squat": 30,
                "coverageNotes": "Cover prone forearm/high plank + side-camera + wall plank; standard/incline/knee/wall push-up; bodyweight/goblet/barbell/sumo squat.",
            },
            "outOfScopeTarget": {
                "total": 55,
                "side_plank": 15,
                "lunge_or_split_squat": 12,
                "jumping_jacks": 6,
                "crunches_or_sit_up": 6,
                "reverse_plank": 4,
                "yoga_cobra_child_superman": 6,
                "other_gym_or_non_exercise": 6,
            },
            "askDedicatedSliceTarget": {
                "total": 0,
                "deferredPriorTarget": 15,
                "askEvaluationStatus": "DEFERRED_NOT_REQUESTED",
                "notes": "ASK slice deferred per owner directive (0 ASK requested). Prior 15-image ASK slice remains deferred until >= 15 owner/dual-reviewer-verified genuine ASK images exist.",
            },
        },
        "proposedAcceptanceCriteriaPreRegistered": {
            "status": "PROPOSED_BEFORE_HOLDOUT_LOCK_NEEDS_OWNER_SIGNOFF",
            "knownTop1AccuracyMin": 0.85,
            "macroF1InclOocFpMin": 0.88,
            "perClassKnownRecallMin": {"plank": 0.82, "push-up": 0.82, "squat": 0.82},
            "perClassF1InclOocFpMin": {"plank": 0.85, "push-up": 0.85, "squat": 0.85},
            "oocFalseAcceptanceRateMax": 0.05,
            "sidePlankFalseAcceptanceCountMax": 0,
            "lungeOocFalseAcceptanceWatchMax": 0.167,
            "promotionRuleCvsA2": (
                "Both A2_v2_1 and C_v2_1 run on the exact same frozen holdout with Stage1 shared. "
                "Promote C_v2_1 over A2_v2_1 ONLY if C outperforms A2 positively on Known Accuracy without worsening OOC FA "
                "(CI95 lower bound > 0 or net positive fixes justifying extra B latency+tokens); otherwise select A2_v2_1 if A2 meets all thresholds, or reject both back to dev."
            ),
        },
        "mandatoryLimitationsAndWatchItems": {
            "askLimitation": {
                "v5DevAskTotal": 1,
                "status": "INSUFFICIENT_SINGLE_ASK_SAMPLE_CANNOT_CLAIM_ASK_QUALITY",
                "requirement": "Neither A2_v2_1 nor C_v2_1 has verified ASK defer capability yet; release gate G-IMG2 for ASK remains OPEN until >= 15 verified ASK cases are evaluated.",
            },
            "disputedOrientationCase": {
                "caseId": "c2cand-006",
                "storedDevGroundTruth": "OUT_OF_SCOPE:handstand",
                "devBehavior": "A=SUPPORTED:plank, A2=OUT_OF_SCOPE:None, C=SUPPORTED:plank (sole cause of C_minus_A2=-1 on N=134; disappears at N=133).",
                "holdoutConventionAction": "Owner/adjudicator must settle raw-orientation vs posture-upright normalization policy BEFORE freezing holdout labels; report holdout BOTH with raw orientation and separately if any rotated images occur.",
            },
        },
        "deduplicationAndProvenanceGates": {
            "tuningExclusionIndexCounts": excl_idx["counts"],
            "requiredChecks": [
                "0 EXACT SHA-256 overlap with tuning-exclusion-index.json",
                "0 near-duplicate 8-way dihedral dHash <= 6 with tuning-exclusion-index.json",
                "0 .rf. base / video-cluster / person_code / source_group leak between dev and holdout",
                "All images sharing person_code or near-duplicate cluster stay in ONE group when computing cluster-bootstrap CI95",
                "Must record trainProvenanceStatus honestly (UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST unless full train manifest supplied)",
                "Independent dual reviewer (R1, R2) + adjudicator blind to ALL A/B/A2/C outputs",
            ],
        },
    }
    bench._atomic_write_json(out_resolved / "holdout-verification-plan.json", plan_spec)

    plan_md = [
        "# Kế Hoạch Holdout Kiểm Chứng `A2 v2.1` & `C v2.1` (Chưa Mở `valid/`/`test/` — `0` API)",
        "",
        f"> **Hai ứng viên kiểm chứng đã chốt:** **`A2 v2.1`** và **`C v2.1`** | **Cấu hình giữ nguyên:** `exec-v2` SHA `{fh['runnerConfigCompositeSha256']}` · model `gpt-4.1-mini-2025-04-14` (`detail=high`) · prompt `v2.1` ({fh['priorPromptV2_1FreezeCompositeSha256'][:12]}...) · schema `v5`.",
        "> **Ràng buộc tuyệt đối:** Không dùng bất kỳ ảnh/cụm nguồn nào từng dùng để phân tích lỗi hay chỉnh prompt `v1..v5-dev`; chưa gọi API, chưa mở `valid/`/`test/`, chưa sửa policy sản phẩm.",
        "",
        "## 1. Phân bố mục tiêu tập Holdout mới (mục tiêu hoạt động `N = 145` cụm nguồn độc lập; hoãn `ASK`)",
        "",
        "| Nhóm | Số lượng mục tiêu | Yêu cầu lát cắt & độ khó |",
        "|---|---:|---|",
        "| `SUPPORTED: plank` | **30** | Đủ prone forearm plank, static high plank rõ, góc ngang 45–90°, wall plank. |",
        "| `SUPPORTED: push-up` | **30** | Standard, incline/decline, knee push-up, wall push-up đa góc quay. |",
        "| `SUPPORTED: squat` | **30** | Bodyweight, goblet/DB, barbell, sumo/narrow squat. |",
        "| `OUT_OF_SCOPE` (tổng) | **55** | `side_plank` (**15**), `lunge/split_squat` (**12** — ưu tiên kiểm điểm yếu cũ của `v2.1`), `jumping_jacks` (6), `crunches/sit_up` (6), `reverse_plank` (4), `yoga cobra/child/superman` (6), gym khác/không tập (6). |",
        "| `ASK` (đã hoãn) | **0** *(hoãn 15)* | Tiếp tục hoãn `ASK` theo quyết định chủ dự án (`DEFERRED_NOT_REQUESTED`); không yêu cầu thêm 15 ảnh `ASK`, giữ gate `G-IMG2` cho `ASK` ở trạng thái OPEN. |",
        "",
        "## 2. Đề xuất tiêu chí đạt kiểm chứng (chốt trước khi mở Holdout)",
        "",
        "| Hạng mục | Ngưỡng đạt đề xuất | Mốc tham chiếu `v2.1` trên `v5-dev` (`N=134` / `N=133`) |",
        "|---|---|---|",
        "| **Known Top-1 Accuracy** (`plank/push-up/squat`) | **`>= 85.0%`** (báo CI 95% theo `source_group`) | `86.90% (73/84)` |",
        "| **Macro F1 (tính cả OOC False Acceptance)** | **`>= 0.880`** | `0.8910` (`N=133`: `0.8975`) |",
        "| **Recall từng bài** (`plank`, `push-up`, `squat`) | **Mỗi lớp `>= 82.0%`** | `plank 87.50%`, `push-up 91.30%`, `squat 83.78%` |",
        "| **F1 từng bài (incl OOC FP)** | **Mỗi lớp `>= 0.850`** | `plank 0.8936` (`0.9130` ở `N=133`), `push-up 0.8936`, `squat 0.8857` |",
        "| **OOC False Acceptance (toàn tập OOC)** | **`<= 5.0%`** (OOC rejection `>= 95.0%`) | `8.16% (4/49)` (`N=133`: `6.25% (3/48)` — còn vướng 3 ca `lunge`) |",
        "| **`side_plank` False Acceptance** | **`0` ca nhầm** (`0 / 15`) | `0 / 19` trên `A/A2/C` |",
        "| **`lunge` OOC Watch** | Báo riêng (`<= 2 / 12`, `<= 16.7%`) | `3 / 9` (`c2cand-062/063/064`) vẫn sót |",
        "| **Quy tắc chọn giữa `C v2.1` vs `A2 v2.1`** | Chỉ chọn `C` thay `A2` nếu `C − A2` dương rõ rệt (`Known Acc` cao hơn, `OOC FA` không xấu đi, xứng đáng thêm chi phí/độ trễ của `B`); ngược lại ưu tiên `A2 v2.1` (hoặc loại cả hai nếu không đạt ngưỡng tổng). | Trên `v5-dev`, `C = A2` tại `N=133`, `C − A2 = -1` tại `N=134` (`c2cand-006`). |",
        "",
        "## 3. Giới hạn bắt buộc phải ghi nhận (Không che giấu)",
        "",
        "- **Giới hạn đánh giá `ASK`:** Tập `v5-dev` chỉ có **`askTotal = 1`** (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`), nên năng lực từ chối hỏi lại (`ASK`) của cả `A2 v2.1` và `C v2.1` **chưa được kiểm chứng**. Không được phép đóng gate `G-IMG2` cho `ASK` nếu holdout không có lát cắt `ASK` đủ lớn (`>= 15` ca).",
        "- **Ảnh tranh chấp hướng khung `c2cand-006`:** Ground truth hiện tại trong `v5-dev` vẫn là `OUT_OF_SCOPE:handstand` (theo góc dựng đứng); nếu xoay 90° CCW theo watermark lại thành `forearm plank`. Trên `v2.1` `v5-dev`, `A = plank`, `A2 = OUT_OF_SCOPE`, `C = plank` tạo ra toàn bộ sai biệt `C − A2 = -1` (`N=134`), và biến mất ở `N=133`. **Bắt buộc chốt quy ước xử lý ảnh xoay ngang/ngược khung trước khi gán nhãn holdout**, và nếu phát sinh ca tương tự phải báo cả 2 bảng (`toàn tập` & `loại ca tranh chấp hướng`).",
        "",
        "## 4. Kiểm tra trùng / nguồn & Giao diện review nhãn mù",
        "",
        f"- **Chỉ mục loại trừ tập tuning ([tuning-exclusion-index.json](./tuning-exclusion-index.json)):** Đã lập từ `{len(excl_idx['manifestsIndexed'])}` manifest dev/tuning (`{excl_idx['counts']['uniqueTuningImageSha256']}` SHA-256, `{excl_idx['counts']['uniqueTuningSourceGroups']}` `source_group`, `{excl_idx['counts']['uniqueTuningVideoClusters']}` cụm video, `{excl_idx['counts']['resolvedDhash8Vectors']}` dHash 8 hướng; **`0` truy cập `valid/`/`test/`**).",
        "- **Lệnh kiểm tra tự động cho batch ảnh holdout mới (cấm mọi đường dẫn chứa `valid`/`test`):**",
        "  ```powershell",
        "  services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_holdout_plan.py audit-intake --intake-dir <THU_MUC_ANH_HOLDOUT_MOI>",
        "  ```",
        "- **Giao diện review mù độc lập (`R1` / `R2` / `ADJUDICATOR`):** [blind-holdout-review-ui.html](./blind-holdout-review-ui.html) (template trống, ẩn hoàn toàn mọi dự đoán AI, xuất CSV/JSON kèm `person_code`/`source_group`/`orientation_flag`). File CSV/manifest mẫu: [holdout-review-template.csv](./holdout-review-template.csv), [holdout-manifest.template.json](./holdout-manifest.template.json).",
        "- **Báo cáo chi phí chuẩn hóa (tách riêng usage / dự phòng / UNKNOWN):** [cost-accounting-normalized.md](../live-aba2c-v2_1-gpt41mini-20261202/cost-accounting-normalized.md) · [cost-accounting-normalized.json](../live-aba2c-v2_1-gpt41mini-20261202/cost-accounting-normalized.json).",
        "",
    ]
    bench._atomic_write_text(out_resolved / "holdout-verification-plan.md", "\n".join(plan_md))

    csv_cols = [
        "case_id",
        "image_sha256",
        "protected_uri",
        "reviewer_role",
        "reviewed_status",
        "reviewed_label",
        "source_group",
        "orientation_flag",
        "reviewer_note",
        "audit_sha256",
    ]
    with (out_resolved / "holdout-review-template.csv").open("w", encoding="utf-8-sig", newline="") as csv_fp:
        w = csv.DictWriter(csv_fp, fieldnames=csv_cols)
        w.writeheader()

    manifest_tpl = {
        "schemaVersion": "pilot-3class-holdout-manifest-v1",
        "manifestVersion": "3class-pilot-v2_1-holdout-TEMPLATE",
        "lockedCandidates": ["A2_v2_1", "C_v2_1"],
        "execV2CompositeSha256": fh["runnerConfigCompositeSha256"],
        "validAndTestSealed": True,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "reviewerProtocol": "BLIND_DUAL_INDEPENDENT_R1_R2_WITH_ADJUDICATOR",
        "forbiddenPredictionFieldsEnforced": list(FORBIDDEN_BLIND_KEYS),
        "cases": [],
    }
    bench._atomic_write_json(out_resolved / "holdout-manifest.template.json", manifest_tpl)

    blank_audit_sha = bench.sha256_hex(json.dumps(manifest_tpl, sort_keys=True).encode("utf-8"))
    bench._atomic_write_text(
        out_resolved / "blind-holdout-review-ui.html",
        render_blind_holdout_review_html(candidates=[], audit_sha256=blank_audit_sha),
    )

    return {
        "lockedCandidates": ["A2_v2_1", "C_v2_1"],
        "execV2CompositeSha256": fh["runnerConfigCompositeSha256"],
        "normalizedCostReport": norm_cost["experimentTotals"],
        "tuningExclusionCounts": excl_idx["counts"],
        "holdoutPlanDir": str(out_resolved),
    }


def export_blind_holdout_audit_package(
    *,
    intake_dir: Path,
    audit: dict[str, Any],
    out_dir: Path,
    stage_images: bool = True,
    render_pages: bool = True,
) -> dict[str, Any]:
    """Write blind holdout audit JSON, staged images/, pre-filled review CSV, paged sheets, and blind HTML UI."""
    _ensure_pil_available()
    intake_r = _assert_no_valid_test_path(intake_dir)
    out_r = _assert_no_valid_test_path(out_dir)
    out_r.mkdir(parents=True, exist_ok=True)

    audit_bytes = json.dumps(audit, indent=2, ensure_ascii=False).encode("utf-8")
    audit_sha = bench.sha256_hex(audit_bytes)
    (out_r / "holdout-intake-audit.json").write_bytes(audit_bytes)

    accepted = list(audit.get("acceptedCandidates", []))
    images_root = out_r / "images"
    staged_count = 0
    if stage_images and accepted:
        images_root.mkdir(parents=True, exist_ok=True)
        for cand in accepted:
            rel = str(cand["protected_uri"])
            src = (intake_r / rel).resolve()
            dst = (images_root / rel).resolve()
            if not dst.is_relative_to(images_root.resolve()):
                raise ValueError(f"Unsafe relative path in accepted candidate: {rel}")
            dst.parent.mkdir(parents=True, exist_ok=True)
            if src != dst:
                shutil.copy2(src, dst)
            if bench.sha256_hex(dst.read_bytes()) != cand["image_sha256"]:
                raise ValueError(f"Staged image SHA-256 mismatch for {rel}")
            staged_count += 1

    bench._atomic_write_text(
        out_r / "blind-holdout-review-ui.html",
        render_blind_holdout_review_html(candidates=accepted, audit_sha256=audit_sha),
    )

    csv_cols = [
        "case_id",
        "image_sha256",
        "protected_uri",
        "reviewer_role",
        "reviewed_status",
        "reviewed_label",
        "source_group",
        "orientation_flag",
        "reviewer_note",
        "audit_sha256",
    ]
    with (out_r / "holdout-review-template.csv").open("w", encoding="utf-8-sig", newline="") as csv_fp:
        w = csv.DictWriter(csv_fp, fieldnames=csv_cols)
        w.writeheader()
        for cand in accepted:
            w.writerow(
                {
                    "case_id": cand["case_id"],
                    "image_sha256": cand["image_sha256"],
                    "protected_uri": cand["protected_uri"],
                    "reviewer_role": "",
                    "reviewed_status": "UNREVIEWED",
                    "reviewed_label": "",
                    "source_group": cand.get("source_group") or "",
                    "orientation_flag": "NORMAL",
                    "reviewer_note": "",
                    "audit_sha256": audit_sha,
                }
            )

    page_files: list[str] = []
    if render_pages and accepted:
        from PIL import Image, ImageDraw, ImageOps

        pages_dir = out_r / "pages"
        pages_dir.mkdir(parents=True, exist_ok=True)
        per_page = 16
        cols, cell_w, cell_h = 4, 320, 270
        for p_idx in range(0, len(accepted), per_page):
            chunk = accepted[p_idx : p_idx + per_page]
            rows = (len(chunk) + cols - 1) // cols
            canvas = Image.new("RGB", (cols * cell_w, rows * cell_h), (248, 250, 252))
            dr = ImageDraw.Draw(canvas)
            for i, cand in enumerate(chunk):
                rx, ry = (i % cols) * cell_w, (i // cols) * cell_h
                img_path = (images_root / str(cand["protected_uri"])) if stage_images else (intake_r / str(cand["protected_uri"]))
                with Image.open(img_path) as im:
                    im2 = ImageOps.exif_transpose(im).convert("RGB")
                    im2.thumbnail((cell_w - 16, cell_h - 42))
                    canvas.paste(im2, (rx + 8, ry + 32))
                dr.text((rx + 8, ry + 8), f"{cand['case_id']} | {str(cand['protected_uri'])[:26]}", fill=(15, 23, 42))
            p_name = f"page-{p_idx // per_page + 1:02d}.png"
            canvas.save(pages_dir / p_name, format="PNG")
            page_files.append(p_name)

    return {
        "auditSha256": audit_sha,
        "outDir": str(out_r),
        "stagedImagesCount": staged_count,
        "blindReviewHtml": str(out_r / "blind-holdout-review-ui.html"),
        "reviewTemplateCsv": str(out_r / "holdout-review-template.csv"),
        "pageFiles": page_files,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lock A2/C v2.1 verification candidates & prepare offline holdout plan.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_prep = sub.add_parser("prepare")
    p_prep.add_argument("--out-dir", type=Path, default=DEFAULT_HOLDOUT_PLAN_DIR)
    p_prep.add_argument("--frozen-exec-v2", type=Path, default=DEFAULT_EXEC_V2_FROZEN_JSON)

    p_aud = sub.add_parser("audit-intake")
    p_aud.add_argument("--intake-dir", type=Path, required=True)
    p_aud.add_argument("--exclusion-index", type=Path, default=DEFAULT_HOLDOUT_PLAN_DIR / "tuning-exclusion-index.json")
    p_aud.add_argument("--out-dir", type=Path, default=DEFAULT_HOLDOUT_PLAN_DIR / "intake-audit")
    p_aud.add_argument("--near-dup-hamming", type=int, default=6)
    p_aud.add_argument("--no-stage-images", action="store_true")

    args = parser.parse_args(argv)
    if args.cmd == "prepare":
        res = build_holdout_plan_package(out_dir=args.out_dir, frozen_exec_v2_path=args.frozen_exec_v2)
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "audit-intake":
        _assert_no_valid_test_path(args.intake_dir)
        _assert_no_valid_test_path(args.out_dir)
        excl = json.loads(args.exclusion_index.resolve().read_bytes().decode("utf-8"))
        audit = audit_holdout_intake_directory(
            intake_dir=args.intake_dir,
            exclusion_index=excl,
            near_dup_max_hamming=args.near_dup_hamming,
        )
        export_info = export_blind_holdout_audit_package(
            intake_dir=args.intake_dir,
            audit=audit,
            out_dir=args.out_dir,
            stage_images=not args.no_stage_images,
        )
        summary = {k: v for k, v in audit.items() if k not in ("acceptedCandidates", "rejectedItems")}
        summary.update(export_info)
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
