#!/usr/bin/env python3
"""Prepare 128-image Holdout Wave 1+2 R1 evaluation offline (zero paid API calls)."""

from __future__ import annotations

import argparse
import csv
import json
import math
import shutil
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_TOOLS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _TOOLS_DIR.parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import exercise_image_benchmark as bench
import pilot_3class as p3
import pilot_3class_aba2c_v5 as v5
import pilot_3class_v2_1_exp as v21

DEFAULT_W1_DRAFT_JSON = (
    p3.DEFAULT_PILOT_3CLASS_OUT_DIR
    / "holdout-r1-owner-confirmed-20261203"
    / "holdout-wave1-r1-reviewed-draft.json"
)
DEFAULT_W2_R1_CSV = Path(r"C:\Users\Admin\Downloads\holdout-reviewed-r1 (2).csv")
DEFAULT_W1_REVIEW_DIR = Path(r"D:\Projects\cohort2-dev-collection-20261202\holdout-v2_1-blind-review")
DEFAULT_W2_REVIEW_DIR = Path(r"D:\Projects\cohort2-dev-collection-20261202\holdout-v2_1-wave2-blind-review")

DEFAULT_HOLDOUT_MANIFEST_PATH = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-holdout-r1-128.json"
DEFAULT_HOLDOUT_PREP_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "holdout-128-eval-prep-20261203"
DEFAULT_HOLDOUT_B_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-holdout-128"
DEFAULT_HOLDOUT_FROZEN_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-aba2c-v2_1-holdout-128"
DEFAULT_HOLDOUT_MOCK_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "mock-aba2c-v2_1-holdout-128"
DEFAULT_EXEC_V2_FROZEN_JSON = v21.DEFAULT_V2_1_EXEC_V2_FROZEN_DIR / "frozen-runner-config.json"


def _compute_pass_criteria_counts(counts: dict[str, Any]) -> dict[str, Any]:
    """Convert percentage holdout pass thresholds into exact case counts for N=128."""
    supported = int(counts["supportedTotal"])
    ooc = int(counts["outOfScopeTotal"])
    plank = int(counts["supportedByClass"]["plank"])
    push_up = int(counts["supportedByClass"]["push-up"])
    squat = int(counts["supportedByClass"]["squat"])
    side_plank = int(counts["outOfScopeByLabel"].get("OUT_OF_SCOPE:side_plank", 0))
    lunge = int(counts["outOfScopeByLabel"].get("OUT_OF_SCOPE:lunge", 0))
    return {
        "denominators": {
            "total": int(counts["totalCases"]),
            "supported": supported,
            "plank": plank,
            "push-up": push_up,
            "squat": squat,
            "outOfScope": ooc,
            "oocSidePlank": side_plank,
            "oocLunge": lunge,
        },
        "thresholds": {
            "knownTop1AccuracyMinRatio": 0.85,
            "knownTop1MinCorrectCases": math.ceil(0.85 * supported),
            "macroF1WithOocMin": 0.880,
            "plankRecallMinRatio": 0.82,
            "plankMinCorrectCases": math.ceil(0.82 * plank),
            "pushUpRecallMinRatio": 0.82,
            "pushUpMinCorrectCases": math.ceil(0.82 * push_up),
            "squatRecallMinRatio": 0.82,
            "squatMinCorrectCases": math.ceil(0.82 * squat),
            "perClassF1MinWithOocFp": 0.850,
            "oocFalseAcceptanceMaxRatio": 0.05,
            "oocMaxFalseAcceptCases": math.floor(0.05 * ooc),
            "oocRejectionMinCorrectCases": ooc - math.floor(0.05 * ooc),
            "sidePlankMaxFalseAcceptCases": 0,
            "lungeWatchMaxFalseAcceptCases": 2,
        },
    }


def build_holdout_128_manifest(
    *,
    w1_draft_path: Path = DEFAULT_W1_DRAFT_JSON,
    w2_csv_path: Path = DEFAULT_W2_R1_CSV,
    w1_review_dir: Path = DEFAULT_W1_REVIEW_DIR,
    w2_review_dir: Path = DEFAULT_W2_REVIEW_DIR,
    out_manifest_path: Path = DEFAULT_HOLDOUT_MANIFEST_PATH,
    receipt_dir: Path = DEFAULT_HOLDOUT_PREP_DIR,
) -> dict[str, Any]:
    """Verify Wave 1 (116) + Wave 2 (12) R1 labels/hashes/paths and write merged 128-case manifest."""
    w1_bytes = w1_draft_path.resolve().read_bytes()
    w1_sha = bench.sha256_hex(w1_bytes)
    w1_draft = json.loads(w1_bytes.decode("utf-8"))

    w2_bytes = w2_csv_path.resolve().read_bytes()
    w2_sha = bench.sha256_hex(w2_bytes)

    receipt_dir_r = receipt_dir.resolve()
    receipt_dir_r.mkdir(parents=True, exist_ok=True)
    preserved_w2_csv = receipt_dir_r / "holdout-wave2-submitted-r1-original.csv"
    if not preserved_w2_csv.is_file():
        shutil.copy2(w2_csv_path.resolve(), preserved_w2_csv)

    w1_audit_sha = bench.sha256_hex((w1_review_dir.resolve() / "holdout-intake-audit.json").read_bytes())
    assert w1_audit_sha == w1_draft.get("auditSha256"), "Wave 1 audit_sha256 mismatch"
    w2_audit_bytes = (w2_review_dir.resolve() / "holdout-intake-audit.json").read_bytes()
    w2_audit_sha = bench.sha256_hex(w2_audit_bytes)
    w2_audit = json.loads(w2_audit_bytes.decode("utf-8"))
    w2_audit_by_id = {c["case_id"]: c for c in w2_audit.get("acceptedCandidates", [])}

    merged_cases: list[dict[str, Any]] = []
    seen_shas: set[str] = set()
    seen_ids: set[str] = set()
    seen_sg: set[str] = set()

    w1_img_dir = w1_review_dir.resolve() / "images"
    for c in w1_draft.get("cases", []):
        cid = str(c["case_id"])
        sha = str(c["image_sha256"]).lower()
        img_p = (w1_img_dir / str(c["protected_uri"])).resolve()
        assert img_p.is_file(), f"Missing Wave 1 image: {img_p}"
        assert bench.sha256_hex(img_p.read_bytes()) == sha, f"Wave 1 SHA mismatch: {cid}"
        assert cid not in seen_ids and sha not in seen_shas
        seen_ids.add(cid)
        seen_shas.add(sha)
        sg = str(c["source_group"])
        assert sg not in seen_sg
        seen_sg.add(sg)
        merged_cases.append(
            {
                "case_id": cid,
                "original_review_case_id": cid,
                "wave": "wave1",
                "image_sha256": sha,
                "protected_uri": img_p.as_posix(),
                "source_group": sg,
                "split": "holdout_wave1_wave2_r1",
                "ground_truth": str(c["ground_truth"]),
                "evaluability": str(c["evaluability"]),
                "pilot_status": str(c["pilot_status"]),
                "pilot_label": str(c["pilot_label"]),
                "orientation_flag": str(c.get("orientation_flag", "NORMAL")),
                "reviewer_role": str(c.get("reviewer_role", "R1")),
                "label_authority": "USER_R1_REVIEW",
                "is_unseen_holdout": True,
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            }
        )

    w2_img_dir = w2_review_dir.resolve() / "images"
    with w2_csv_path.resolve().open("r", encoding="utf-8-sig", newline="") as fp:
        w2_rows = list(csv.DictReader(fp))
    assert len(w2_rows) == 12, f"Expected 12 Wave 2 rows, got {len(w2_rows)}"

    for idx, row in enumerate(w2_rows, 1):
        orig_cid = str(row["case_id"]).strip()
        assert row.get("audit_sha256", "").strip() == w2_audit_sha, f"Wave 2 audit_sha256 mismatch for {orig_cid}"
        aud = w2_audit_by_id[orig_cid]
        sha = str(row["image_sha256"]).strip().lower()
        assert sha == str(aud["image_sha256"]).lower(), f"Wave 2 audit SHA mismatch for {orig_cid}"
        img_p = (w2_img_dir / str(row["protected_uri"]).strip()).resolve()
        assert img_p.is_file(), f"Missing Wave 2 image: {img_p}"
        assert bench.sha256_hex(img_p.read_bytes()) == sha, f"Wave 2 disk SHA mismatch: {orig_cid}"
        assert sha not in seen_shas, f"Duplicate SHA across Wave 1 and Wave 2: {sha}"
        seen_shas.add(sha)

        cid = f"holdout-w2-{idx:04d}"
        assert cid not in seen_ids
        seen_ids.add(cid)
        sg = str(row.get("source_group") or aud["source_group"]).strip()
        assert sg and sg not in seen_sg
        seen_sg.add(sg)

        st = str(row["reviewed_status"]).strip()
        lbl = str(row["reviewed_label"]).strip()
        if st == "SUPPORTED":
            assert lbl in {"plank", "push-up", "squat"}, f"Invalid Wave 2 SUPPORTED label: {lbl}"
            gt, ev, pl = lbl, "KNOWN_IN_CATALOG", lbl
        elif st == "OUT_OF_SCOPE":
            gt = f"OUT_OF_SCOPE:{lbl}" if lbl else "OUT_OF_SCOPE:wave2_r1"
            ev = "OUT_OF_CATALOG"
            pl = gt
        else:
            raise ValueError(f"Unsupported Wave 2 reviewed_status={st!r} for {orig_cid}")

        merged_cases.append(
            {
                "case_id": cid,
                "original_review_case_id": orig_cid,
                "wave": "wave2",
                "image_sha256": sha,
                "protected_uri": img_p.as_posix(),
                "source_group": sg,
                "split": "holdout_wave1_wave2_r1",
                "ground_truth": gt,
                "evaluability": ev,
                "pilot_status": st,
                "pilot_label": pl,
                "orientation_flag": str(row.get("orientation_flag") or "NORMAL").strip(),
                "reviewer_role": str(row.get("reviewer_role") or "R1").strip(),
                "label_authority": "USER_R1_REVIEW",
                "is_unseen_holdout": True,
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            }
        )

    supp_counts = Counter(c["pilot_label"] for c in merged_cases if c["pilot_status"] == "SUPPORTED")
    ooc_counts = Counter(c["pilot_label"] for c in merged_cases if c["pilot_status"] == "OUT_OF_SCOPE")
    ask_count = sum(1 for c in merged_cases if c["pilot_status"] == "ASK")
    counts = {
        "totalCases": len(merged_cases),
        "wave1Cases": sum(1 for c in merged_cases if c["wave"] == "wave1"),
        "wave2Cases": sum(1 for c in merged_cases if c["wave"] == "wave2"),
        "uniqueImageSha256": len(seen_shas),
        "uniqueSourceGroups": len(seen_sg),
        "supportedTotal": sum(supp_counts.values()),
        "supportedByClass": {
            "plank": supp_counts["plank"],
            "push-up": supp_counts["push-up"],
            "squat": supp_counts["squat"],
        },
        "outOfScopeTotal": sum(ooc_counts.values()),
        "outOfScopeByLabel": dict(sorted(ooc_counts.items())),
        "askTotal": ask_count,
    }
    assert counts["totalCases"] == 128
    assert counts["supportedByClass"] == {"plank": 31, "push-up": 11, "squat": 30}
    assert counts["outOfScopeTotal"] == 56
    assert counts["askTotal"] == 0

    manifest_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "manifestVersion": "3class-pilot-holdout-r1-128",
        "taxonomyVersion": v5.PILOT_3CLASS_V5_TAXONOMY_VERSION,
        "supportedClasses": ["plank", "push-up", "squat"],
        "internalClassifierClassesCount": 22,
        "fixtureKind": "HOLDOUT_WAVE1_WAVE2_R1_CONFIRMED_128",
        "isUnseenHoldout": True,
        "splitScope": "HOLDOUT_WAVE1_WAVE2_R1_128 (train/ sources excluded against tuning; valid/ and test/ UNOPENED)",
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER_R1",
        "reviewerCount": 1,
        "independentDualSpecialistReviewCompleted": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "askEvaluationStatus": "DEFERRED_NOT_REQUESTED",
        "sourceReceipts": {
            "wave1DraftPath": str(w1_draft_path.resolve()),
            "wave1DraftSha256": w1_sha,
            "wave1AuditSha256": w1_draft.get("auditSha256"),
            "wave2CsvPath": str(w2_csv_path.resolve()),
            "wave2CsvSha256": w2_sha,
            "wave2AuditSha256": w2_audit_sha,
        },
        "counts": counts,
        "cases": merged_cases,
    }
    out_manifest_path.resolve().parent.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_manifest_path.resolve(), manifest_obj)
    return manifest_obj


def freeze_holdout_128_config(
    *,
    manifest_path: Path = DEFAULT_HOLDOUT_MANIFEST_PATH,
    b_summary_path: Path = DEFAULT_HOLDOUT_B_OUT_DIR / "summary.json",
    b_predictions_path: Path = DEFAULT_HOLDOUT_B_OUT_DIR / "predictions.jsonl",
    exec_v2_frozen_path: Path = DEFAULT_EXEC_V2_FROZEN_JSON,
    out_dir: Path = DEFAULT_HOLDOUT_FROZEN_DIR,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Freeze holdout 128 config while proving A2/C v2.1 prompts, schema, model, routing, and exec policy unchanged."""
    prior_cfg = json.loads(exec_v2_frozen_path.resolve().read_bytes().decode("utf-8"))
    pfh = prior_cfg["frozenHashes"]

    m_path = manifest_path.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    manifest = json.loads(m_bytes.decode("utf-8"))
    cases = list(manifest.get("cases", []))

    schema_sha = bench.sha256_hex(json.dumps(v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    assert schema_sha == pfh["responseSchemaSha256"]
    assert bench.sha256_hex(v5.PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")) == pfh["systemPromptSha256"]
    assert bench.sha256_hex(v21.build_v2_1_shared_rules().encode("utf-8")) == pfh["sharedRulesSha256"]
    assert bench.sha256_hex(v21.build_v2_1_stage1_prompt().encode("utf-8")) == pfh["stage1PromptSha256"]
    assert bench.sha256_hex(Path(v21.__file__).resolve().read_bytes()) == pfh["runnerScriptSha256"]

    b_by_id, b_meta = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )
    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    p_a2, p_c = v21._assert_v2_1_stage2_parity(sample_s1, b_by_id[str(cases[0]["case_id"])])
    assert bench.sha256_hex(p_a2.encode("utf-8")) == pfh["stage2A2TemplateSha256"]
    stage2_c_sample_sha = bench.sha256_hex(p_c.encode("utf-8"))

    frozen_hashes = {
        "runnerScript": pfh["runnerScript"],
        "runnerScriptSha256": pfh["runnerScriptSha256"],
        "promptVersion": v21.PILOT_3CLASS_V2_1_PROMPT_VERSION,
        "manifestFile": m_path.name,
        "manifestVersion": manifest.get("manifestVersion"),
        "manifestSha256": m_sha,
        "taxonomyVersion": v5.PILOT_3CLASS_V5_TAXONOMY_VERSION,
        "sharedRulesSha256": pfh["sharedRulesSha256"],
        "systemPromptSha256": pfh["systemPromptSha256"],
        "stage1PromptSha256": pfh["stage1PromptSha256"],
        "stage2A2TemplateSha256": pfh["stage2A2TemplateSha256"],
        "stage2CTemplateSha256": stage2_c_sample_sha,
        "responseSchemaName": pfh["responseSchemaName"],
        "responseSchemaSha256": pfh["responseSchemaSha256"],
        "bSummarySha256": b_meta["bSummarySha256"],
        "bPredictionsSha256": b_meta["bPredictionsSha256"],
        "bModelSha256": b_meta["bModelSha256"],
        "executionPolicySha256": pfh["executionPolicySha256"],
        "v5BaselineFrozenCompositeSha256": pfh["v5BaselineFrozenCompositeSha256"],
        "priorExecV2FrozenCompositeSha256": pfh["runnerConfigCompositeSha256"],
    }
    composite_sha = bench.sha256_hex(json.dumps(frozen_hashes, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    frozen_hashes["runnerConfigCompositeSha256"] = composite_sha

    budget = v21.estimate_v2_1_budget(n_cases=len(cases), width=640, height=640, model_id=model_id, detail="high")
    out_dir_r = out_dir.resolve()
    out_dir_r.mkdir(parents=True, exist_ok=True)
    preflight_cmd = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py preflight "
        f"--frozen-config {out_dir_r.relative_to(_REPO_ROOT)}\\frozen-runner-config.json "
        f"--manifest {m_path.relative_to(_REPO_ROOT)} "
        f"--b-summary {b_summary_path.resolve().relative_to(_REPO_ROOT)} "
        f"--b-predictions {b_predictions_path.resolve().relative_to(_REPO_ROOT)}"
    )
    live_cmd_tpl = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py live "
        f"--run-id live-aba2c-v2_1-holdout128-gpt41mini-20261203 "
        f"--frozen-config {out_dir_r.relative_to(_REPO_ROOT)}\\frozen-runner-config.json "
        f"--manifest {m_path.relative_to(_REPO_ROOT)} "
        f"--b-summary {b_summary_path.resolve().relative_to(_REPO_ROOT)} "
        f"--b-predictions {b_predictions_path.resolve().relative_to(_REPO_ROOT)} "
        f"--v5-live-dir {out_dir_r.relative_to(_REPO_ROOT)}\\none "
        f"--model {model_id} --detail high "
        f"--max-requests {budget['hardRequestCapWithRetryHeadroom']} "
        f"--max-budget-usd {budget['recommendedStandaloneHardUsdCap']:.2f} "
        f"--out-dir reports\\evaluation\\exercise-image\\pilot-3class-20261202\\live-aba2c-v2_1-holdout128-gpt41mini-20261203 "
        f"--execute-live --confirm-live-budget-approved"
    )
    obj = {
        "schemaVersion": "pilot-3class-aba2c-v2_1-holdout-frozen-config-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionEnabled": False,
        "paidApiCalled": False,
        "unchangedFromExecV2": "systemPrompt, sharedRules, stage1, stage2A2, stage2C, responseSchema, model, detail, routing, runnerScript, and executionPolicy are BYTE-IDENTICAL to exec-v2.",
        "executionPolicy": prior_cfg["executionPolicy"],
        "frozenHashes": frozen_hashes,
        "budgetEstimate": budget,
        "passCriteriaCounts": _compute_pass_criteria_counts(manifest["counts"]),
        "commands": {"preflightCommand": preflight_cmd, "liveCommandTemplateNotAuthorizedYet": live_cmd_tpl},
    }
    bench._atomic_write_json(out_dir_r / "frozen-runner-config.json", obj)
    return obj


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prepare 128-image Holdout Wave 1+2 offline baseline, freeze, and mock eval.")
    parser.add_argument("--w1-draft", type=Path, default=DEFAULT_W1_DRAFT_JSON)
    parser.add_argument("--w2-csv", type=Path, default=DEFAULT_W2_R1_CSV)
    parser.add_argument("--out-manifest", type=Path, default=DEFAULT_HOLDOUT_MANIFEST_PATH)
    parser.add_argument("--prep-dir", type=Path, default=DEFAULT_HOLDOUT_PREP_DIR)
    parser.add_argument("--b-out-dir", type=Path, default=DEFAULT_HOLDOUT_B_OUT_DIR)
    parser.add_argument("--frozen-dir", type=Path, default=DEFAULT_HOLDOUT_FROZEN_DIR)
    parser.add_argument("--mock-out-dir", type=Path, default=DEFAULT_HOLDOUT_MOCK_OUT_DIR)
    args = parser.parse_args(argv)

    manifest = build_holdout_128_manifest(
        w1_draft_path=args.w1_draft,
        w2_csv_path=args.w2_csv,
        out_manifest_path=args.out_manifest,
        receipt_dir=args.prep_dir,
    )
    b_res = p3.run_3class_image001_offline_baseline(
        manifest_path=args.out_manifest,
        out_dir=args.b_out_dir,
    )
    frozen = freeze_holdout_128_config(
        manifest_path=args.out_manifest,
        b_summary_path=args.b_out_dir / "summary.json",
        b_predictions_path=args.b_out_dir / "predictions.jsonl",
        out_dir=args.frozen_dir,
    )
    preflight = v21.run_v2_1_preflight(
        frozen_config_path=args.frozen_dir / "frozen-runner-config.json",
        manifest_path=args.out_manifest,
        b_summary_path=args.b_out_dir / "summary.json",
        b_predictions_path=args.b_out_dir / "predictions.jsonl",
    )
    mock_res = v21.run_v2_1_mock_eval(
        manifest_path=args.out_manifest,
        b_summary_path=args.b_out_dir / "summary.json",
        b_predictions_path=args.b_out_dir / "predictions.jsonl",
        v5_live_dir=None,
        out_dir=args.mock_out_dir,
    )
    print(
        json.dumps(
            {
                "manifestSha256": bench.sha256_hex(args.out_manifest.read_bytes()),
                "counts": manifest["counts"],
                "baselineBCpu": {
                    "metrics": b_res["metrics"],
                    "bSummarySha256": bench.sha256_hex((args.b_out_dir / "summary.json").read_bytes()),
                    "bPredictionsSha256": bench.sha256_hex((args.b_out_dir / "predictions.jsonl").read_bytes()),
                },
                "frozenCompositeSha256": frozen["frozenHashes"]["runnerConfigCompositeSha256"],
                "preflight": preflight,
                "mockEval": {
                    "routingAndCalls": mock_res["routingAndCalls"],
                    "paidApiCalled": mock_res["runMetadata"]["paidApiCalled"],
                },
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
