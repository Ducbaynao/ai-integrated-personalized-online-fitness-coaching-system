#!/usr/bin/env python3
"""Offline-first regression runner for prompt v2.1 on manifest v5-dev (134 images).

Isolates the prompt diff (v2 -> v2.1) by keeping:
- IDENTICAL system prompt (PILOT_3CLASS_V5_SYSTEM_PROMPT)
- IDENTICAL response schema (exercise_image_3class_pilot_v2_prediction)
- IDENTICAL model snapshot (gpt-4.1-mini-2025-04-14, detail=high, temp=0.0)
- IDENTICAL consensus routing (Stage1.SUPPORTED == B.SUPPORTED)
- IDENTICAL Stage-1 sharing (Arm A) and offline CPU Arm B reuse
- SEPARATE frozen dir (frozen-aba2c-v2_1-runner/), leaving frozen v5 & live v5 untouched.
"""

from __future__ import annotations

import argparse
import base64
import difflib
import json
import math
import os
import sys
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import cohort2_candidates as c2c
import exercise_image_benchmark as bench
import pilot_3class as p3
import pilot_3class_aba2c_v5 as v5

PILOT_3CLASS_V2_1_PROMPT_VERSION = "IMAGE-001-3class-pilot-v2.1-regression-draft"
PILOT_3CLASS_V2_1_SCHEMA_VERSION = "pilot-3class-aba2c-v2_1-v1"

DEFAULT_V5_LIVE_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "live-aba2c-gpt41mini-20261202"
DEFAULT_V2_1_LIVE_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "live-aba2c-v2_1-gpt41mini-20261202"
DEFAULT_V2_1_FROZEN_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-aba2c-v2_1-runner"
DEFAULT_V2_1_EXEC_V2_FROZEN_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-aba2c-v2_1-exec-v2-runner"
DEFAULT_V2_1_MOCK_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "mock-aba2c-v2_1-run-134"


class ConsecutiveRateLimitError(RuntimeError):
    """Raised when consecutive HTTP 429 rate-limit/quota failures trip the circuit breaker."""


class RetryAfterExceededError(ConsecutiveRateLimitError):
    """Raised when Retry-After exceeds max_backoff_seconds; state is saved and run halts without early retry."""

# Exact regression cohorts observed in live-aba2c-v5-gpt41mini-20261202 (N=134)
V5_C_OOC_FA_SIDE_PLANK_7 = (
    "c2cand-008",
    "p3dev-sp-003",
    "p3dev-sp-006",
    "p3dev-sp-008",
    "p3dev-sp-009",
    "p3dev-sp-013",
    "p3dev-sp-015",
)
V5_C_OOC_FA_OTHER_5 = (
    "c2cand-050",
    "c2cand-055",
    "c2cand-062",
    "c2cand-063",
    "c2cand-064",
)
V5_C2CAND_006_CONVENTION_ID = "c2cand-006"
V5_C_SIDE_PLANK_TN_12 = (
    "c2cand-004",
    "c2cand-007",
    "c2cand-012",
    "p3dev-sp-001",
    "p3dev-sp-002",
    "p3dev-sp-004",
    "p3dev-sp-005",
    "p3dev-sp-007",
    "p3dev-sp-010",
    "p3dev-sp-011",
    "p3dev-sp-012",
    "p3dev-sp-014",
)
V5_C_FIXED_OVER_A_3 = ("c2cand-021", "c2cand-028", "p3ask-017")
V5_PLANK_SIDE_AND_FOREARM_WATCH = (
    "v4sp-ask-010",
    "c2cand-014",
    "p3ask-001",
    "v4sp-ask-011",
)
V5_SQUAT_PUSHUP_WATCH = ("v4sp-ask-002", "v4sp-ask-006", "p3ask-021")


def build_v2_1_shared_rules() -> str:
    """Prompt v2.1 shared rules: excludes side plank in Rule 1, distinguishes squat vs lunge/jacks gently."""
    return (
        f"Classify the primary gym exercise under 3-class pilot taxonomy {v5.PILOT_3CLASS_V5_TAXONOMY_VERSION} "
        f"(prompt {PILOT_3CLASS_V2_1_PROMPT_VERSION}).\n"
        "Supported product classes (exact strings only): [plank, push-up, squat].\n"
        "1) 'plank': chest and abdomen face DOWNWARD toward the floor (prone straight alignment on two forearms or "
        "static straight arms), OR toward a wall (wall plank). Side camera views (45-90 deg) of a chest-down prone "
        "plank STILL belong to 'plank' even when the far arm is partially occluded. EXCLUDED from 'plank' (ALWAYS set "
        "OUT_OF_SCOPE): lateral side plank (chest/hips rotated sideways facing the camera or side wall with weight on "
        "ONE arm/hand and the side of the foot) and reverse plank (chest facing upward). "
        "(If a straight-arm prone image shows clear static plank context/cue, use 'plank'; if it clearly belongs to an "
        "active push-up lowering/pressing context, use 'push-up'; if a single frame with locked elbows lacks "
        "discriminating cues between static high plank and top of push-up, set decision='ASK').\n"
        "2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase "
        "(includes standard push-up, knee push-up, incline push-up, AND wall push-up).\n"
        "3) 'squat': bilateral hip-and-knee flexion supporting weight through BOTH planted feet with visible hip drop "
        "and bent knees. INCLUDES ALL VALID SQUAT DEPTHS AND WEIGHTED VARIANTS: bodyweight squat, quarter-to-deep/"
        "mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, and barbell back / front squat "
        "(including 3/4 side views where one foot appears slightly ahead in perspective). EXCLUDED from 'squat' "
        "(ALWAYS set OUT_OF_SCOPE): asymmetric split/staggered lunge or split squat (clear front-to-back stride with "
        "rear heel lifted or rear knee lowered toward the floor, even when holding dumbbells), kneeling with one knee "
        "on the floor, and upright standing or jumping jacks with near-straight knees and arms raised overhead.\n"
        "OUT_OF_SCOPE vs ASK boundaries:\n"
        "- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is "
        "CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE arm/hand, "
        "reverse plank facing upward, lunge/split squat/kneeling lunge, crunches, jumping jacks, yoga poses such as "
        "upward plank/Purvottanasana or locust/cobra/child, handstand/inverted hold, bird-dog, dumbbell deadlift "
        "hip-hinge, or clearly upright standing idle).\n"
        "- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably "
        "(severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy "
        "occlusion, or genuinely ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER "
        "downgrade an unreadable/dark/blurry image into OUT_OF_SCOPE unless a clear unsupported exercise is visible.\n"
        "Note on sideways orientation or multi-panel collages: align mentally to the true floor/wall surface only when "
        "that floor/wall axis and exercise identity are unmistakable against the supporting surface (e.g. a sideways "
        "chest-down plank on a floor mat, or a multi-frame push-up sequence); do NOT reinterpret a rotated split "
        "lunge or crunch as push-up/squat, and keep upside-down vertical holds as OUT_OF_SCOPE."
    )


def build_v2_1_stage1_prompt() -> str:
    """Stage-1 prompt (= Arm A, blind to classifier B)."""
    rules = build_v2_1_shared_rules()
    return (
        f"{rules}\n\n"
        "First state what posture/joints you observe in observed_exercise and reasoning_brief, then emit decision and "
        f"predicted_label in strict JSON matching schema {v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA['name']}."
    )


def build_v2_1_stage2_parts(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any] | None = None,
) -> tuple[str, str, str, str]:
    """Return (common_prefix, common_suffix, prompt_a2_without_b, prompt_c_with_b)."""
    rules = build_v2_1_shared_rules()
    s1_str = (
        f"decision={stage1_rec.get('decision')}, predicted_label={stage1_rec.get('predicted_label')}, "
        f"observed_exercise={stage1_rec.get('observed_exercise') or 'unknown'}"
    )
    common_prefix = (
        f"{rules}\n\n"
        f"Independent Step-1 visual assessment: [{s1_str}].\n"
        "Second-pass verification instruction (same across Arms A2 and C): Re-inspect the ORIGINAL IMAGE carefully against "
        "the rules above. Correct Step-1 if an included variant (such as wall plank, wall push-up, deep squat, "
        "wide-stance/sumo/plie squat, dumbbell/barbell squat, or clear static high plank) was mistakenly excluded or "
        "mislabeled, OR if an unclear/indistinguishable frame needs 'ASK'. Do NOT flip Step-1 OUT_OF_SCOPE to SUPPORTED "
        "unless all inclusion criteria strictly hold (keep side plank, reverse plank, split/kneeling lunge, crunches, "
        "and near-straight jumping jacks as OUT_OF_SCOPE). "
    )
    common_suffix = (
        "\nFirst write observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching "
        f"schema {v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA['name']}."
    )

    prompt_a2 = (
        f"{common_prefix}"
        "No external classifier output is provided in this control arm."
        f"{common_suffix}"
    )

    b_data = b_rec or {}
    top3_str = ", ".join(
        f"{item['label']}:{round(float(item['score']), 4)}"
        for item in b_data.get("raw_22_top3", [])
    )
    b_scope = (
        f"scope_decision={b_data.get('scope_decision')}, "
        f"scope_predicted_label={b_data.get('scope_predicted_label')}, "
        f"raw_top1_outside_3class={b_data.get('raw_22_outside_3class_label')}"
    )
    prompt_c = (
        f"{common_prefix}"
        f"Auxiliary local classifier IMAGE-001 (frozen 22-class EfficientNet-B0, top-3 scoreType=uncalibrated_softmax): "
        f"[{top3_str}]; 3-class raw mapping: [{b_scope}]. "
        "CRITICAL GUARD: IMAGE-001 cannot output OUT_OF_SCOPE or ASK and suffers severe domain shift/OOC overconfidence. "
        "Trust DIRECT VISUAL EVIDENCE in the original image over IMAGE-001. Never change an unreadable/dark 'ASK' image "
        "into OUT_OF_SCOPE solely because IMAGE-001 predicted one of its 22 gym classes."
        f"{common_suffix}"
    )
    return common_prefix, common_suffix, prompt_a2, prompt_c


def _assert_v2_1_stage2_parity(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any],
) -> tuple[str, str]:
    prefix, suffix, p_a2, p_c = build_v2_1_stage2_parts(stage1_rec, b_rec)
    assert p_a2.startswith(prefix) and p_a2.endswith(suffix), "A2 prompt drifted from v2.1 Stage-2 scaffold"
    assert p_c.startswith(prefix) and p_c.endswith(suffix), "C prompt drifted from v2.1 Stage-2 scaffold"
    for marker in v5._B_LEAK_MARKERS:
        assert marker not in p_a2.lower(), f"B marker leaked into A2 prompt: {marker}"
    assert "Auxiliary local classifier IMAGE-001" in p_c
    return p_a2, p_c


def build_v2_vs_v2_1_prompt_diff() -> dict[str, str]:
    """Return unified diffs between frozen v2 (v5 live) and v2.1 across Stage 1, A2, and C."""
    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    sample_b = {
        "raw_22_top3": [{"label": "push-up", "score": 0.8}],
        "scope_decision": "SUPPORTED",
        "scope_predicted_label": "push-up",
        "raw_22_outside_3class_label": None,
    }
    v2_s1 = v5.build_v5_stage1_prompt()
    v21_s1 = build_v2_1_stage1_prompt()
    _, _, v2_a2, v2_c = v5.build_v5_stage2_parts(sample_s1, sample_b)
    _, _, v21_a2, v21_c = build_v2_1_stage2_parts(sample_s1, sample_b)

    return {
        "sharedRulesDiff": "\n".join(
            difflib.unified_diff(
                v5.build_v5_shared_rules().splitlines(),
                build_v2_1_shared_rules().splitlines(),
                fromfile="v2_shared_rules (frozen v5)",
                tofile="v2_1_shared_rules",
                lineterm="",
            )
        ),
        "stage1Diff": "\n".join(
            difflib.unified_diff(v2_s1.splitlines(), v21_s1.splitlines(), fromfile="v2_stage1", tofile="v2_1_stage1", lineterm="")
        ),
        "stage2A2Diff": "\n".join(
            difflib.unified_diff(v2_a2.splitlines(), v21_a2.splitlines(), fromfile="v2_a2", tofile="v2_1_a2", lineterm="")
        ),
        "stage2CDiff": "\n".join(
            difflib.unified_diff(v2_c.splitlines(), v21_c.splitlines(), fromfile="v2_c", tofile="v2_1_c", lineterm="")
        ),
    }


def _v2_1_worst_text_tokens_bound() -> int:
    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "static high plank or top pushup"}
    sample_b = {
        "raw_22_top3": [
            {"label": "russian twist", "score": 0.9123},
            {"label": "tricep dips", "score": 0.0456},
            {"label": "incline bench press", "score": 0.0111},
        ],
        "scope_decision": "OUT_OF_SCOPE",
        "scope_predicted_label": None,
        "raw_22_outside_3class_label": "russian twist",
    }
    _, _, _, prompt_c = build_v2_1_stage2_parts(sample_s1, sample_b)
    schema_text = json.dumps(v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False)
    total_chars = len(v5.PILOT_3CLASS_V5_SYSTEM_PROMPT) + len(prompt_c) + len(schema_text)
    return math.ceil(total_chars / 3.0) + 100


def estimate_v2_1_budget(
    *,
    n_cases: int = 134,
    width: int = 640,
    height: int = 640,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
    detail: Literal["low", "high"] = "high",
    max_completion_tokens: int = v5.PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
    retry_headroom_ratio: float = 0.15,
) -> dict[str, Any]:
    """Compute nominal (N..3N), capped worst-case (ceil(3N*1.15)), and 100%-retry USD budgets for v2.1."""
    img_tok = p3.compute_3class_model_image_tokens(width, height, model_id=model_id, detail=detail)
    worst_text_tok = _v2_1_worst_text_tokens_bound()
    worst_prompt_tok = img_tok + worst_text_tok
    nominal_text_tok = max(600, worst_text_tok - 150)

    worst_per_call_usd = p3.compute_3class_model_cost_usd(
        model_id=model_id, prompt_tokens=worst_prompt_tok, completion_tokens=max_completion_tokens
    )
    nominal_per_call_usd = p3.compute_3class_model_cost_usd(
        model_id=model_id, prompt_tokens=img_tok + nominal_text_tok, completion_tokens=150
    )

    nominal_min_calls = n_cases
    nominal_max_calls = n_cases * 3
    hard_req_cap = math.ceil(nominal_max_calls * (1.0 + retry_headroom_ratio))
    uncapped_100pct_retry_calls = nominal_max_calls * 2

    nominal_usd_min = round(nominal_min_calls * nominal_per_call_usd, 6)
    nominal_usd_max = round(nominal_max_calls * nominal_per_call_usd, 6)
    worst_at_cap_usd = round(hard_req_cap * worst_per_call_usd, 6)
    uncapped_retry_usd = round(uncapped_100pct_retry_calls * worst_per_call_usd, 6)
    recommended_cap_usd = round(math.ceil(worst_at_cap_usd * 4) / 4 + 0.25, 2)

    spec = p3.PILOT_3CLASS_MODEL_SPECS[p3._resolve_model_spec_key(model_id)]
    return {
        "model": model_id,
        "detail": detail,
        "imageResolution": f"{width}x{height}",
        "imageTokensPerCall": img_tok,
        "worstTextTokensBound": worst_text_tok,
        "worstPromptTokensPerCall": worst_prompt_tok,
        "maxCompletionTokens": max_completion_tokens,
        "pricingUsdPer1M": {
            "input": spec["input_usd_per_1m"],
            "cached_input": spec["cached_input_usd_per_1m"],
            "output": spec["output_usd_per_1m"],
        },
        "lifecycleNote": spec["lifecycle_note"],
        "nominalPerCallUsd": nominal_per_call_usd,
        "worstPerCallUsd": worst_per_call_usd,
        "nominalCallsMinConsensus100Pct": nominal_min_calls,
        "nominalCallsMaxDisagreement100Pct": nominal_max_calls,
        "hardRequestCapWithRetryHeadroom": hard_req_cap,
        "uncapped100PctRetryCalls": uncapped_100pct_retry_calls,
        "expectedNominalUsdRange": [nominal_usd_min, nominal_usd_max],
        "expectedLikelyUsdBasedOnV5RunCalls356": round(356 * nominal_per_call_usd, 6),
        "worstCaseAtHardRequestCapUsd": worst_at_cap_usd,
        "uncapped100PctRetryWorstUsd": uncapped_retry_usd,
        "recommendedStandaloneHardUsdCap": recommended_cap_usd,
    }


def _load_v5_baseline_outcomes(v5_live_dir: Path | None) -> tuple[list[str], dict[str, dict[str, str]]]:
    """Identify the 74 known TPs from saved v5 live run (fallback dynamically from v5-dev if dir omitted)."""
    if v5_live_dir is None or not (v5_live_dir / "arm-c-predictions.jsonl").is_file():
        return [], {}
    c_rows = {
        r["case_id"]: r
        for r in map(json.loads, (v5_live_dir / "arm-c-predictions.jsonl").read_text(encoding="utf-8").splitlines())
        if True
    }
    a_rows = {
        r["case_id"]: r
        for r in map(json.loads, (v5_live_dir / "arm-a-predictions.jsonl").read_text(encoding="utf-8").splitlines())
        if True
    }
    known_tp_74 = sorted(
        cid
        for cid, r in c_rows.items()
        if r.get("pilot_status") == "SUPPORTED" and r.get("decision") == "SUPPORTED" and r.get("predicted_label") == r.get("pilot_label")
    )
    outcomes = {
        cid: {
            "v5_A": f"{a_rows[cid]['decision']}:{a_rows[cid]['predicted_label']}",
            "v5_C": f"{r['decision']}:{r['predicted_label']}",
        }
        for cid, r in c_rows.items()
    }
    return known_tp_74, outcomes


def compute_v2_1_regression_cohorts(
    *,
    manifest_cases: list[dict[str, Any]],
    a_records: list[dict[str, Any]],
    a2_records: list[dict[str, Any]],
    c_records: list[dict[str, Any]],
    b_by_id: dict[str, dict[str, Any]],
    v5_live_dir: Path | None = DEFAULT_V5_LIVE_DIR,
) -> dict[str, Any]:
    """Compute targeted regression metrics over the 13 OOC FA, 12 TN side planks, 74 TP, 3 C-fixed, & c2cand-006."""
    by_arm = {
        "A": {r["case_id"]: r for r in a_records},
        "A2": {r["case_id"]: r for r in a2_records},
        "C": {r["case_id"]: r for r in c_records},
    }
    m_by_id = {c["case_id"]: c for c in manifest_cases}
    known_tp_74, v5_outcomes = _load_v5_baseline_outcomes(v5_live_dir)

    def _pass_subset(cids: tuple[str, ...] | list[str], arm_key: str, fn) -> dict[str, Any]:
        present = [cid for cid in cids if cid in by_arm[arm_key]]
        passed = [cid for cid in present if fn(m_by_id[cid], by_arm[arm_key][cid])]
        failed = [
            {"case_id": cid, "gt": m_by_id[cid]["pilot_label"], "got": f"{by_arm[arm_key][cid]['decision']}:{by_arm[arm_key][cid]['predicted_label']}"}
            for cid in present
            if cid not in passed
        ]
        return {"total": len(present), "passed": len(passed), "rate": round(len(passed) / len(present), 6) if present else None, "failedCases": failed}

    arm_cohorts: dict[str, Any] = {}
    for ak in ("A", "A2", "C"):
        arm_cohorts[ak] = {
            "cohort1a_sidePlankOocFa7Fixed": _pass_subset(V5_C_OOC_FA_SIDE_PLANK_7, ak, lambda _, r: r["decision"] == "OUT_OF_SCOPE"),
            "cohort1b_otherOocFa5Fixed": _pass_subset(V5_C_OOC_FA_OTHER_5, ak, lambda _, r: r["decision"] == "OUT_OF_SCOPE"),
            "cohort2_sidePlankTn12Retained": _pass_subset(V5_C_SIDE_PLANK_TN_12, ak, lambda _, r: r["decision"] == "OUT_OF_SCOPE"),
            "cohort3_knownTp74Retained": _pass_subset(
                known_tp_74, ak, lambda mc, r: r["decision"] == "SUPPORTED" and r["predicted_label"] == mc["pilot_label"]
            ),
            "cohort3a_forearmPlank18Retained": _pass_subset(
                [f"v4sp-plank-{i:03d}" for i in range(1, 19)], ak, lambda mc, r: r["decision"] == "SUPPORTED" and r["predicted_label"] == mc["pilot_label"]
            ),
            "cohort3b_watchBorderlinePlankSquatPushup": _pass_subset(
                V5_PLANK_SIDE_AND_FOREARM_WATCH + V5_SQUAT_PUSHUP_WATCH,
                ak,
                lambda mc, r: r["decision"] == "SUPPORTED" and r["predicted_label"] == mc["pilot_label"],
            ),
            "cohort4_cFixedOverA3Retained": _pass_subset(
                V5_C_FIXED_OVER_A_3, ak, lambda mc, r: r["decision"] == "SUPPORTED" and r["predicted_label"] == mc["pilot_label"]
            ),
        }

    # Isolated c2cand-006 orientation convention diagnostic (DO NOT alter GT)
    c006_diag: dict[str, Any] = {"presentInManifest": V5_C2CAND_006_CONVENTION_ID in m_by_id}
    if V5_C2CAND_006_CONVENTION_ID in m_by_id:
        mc006 = m_by_id[V5_C2CAND_006_CONVENTION_ID]
        b006 = b_by_id[V5_C2CAND_006_CONVENTION_ID]
        c006_diag.update(
            {
                "caseId": V5_C2CAND_006_CONVENTION_ID,
                "storedGroundTruthUnchanged": f"{mc006['pilot_status']}:{mc006['pilot_label']}",
                "conventionAmbiguityNote": (
                    "Unrotated 640x640 reads vertically inverted (v4 owner GT: OUT_OF_SCOPE:handstand); "
                    "rotated 90 deg CCW to upright Dreamstime watermark reads prone forearm plank. "
                    "Reported BOTH with GT unchanged and separately as convention watch."
                ),
                "priorV5Outcomes": v5_outcomes.get(V5_C2CAND_006_CONVENTION_ID),
                "armB": f"{b006.get('raw_22_top1_label')}:{b006.get('raw_22_top1_score')} -> scope={b006.get('scope_decision')}:{b006.get('scope_predicted_label')}",
                "v2_1Outcomes": {
                    ak: {
                        "decision": by_arm[ak][V5_C2CAND_006_CONVENTION_ID]["decision"],
                        "predicted_label": by_arm[ak][V5_C2CAND_006_CONVENTION_ID]["predicted_label"],
                        "observed_exercise": by_arm[ak][V5_C2CAND_006_CONVENTION_ID]["observed_exercise"],
                    }
                    for ak in ("A", "A2", "C")
                },
            }
        )

    return {
        "schemaVersion": "pilot-3class-v2_1-regression-cohorts-v1",
        "offlineRiskWarning": (
            "Any pre-run expectations for v2.1 are offline risk projections only, NOT verified live recognition results."
        ),
        "byArm": arm_cohorts,
        "c2cand006SeparateReport": c006_diag,
    }


def _parse_retry_after_seconds(headers: Any) -> float | None:
    """Parse Retry-After or retry-after-ms header into non-negative float seconds if numeric."""
    if headers is None:
        return None
    ms_val = headers.get("retry-after-ms")
    if ms_val is not None:
        try:
            return max(0.0, float(ms_val) / 1000.0)
        except (TypeError, ValueError):
            pass
    ra_val = headers.get("retry-after")
    if ra_val is not None:
        try:
            return max(0.0, float(ra_val))
        except (TypeError, ValueError):
            return None
    return None


def _compute_backoff_seconds(
    *,
    retry_index: int,
    retry_after_seconds: float | None,
    base_backoff_seconds: float,
    max_backoff_seconds: float,
) -> float:
    """Compute wait seconds; never truncates Retry-After above max_backoff_seconds."""
    capped_exp = min(
        float(max_backoff_seconds),
        max(0.0, float(base_backoff_seconds)) * (2 ** max(0, int(retry_index))),
    )
    if retry_after_seconds is not None:
        ra = float(retry_after_seconds)
        if ra > float(max_backoff_seconds):
            raise RetryAfterExceededError(
                f"Retry-After ({ra}s) exceeds max_backoff_seconds ({max_backoff_seconds}s); halting without early retry."
            )
        return round(max(capped_exp, ra), 3)
    return round(capped_exp, 3)


def _execute_v2_1_vision_call(
    *,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    prompt_text: str,
    image_bytes: bytes,
    max_completion_tokens: int = v5.PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
    timeout_seconds: float = 45.0,
    transport: Any | None = None,
    api_url: str = "https://api.openai.com/v1/chat/completions",
) -> dict[str, Any]:
    """Execute one vision call, capturing Retry-After/ratelimit headers and error body on non-200."""
    import httpx

    mime = bench.detect_image_mime(image_bytes)
    b64 = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": v5.PILOT_3CLASS_V5_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt_text},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}", "detail": image_detail}},
                ],
            },
        ],
        "response_format": {"type": "json_schema", "json_schema": v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA},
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
        retry_after_sec = _parse_retry_after_seconds(resp.headers)
        rl_headers = {
            k.lower(): v
            for k, v in resp.headers.items()
            if k.lower().startswith("x-ratelimit-") or k.lower() in ("retry-after", "retry-after-ms")
        }
        err_type = None
        err_code = None
        err_msg = None
        try:
            ebody = resp.json()
            eobj = ebody.get("error") if isinstance(ebody, dict) else None
            if isinstance(eobj, dict):
                err_type = str(eobj.get("type")) if eobj.get("type") else None
                err_code = str(eobj.get("code")) if eobj.get("code") else None
                err_msg = str(eobj.get("message"))[:300] if eobj.get("message") else None
        except ValueError:
            err_msg = (resp.text or "")[:300] or None

        is_quota_hard_stop = resp.status_code == 429 and (
            err_code == "insufficient_quota" or err_type == "insufficient_quota"
        )
        return {
            "http_status": resp.status_code,
            "terminal_status": "ERROR",
            "retryable": (not is_quota_hard_stop) and (resp.status_code == 429 or resp.status_code >= 500),
            "latency_ms": latency_ms,
            "openai_request_id": req_id,
            "retry_after_seconds": retry_after_sec,
            "rate_limit_headers": rl_headers,
            "error_type": err_type,
            "error_code": err_code,
            "error_message": err_msg,
            "error": f"http_{resp.status_code}" if not err_code else f"http_{resp.status_code}:{err_code}",
        }

    # Reuse identical 200-OK parsing & strict schema validation
    body = resp.json()
    resp_model = body.get("model")
    usage = body.get("usage") or {}
    in_tok = usage.get("prompt_tokens")
    out_tok = usage.get("completion_tokens")
    cached_tok = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0)
    ucost: float | str = "UNKNOWN"
    if isinstance(in_tok, int) and isinstance(out_tok, int):
        ucost = p3.compute_3class_model_cost_usd(
            model_id=model_id,
            prompt_tokens=in_tok,
            completion_tokens=out_tok,
            cached_tokens=int(cached_tok or 0),
        )

    base_meta = {
        "http_status": 200,
        "latency_ms": latency_ms,
        "input_tokens": in_tok if isinstance(in_tok, int) else "UNKNOWN",
        "cached_tokens": int(cached_tok or 0) if isinstance(in_tok, int) else "UNKNOWN",
        "output_tokens": out_tok if isinstance(out_tok, int) else "UNKNOWN",
        "usage_cost_usd": ucost,
        "response_model": resp_model,
        "openai_request_id": req_id,
    }
    msg = ((body.get("choices") or [{}])[0]).get("message") or {}
    if msg.get("refusal"):
        return {
            **base_meta,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": "model_refusal",
            "reasoning_brief": "",
            "top3": [],
            "error": "model_refusal",
            "retryable": False,
        }

    raw_content = (msg.get("content") or "").strip()
    try:
        parsed = json.loads(raw_content)
        decision = parsed["decision"]
        pred_lbl = parsed["predicted_label"]
        observed_ex = str(parsed.get("observed_exercise") or "").strip()
        reasoning_brief = str(parsed.get("reasoning_brief") or "").strip()
        ooc_detail = parsed.get("out_of_scope_detail")
        ask_reason = parsed.get("ask_reason")
        raw_top3 = parsed.get("top3") or []
    except (ValueError, KeyError, TypeError) as exc:
        return {
            **base_meta,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": "",
            "reasoning_brief": "",
            "top3": [],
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
            **base_meta,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "reasoning_brief": reasoning_brief,
            "top3": clean_top3,
            "error": f"invalid_decision:{decision!r}",
            "retryable": False,
        }
    if decision == "SUPPORTED" and pred_lbl not in p3.PILOT_3CLASS_LABELS:
        return {
            **base_meta,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "reasoning_brief": reasoning_brief,
            "top3": clean_top3,
            "error": f"supported_with_invalid_label:{pred_lbl!r}",
            "retryable": False,
        }
    if decision in ("OUT_OF_SCOPE", "ASK") and pred_lbl is not None:
        return {
            **base_meta,
            "terminal_status": "INVALID_OUTPUT",
            "decision": None,
            "predicted_label": None,
            "observed_exercise": observed_ex,
            "reasoning_brief": reasoning_brief,
            "top3": clean_top3,
            "error": f"non_supported_decision_with_non_null_label:{pred_lbl!r}",
            "retryable": False,
        }

    return {
        **base_meta,
        "terminal_status": "OK" if decision == "SUPPORTED" else "ABSTAIN",
        "decision": decision,
        "predicted_label": pred_lbl,
        "observed_exercise": observed_ex,
        "reasoning_brief": reasoning_brief,
        "out_of_scope_detail": str(ooc_detail).strip() if ooc_detail else None,
        "ask_reason": str(ask_reason).strip() if ask_reason else None,
        "top3": clean_top3,
        "error": None,
        "retryable": False,
    }


def run_v2_1_regression_experiment(
    *,
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
    v5_live_dir: Path | None = DEFAULT_V5_LIVE_DIR,
    out_dir: Path,
    run_id: str,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
    image_detail: Literal["low", "high"] = "high",
    max_requests: int = 463,
    max_budget_usd: float = 1.00,
    max_retries_per_step: int = 2,
    base_backoff_seconds: float = 1.0,
    max_backoff_seconds: float = 30.0,
    max_consecutive_429: int = 8,
    sleep_fn: Callable[[float], None] = time.sleep,
    expected_model_sha256: str = p3.DEFAULT_EXPECTED_MODEL_SHA256,
    d1_root: Path | None = c2c.DEFAULT_D1_ROOT,
    d2_root: Path | None = c2c.DEFAULT_D2_ROOT,
    external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    prev_coco_root: Path | None = c2c.DEFAULT_PREV_COCO_ROOT,
    ask_external_review_dir: Path | None = p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
    transport: Any | None = None,
    allow_live_api: bool = False,
    confirm_live_budget_approved: bool = False,
    api_key: str | None = None,
    resume: bool = True,
    max_completion_tokens: int = v5.PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
) -> dict[str, Any]:
    """Execute 4-arm A / B / A2 / C v2.1 prompt regression experiment keeping schema/model/routing identical."""
    v5._assert_v5_schema_valid()
    is_mock_transport = transport is not None
    if not is_mock_transport:
        if not (allow_live_api and confirm_live_budget_approved):
            raise bench.LiveApiDisabledError(
                "Live API is disabled by default. Live v2.1 execution requires BOTH allow_live_api=True AND confirm_live_budget_approved=True."
            )
        api_key = api_key or os.environ.get("OPENAI_API_KEY", "").strip()
        if not api_key:
            raise bench.LiveApiDisabledError("OPENAI_API_KEY is required when allow_live_api=True.")
    elif allow_live_api:
        raise bench.LiveApiDisabledError("Cannot mix MockTransport with allow_live_api=True.")

    m_path = manifest_path.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    manifest = json.loads(m_bytes.decode("utf-8"))
    if not str(manifest.get("manifestVersion", "")).startswith("3class-pilot"):
        raise ValueError(f"Expected 3class-pilot manifest, got {manifest.get('manifestVersion')!r}")
    cases = list(manifest.get("cases", []))
    if not cases:
        raise ValueError(f"Empty manifest: {m_path}")

    prompt_stage1 = build_v2_1_stage1_prompt()
    b_by_id, b_reused_meta = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=expected_model_sha256,
    )

    case_bytes: dict[str, bytes] = {}
    case_dims: dict[str, tuple[int, int]] = {}
    for c in cases:
        cid = str(c["case_id"])
        img_path = p3._resolve_case_disk_image_path(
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
    worst_text_tok = _v2_1_worst_text_tokens_bound()
    consecutive_429 = 0

    def _run_llm_step(
        c: dict[str, Any],
        step_key: Literal["stage1", "stage2_a2", "stage2_c"],
        prompt_text: str,
    ) -> dict[str, Any]:
        nonlocal consecutive_429
        cid = str(c["case_id"])
        v5._assert_v5_prompt_security(arm_step=step_key, prompt_text=prompt_text, case=c)
        raw_bytes = case_bytes[cid]
        w, h = case_dims[cid]
        img_tok = p3.compute_3class_model_image_tokens(w, h, model_id=model_id, detail=image_detail)
        reserve_usd = p3.compute_3class_model_cost_usd(
            model_id=model_id,
            prompt_tokens=img_tok + worst_text_tok,
            completion_tokens=max_completion_tokens,
        )

        existing = list(ledger.attempts_by_key.get((cid, step_key), []))
        step_done = bool(
            existing
            and existing[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT")
        )
        if not step_done:
            session_attempt = 0
            total_attempts_ever = len(existing)
            while session_attempt <= max_retries_per_step:
                if consecutive_429 >= max_consecutive_429:
                    raise ConsecutiveRateLimitError(
                        f"Circuit breaker tripped before {cid}:{step_key}: "
                        f"{consecutive_429} consecutive HTTP 429 responses (threshold={max_consecutive_429})."
                    )
                ledger.check_pre_call(reserve_usd=reserve_usd)
                res = _execute_v2_1_vision_call(
                    api_key=api_key or "mock-key",
                    model_id=model_id,
                    image_detail=image_detail,
                    prompt_text=prompt_text,
                    image_bytes=raw_bytes,
                    max_completion_tokens=max_completion_tokens,
                    transport=transport,
                )
                session_attempt += 1
                total_attempts_ever += 1
                uc_val = res.get("usage_cost_usd")
                cons_usd = float(uc_val) if isinstance(uc_val, (int, float)) else reserve_usd
                attempt_rec = {
                    "attempt_seq": ledger.total_requests + 1,
                    "case_id": cid,
                    "arm": step_key,
                    "attempt_num": total_attempts_ever,
                    "timestamp_utc": datetime.now(UTC).isoformat(),
                    "model_id": model_id if not is_mock_transport else f"mock-{model_id}",
                    "image_detail": image_detail,
                    "reserved_worst_usd": reserve_usd,
                    "conservative_charge_usd": cons_usd,
                    **res,
                }
                ledger.record_attempt(attempt_rec)
                existing.append(attempt_rec)

                http_st = res.get("http_status")
                if http_st == 429:
                    consecutive_429 += 1
                    if res.get("error_code") == "insufficient_quota" or res.get("error_type") == "insufficient_quota":
                        raise ConsecutiveRateLimitError(
                            f"OpenAI HTTP 429 insufficient_quota at {cid}:{step_key}; halting immediately."
                        )
                    ra_sec = res.get("retry_after_seconds")
                    if ra_sec is not None and float(ra_sec) > float(max_backoff_seconds):
                        raise RetryAfterExceededError(
                            f"Retry-After ({ra_sec}s) exceeds max_backoff_seconds ({max_backoff_seconds}s) "
                            f"at {cid}:{step_key}; ledger saved and halting without early retry."
                        )
                    if consecutive_429 >= max_consecutive_429:
                        raise ConsecutiveRateLimitError(
                            f"Circuit breaker tripped at {cid}:{step_key}: "
                            f"{consecutive_429} consecutive HTTP 429 responses (threshold={max_consecutive_429})."
                        )
                else:
                    consecutive_429 = 0

                if res.get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"):
                    break
                if not res.get("retryable", False) or session_attempt > max_retries_per_step:
                    break
                wait_s = _compute_backoff_seconds(
                    retry_index=session_attempt - 1,
                    retry_after_seconds=res.get("retry_after_seconds"),
                    base_backoff_seconds=base_backoff_seconds,
                    max_backoff_seconds=max_backoff_seconds,
                )
                if wait_s > 0.0:
                    sleep_fn(wait_s)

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
            "reasoning_brief": last.get("reasoning_brief"),
            "out_of_scope_detail": last.get("out_of_scope_detail"),
            "ask_reason": last.get("ask_reason"),
            "top3": last.get("top3", []),
            "error": last.get("error"),
            "executed_steps_latency_ms": total_step_ms,
            "cost_usd": step_cost,
        }

    stage1_records: list[dict[str, Any]] = []
    a_records: list[dict[str, Any]] = []
    a2_stage2_records: list[dict[str, Any]] = []
    a2_records: list[dict[str, Any]] = []
    c_stage2_records: list[dict[str, Any]] = []
    c_records: list[dict[str, Any]] = []
    routed_case_ids: set[str] = set()
    consensus_skipped = 0
    stage1_op_failed_skipped = 0

    for c in cases:
        cid = str(c["case_id"])
        b_rec = b_by_id[cid]
        s1_rec = _run_llm_step(c, "stage1", prompt_stage1)
        stage1_records.append(s1_rec)
        a_records.append({**s1_rec, "arm": "A", "sharedStage1Source": True})

        s1_valid_output = (
            s1_rec.get("terminal_status") in ("OK", "ABSTAIN")
            and s1_rec.get("decision") in ("SUPPORTED", "OUT_OF_SCOPE", "ASK")
        )
        if not s1_valid_output:
            stage1_op_failed_skipped += 1
            op_skip = {
                **s1_rec,
                "stage2_called": False,
                "reason_code": "STAGE1_OPERATIONAL_ERROR_SKIP_STAGE2",
                "executed_steps_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                "stage1_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                "stage2_latency_ms": 0.0,
                "prior_b_cpu_latency_ms": float(b_rec.get("latency_ms", 0.0)),
                "stage1_cost_usd": s1_rec["cost_usd"],
                "stage2_cost_usd": 0.0,
                "cost_usd": s1_rec["cost_usd"],
            }
            a2_records.append({**op_skip, "arm": "A2"})
            c_records.append({**op_skip, "arm": "C", "reconcile_called": False})
        elif v5.is_v5_consensus_skip(s1_rec, b_rec):
            consensus_skipped += 1
            base_skip = {
                **s1_rec,
                "stage2_called": False,
                "reason_code": "CONSENSUS_STAGE1_EQ_B_SKIP_STAGE2",
                "executed_steps_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                "stage1_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                "stage2_latency_ms": 0.0,
                "prior_b_cpu_latency_ms": float(b_rec.get("latency_ms", 0.0)),
                "stage1_cost_usd": s1_rec["cost_usd"],
                "stage2_cost_usd": 0.0,
                "cost_usd": s1_rec["cost_usd"],
            }
            a2_records.append({**base_skip, "arm": "A2"})
            c_records.append({**base_skip, "arm": "C", "reconcile_called": False})
        else:
            routed_case_ids.add(cid)
            p_a2, p_c = _assert_v2_1_stage2_parity(s1_rec, b_rec)
            a2_s2 = _run_llm_step(c, "stage2_a2", p_a2)
            a2_stage2_records.append(a2_s2)
            c_s2 = _run_llm_step(c, "stage2_c", p_c)
            c_stage2_records.append(c_s2)

            for arm_name, s2_rec, target_list, extra in (
                ("A2", a2_s2, a2_records, {"reason_code": "A2_STAGE2_BLIND_EXECUTED"}),
                ("C", c_s2, c_records, {"reconcile_called": True, "reason_code": "C_STAGE2_RECONCILE_EXECUTED"}),
            ):
                tot_ms = round(float(s1_rec["executed_steps_latency_ms"]) + float(s2_rec["executed_steps_latency_ms"]), 3)
                tot_cost: float | str = (
                    round(float(s1_rec["cost_usd"]) + float(s2_rec["cost_usd"]), 6)
                    if isinstance(s1_rec["cost_usd"], (int, float)) and isinstance(s2_rec["cost_usd"], (int, float))
                    else "UNKNOWN"
                )
                target_list.append(
                    {
                        **s2_rec,
                        "arm": arm_name,
                        "stage2_called": True,
                        **extra,
                        "executed_steps_latency_ms": tot_ms,
                        "stage1_latency_ms": float(s1_rec["executed_steps_latency_ms"]),
                        "stage2_latency_ms": float(s2_rec["executed_steps_latency_ms"]),
                        "prior_b_cpu_latency_ms": float(b_rec.get("latency_ms", 0.0)),
                        "stage1_cost_usd": s1_rec["cost_usd"],
                        "stage2_cost_usd": s2_rec["cost_usd"],
                        "cost_usd": tot_cost,
                    }
                )

    a_metrics = p3.compute_3class_baseline_metrics([p3._arm_record_to_eval_format(r) for r in a_records])
    b_metrics = p3.compute_3class_baseline_metrics([b_by_id[str(c["case_id"])] for c in cases])
    a2_metrics = p3.compute_3class_baseline_metrics([p3._arm_record_to_eval_format(r) for r in a2_records])
    c_metrics = p3.compute_3class_baseline_metrics([p3._arm_record_to_eval_format(r) for r in c_records])

    def _sum_costs(recs: list[dict[str, Any]]) -> float | str:
        vals = [r["cost_usd"] for r in recs]
        return round(sum(float(v) for v in vals), 6) if all(isinstance(v, (int, float)) for v in vals) else "UNKNOWN"

    s1_cost = _sum_costs(stage1_records)
    a2_s2_cost = _sum_costs(a2_stage2_records)
    c_s2_cost = _sum_costs(c_stage2_records)
    a2_total_cost = round(float(s1_cost) + float(a2_s2_cost), 6) if isinstance(s1_cost, (int, float)) and isinstance(a2_s2_cost, (int, float)) else "UNKNOWN"
    c_total_cost = round(float(s1_cost) + float(c_s2_cost), 6) if isinstance(s1_cost, (int, float)) and isinstance(c_s2_cost, (int, float)) else "UNKNOWN"

    paired_a2_vs_a = v5._compute_paired_comparison(
        "A", a_records, "A2", a2_records,
        left_metrics=a_metrics, right_metrics=a2_metrics,
        left_total_cost=s1_cost, right_total_cost=a2_total_cost,
        subset_case_ids=routed_case_ids,
    )
    paired_c_vs_a = v5._compute_paired_comparison(
        "A", a_records, "C", c_records,
        left_metrics=a_metrics, right_metrics=c_metrics,
        left_total_cost=s1_cost, right_total_cost=c_total_cost,
        subset_case_ids=routed_case_ids,
    )
    paired_c_vs_a2 = v5._compute_paired_comparison(
        "A2", a2_records, "C", c_records,
        left_metrics=a2_metrics, right_metrics=c_metrics,
        left_total_cost=a2_total_cost, right_total_cost=c_total_cost,
        subset_case_ids=routed_case_ids,
    )

    cohorts = compute_v2_1_regression_cohorts(
        manifest_cases=cases,
        a_records=a_records,
        a2_records=a2_records,
        c_records=c_records,
        b_by_id=b_by_id,
        v5_live_dir=v5_live_dir,
    )

    s1_att = sum(r["attempts_count"] for r in stage1_records)
    a2_att = sum(r["attempts_count"] for r in a2_stage2_records)
    c_att = sum(r["attempts_count"] for r in c_stage2_records)
    ask_in_manifest = sum(1 for c in cases if c.get("pilot_status") == "ASK")

    summary_obj: dict[str, Any] = {
        "schemaVersion": PILOT_3CLASS_V2_1_SCHEMA_VERSION,
        "runMetadata": {
            "runId": run_id,
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "executionMode": "OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY" if is_mock_transport else "LIVE_API",
            "paidApiCalled": not is_mock_transport,
            "manifestFile": m_path.name,
            "manifestSha256": m_sha,
            "taxonomyVersion": v5.PILOT_3CLASS_V5_TAXONOMY_VERSION,
            "promptVersion": PILOT_3CLASS_V2_1_PROMPT_VERSION,
            "responseSchemaName": v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"],
            "modelId": model_id,
            "imageDetail": image_detail,
            "maxRequestsCap": max_requests,
            "maxBudgetUsdCap": max_budget_usd,
            "maxRetriesPerStep": max_retries_per_step,
            "totalCases": len(cases),
            "askTotal": ask_in_manifest,
            "askEvaluationStatus": "INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION",
            "reusedArmB": b_reused_meta,
        },
        "routingAndCalls": {
            "stage1CallsSharedAsArmA": len(stage1_records),
            "armBLlmCalls": 0,
            "stage1OperationalErrorSkippedStage2Count": stage1_op_failed_skipped,
            "sharedConsensusSkippedCount": consensus_skipped,
            "sharedRoutedNonConsensusCount": len(routed_case_ids),
            "armA2Stage2Calls": len(a2_stage2_records),
            "armCStage2Calls": len(c_stage2_records),
            "totalExperimentUniqueSteps": len(stage1_records) + len(a2_stage2_records) + len(c_stage2_records),
            "attemptsInclRetriesByStep": {"stage1": s1_att, "stage2_a2": a2_att, "stage2_c": c_att},
            "ledgerTotalRequestsMade": ledger.total_requests,
        },
        "costAccountingUsd": {
            "armA_stage1CostUsd": s1_cost,
            "armB_costUsd": 0.0,
            "armA2_stage2IncrementalCostUsd": a2_s2_cost,
            "armA2_totalCostUsd": a2_total_cost,
            "armC_stage2IncrementalCostUsd": c_s2_cost,
            "armC_totalCostUsd": c_total_cost,
            "totalExperimentLedgerUsageCostUsd": round(ledger.measured_usage_cost_usd, 6),
            "totalExperimentConservativeUsd": round(ledger.conservative_spent_usd, 6),
            "unknownCostAttempts": ledger.unknown_cost_attempts,
        },
        "latencyAccountingMs": {
            "armA_stage1": v5._lat_stats([float(r["executed_steps_latency_ms"]) for r in a_records]),
            "armA2_stage2IncrementalExecutedOnly": v5._lat_stats([float(r["stage2_latency_ms"]) for r in a2_records if r["stage2_called"]]),
            "armA2_endToEndExecuted": v5._lat_stats([float(r["executed_steps_latency_ms"]) for r in a2_records]),
            "armC_stage2IncrementalExecutedOnly": v5._lat_stats([float(r["stage2_latency_ms"]) for r in c_records if r["stage2_called"]]),
            "armC_endToEndExecuted": v5._lat_stats([float(r["executed_steps_latency_ms"]) for r in c_records]),
            "armB_priorOfflineCpuReferenceOnly": v5._lat_stats([float(b_by_id[str(c["case_id"])].get("latency_ms", 0.0)) for c in cases]),
        },
        "arms": {"A": a_metrics, "B": b_metrics, "A2": a2_metrics, "C": c_metrics},
        "pairedComparisons": {"A2_vs_A": paired_a2_vs_a, "C_vs_A": paired_c_vs_a, "C_vs_A2_isolatedEffectOfB": paired_c_vs_a2},
        "regressionCohorts": cohorts,
        "warnings": [
            f"askTotal = {ask_in_manifest} (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.",
            "c2cand-006 GT remains OUT_OF_SCOPE:handstand per v4 owner review (90-deg rotated forearm plank if aligned to Dreamstime watermark) and is reported separately.",
            f"DEV_ONLY ({len(cases)} {manifest.get('manifestVersion')} images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.",
        ],
    }

    for fname, recs in (
        ("arm-a-predictions.jsonl", a_records),
        ("arm-a2-predictions.jsonl", a2_records),
        ("arm-c-predictions.jsonl", c_records),
    ):
        (out_dir / fname).write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in recs) + "\n", encoding="utf-8")
    bench._atomic_write_json(out_dir / "summary.json", summary_obj)
    bench._atomic_write_text(out_dir / "report.md", _render_v2_1_report_md(summary_obj))
    return summary_obj


def _render_v2_1_report_md(summary_obj: dict[str, Any]) -> str:
    base_md = v5._render_aba2c_report_md(summary_obj)
    rc = summary_obj["regressionCohorts"]
    c_coh = rc["byArm"]["C"]
    c006 = rc["c2cand006SeparateReport"]
    lines = [
        base_md.rstrip(),
        "",
        "## 4. Cohort Hồi Quy Trọng Điểm (`Nhánh C` — 13 OOC FA / 12 TN side_plank / 74 TP / 3 C-fixed)",
        "",
        "| Cohort | Kết quả (`Nhánh C`) | Ghi chú |",
        "|---|---:|---|",
        f"| 7 `side_plank` FA cũ được sửa thành `OUT_OF_SCOPE` | **{c_coh['cohort1a_sidePlankOocFa7Fixed']['passed']}/{c_coh['cohort1a_sidePlankOocFa7Fixed']['total']}** | c2cand-008, p3dev-sp-003/006/008/009/013/015 |",
        f"| 5 OOC FA khác (`050,055,062,063,064`) sửa thành `OUT_OF_SCOPE` | **{c_coh['cohort1b_otherOocFa5Fixed']['passed']}/{c_coh['cohort1b_otherOocFa5Fixed']['total']}** | crunches/jumping_jacks/lunge |",
        f"| 12 `side_plank` TN cũ giữ nguyên `OUT_OF_SCOPE` | **{c_coh['cohort2_sidePlankTn12Retained']['passed']}/{c_coh['cohort2_sidePlankTn12Retained']['total']}** | Không hồi quy các ca đã từ chối đúng |",
        f"| 74 `SUPPORTED` TP cũ giữ nguyên đúng | **{c_coh['cohort3_knownTp74Retained']['passed']}/{c_coh['cohort3_knownTp74Retained']['total']}** | gồm `18/18` forearm plank ({c_coh['cohort3a_forearmPlank18Retained']['passed']}/{c_coh['cohort3a_forearmPlank18Retained']['total']}) |",
        f"| 3 ca `C` sửa đúng so với `A` (`021, 028`, `p3ask-017`) | **{c_coh['cohort4_cFixedOverA3Retained']['passed']}/{c_coh['cohort4_cFixedOverA3Retained']['total']}** | Push-up fixes retained |",
        "",
        "### Báo cáo riêng `c2cand-006` (Xung đột quy ước xoay khung)",
        "",
    ]
    if c006.get("presentInManifest"):
        v21c = c006["v2_1Outcomes"]["C"]
        lines.extend(
            [
                f"- **GT giữ nguyên trong manifest `v5-dev`:** `{c006['storedGroundTruthUnchanged']}`.",
                f"- **Ghi chú quy ước:** {c006['conventionAmbiguityNote']}",
                f"- **Kết quả `v2.1` (`Nhánh C`):** `{v21c['decision']}:{v21c['predicted_label']}` (obs: `{v21c['observed_exercise']}`).",
            ]
        )
    return "\n".join(lines) + "\n"


def freeze_v2_1_config(
    *,
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
    out_dir: Path = DEFAULT_V2_1_FROZEN_DIR,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Freeze prompt v2.1 separately (keeping schema/model/routing & frozen v5 hashes intact)."""
    v5._assert_v5_schema_valid()
    m_path = manifest_path.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    manifest = json.loads(m_bytes.decode("utf-8"))
    cases = list(manifest.get("cases", []))

    b_by_id, b_reused_meta = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )

    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    sample_b = b_by_id[str(cases[0]["case_id"])]
    p_stage1 = build_v2_1_stage1_prompt()
    p_a2_tpl, p_c_tpl = _assert_v2_1_stage2_parity(sample_s1, sample_b)
    v5._assert_v5_prompt_security(arm_step="stage1", prompt_text=p_stage1, case={"case_id": "__TPL__"})
    v5._assert_v5_prompt_security(arm_step="stage2_a2", prompt_text=p_a2_tpl, case={"case_id": "__TPL__"})
    v5._assert_v5_prompt_security(arm_step="stage2_c", prompt_text=p_c_tpl, case={"case_id": "__TPL__"})

    for c in cases:
        img_p = p3._resolve_case_disk_image_path(
            c,
            d1_root=c2c.DEFAULT_D1_ROOT,
            d2_root=c2c.DEFAULT_D2_ROOT,
            external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
            prev_coco_root=c2c.DEFAULT_PREV_COCO_ROOT,
            ask_external_review_dir=p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
        )
        assert img_p is not None and img_p.is_file(), f"Missing disk image {c['case_id']}"
        assert bench.sha256_hex(img_p.read_bytes()) == str(c["image_sha256"]).lower()

    budget = estimate_v2_1_budget(n_cases=len(cases), width=640, height=640, model_id=model_id, detail="high")
    runner_path = Path(__file__).resolve()
    schema_bytes = json.dumps(v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()
    sys_bytes = v5.PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")
    rules_bytes = build_v2_1_shared_rules().encode("utf-8")

    # Verify schema, systemPrompt, manifest, and B predictions are byte-identical to frozen v5!
    v5_frozen_cfg = json.loads((v5.DEFAULT_V5_FROZEN_DIR / "frozen-runner-config.json").read_text(encoding="utf-8"))
    v5_fh = v5_frozen_cfg["frozenHashes"]
    assert bench.sha256_hex(schema_bytes) == v5_fh["responseSchemaSha256"], "Schema must stay identical to v5!"
    assert bench.sha256_hex(sys_bytes) == v5_fh["systemPromptSha256"], "System prompt must stay identical to v5!"
    assert m_sha == v5_fh["manifestSha256"], "Manifest must stay identical to v5!"

    frozen_hashes = {
        "runnerScript": str(runner_path.relative_to(REPO_ROOT)).replace("\\", "/"),
        "runnerScriptSha256": bench.sha256_hex(runner_path.read_bytes()),
        "promptVersion": PILOT_3CLASS_V2_1_PROMPT_VERSION,
        "manifestFile": m_path.name,
        "manifestVersion": manifest.get("manifestVersion"),
        "manifestSha256": m_sha,
        "taxonomyVersion": v5.PILOT_3CLASS_V5_TAXONOMY_VERSION,
        "sharedRulesSha256": bench.sha256_hex(rules_bytes),
        "systemPromptSha256": bench.sha256_hex(sys_bytes),
        "stage1PromptSha256": bench.sha256_hex(p_stage1.encode("utf-8")),
        "stage2A2TemplateSha256": bench.sha256_hex(p_a2_tpl.encode("utf-8")),
        "stage2CTemplateSha256": bench.sha256_hex(p_c_tpl.encode("utf-8")),
        "responseSchemaName": v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"],
        "responseSchemaSha256": bench.sha256_hex(schema_bytes),
        "bSummarySha256": b_reused_meta["bSummarySha256"],
        "bPredictionsSha256": b_reused_meta["bPredictionsSha256"],
        "bModelSha256": b_reused_meta["bModelSha256"],
        "v5BaselineFrozenCompositeSha256": v5_fh["runnerConfigCompositeSha256"],
    }
    composite_sha = bench.sha256_hex(json.dumps(frozen_hashes, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    frozen_hashes["runnerConfigCompositeSha256"] = composite_sha

    diffs = build_v2_vs_v2_1_prompt_diff()
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_text(
        out_dir / "prompt-diff-v2-vs-v2_1.md",
        "\n".join(
            [
                "# Prompt Diff `v2` (Frozen v5) vs `v2.1` (Offline Regression Draft)",
                "",
                "## Shared Rules Unified Diff",
                "```diff",
                diffs["sharedRulesDiff"],
                "```",
                "",
                "## Stage-2 (`A2` & `C`) Instruction Unified Diff",
                "```diff",
                diffs["stage2CDiff"],
                "```",
                "",
            ]
        ),
    )

    preflight_cmd = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py preflight "
        f"--frozen-config {out_dir.relative_to(REPO_ROOT)}\\frozen-runner-config.json"
    )
    live_cmd_template = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py live "
        f"--run-id live-aba2c-v2_1-gpt41mini-YYYYMMDD --model {model_id} --detail high "
        f"--max-requests {budget['hardRequestCapWithRetryHeadroom']} "
        f"--max-budget-usd {budget['recommendedStandaloneHardUsdCap']:.2f} "
        f"--out-dir reports\\evaluation\\exercise-image\\pilot-3class-20261202\\live-aba2c-v2_1-gpt41mini-YYYYMMDD "
        f"--execute-live --confirm-live-budget-approved"
    )

    freeze_obj = {
        "schemaVersion": "pilot-3class-aba2c-v2_1-frozen-config-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionEnabled": False,
        "paidApiCalled": False,
        "isolatedVariable": "USER_PROMPT_ONLY (v2 -> v2.1; schema, systemPrompt, model, detail, routing, manifest v5, and CPU B replay identical to frozen v5)",
        "offlineRiskWarning": "Any expected improvement or low-risk projection is an offline hypothesis only, NOT verified recognition evidence.",
        "pinnedModel": model_id,
        "imageDetail": "high",
        "frozenHashes": frozen_hashes,
        "budgetEstimate": budget,
        "commands": {"preflightCommand": preflight_cmd, "liveCommandTemplateNotAuthorizedYet": live_cmd_template},
    }
    bench._atomic_write_json(out_dir / "frozen-runner-config.json", freeze_obj)
    bench._atomic_write_text(
        out_dir / "frozen-runner-config.md",
        "\n".join(
            [
                "# Freeze Config `prompt v2.1` — Hồi Quy Offline `A / B / A2 / C` (`N = 134`, Chưa Chạy Live)",
                "",
                f"> **Composite Hash (`v2.1`):** `{composite_sha}` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**",
                f"> **Giữ nguyên hoàn toàn từ `v5`:** schema `{v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA['name']}` (`{v5_fh['responseSchemaSha256'][:12]}...`), system prompt (`{v5_fh['systemPromptSha256'][:12]}...`), model `{model_id}` (`detail=high`), routing (`Stage1.SUPPORTED == B.SUPPORTED`), manifest `v5-dev` (`134` ảnh) và CPU `B` (`a5c8f2df...`). Chỉ thay đổi user prompt `v2 -> v2.1` ([prompt-diff-v2-vs-v2_1.md](./prompt-diff-v2-vs-v2_1.md)).",
                "> **Cảnh báo bắt buộc:** Mọi dự đoán tác dụng/rủi ro hồi quy trên tập dev hiện tại chỉ là **dự đoán offline**, **chưa phải kết quả nhận diện đã kiểm chứng**; `askTotal = 1` (chưa đánh giá được `ASK`); `c2cand-006` giữ nguyên GT `OUT_OF_SCOPE:handstand` và báo riêng chờ xác nhận quy ước xoay ảnh.",
                "",
                "## 1. Hashes đóng băng `v2.1`",
                "",
                "| Thành phần | SHA-256 / Giá trị |",
                "|---|---|",
                *[f"| `{k}` | `{v}` |" for k, v in frozen_hashes.items()],
                "",
                f"## 2. Dự Toán Ngân Sách & Cap Đề Xuất (`{model_id}`, `N = 134`, `detail = high`)",
                "",
                f"- **Calls danh nghĩa (`Stage 1 + A2 + C`):** `{budget['nominalCallsMinConsensus100Pct']}..{budget['nominalCallsMaxDisagreement100Pct']}` calls (theo `v5` thực tế `356` calls ~ `${budget['expectedLikelyUsdBasedOnV5RunCalls356']:.4f}`; biên danh nghĩa `${budget['expectedNominalUsdRange'][0]:.4f}` – `${budget['expectedNominalUsdRange'][1]:.4f}`).",
                f"- **Worst-case per call (`{budget['worstPromptTokensPerCall']}` prompt tok incl `648` img tok + `300` out):** `${budget['worstPerCallUsd']:.6f}`.",
                f"- **Request cap đề xuất (+15% retry headroom):** **`{budget['hardRequestCapWithRetryHeadroom']}`** requests (`worstAtCap = ${budget['worstCaseAtHardRequestCapUsd']:.4f}`, uncapped 100% retry `804` req = `${budget['uncapped100PctRetryWorstUsd']:.4f}`).",
                f"- **Hard USD cap đề xuất (standalone):** **`${budget['recommendedStandaloneHardUsdCap']:.2f}`**.",
                "",
                "## 3. Lệnh Preflight & Mẫu Lệnh Live (Chờ phê duyệt)",
                "",
                "```powershell",
                preflight_cmd,
                "```",
                "",
                "```powershell",
                live_cmd_template,
                "```",
                "",
            ]
        ),
    )
    return freeze_obj


def run_v2_1_preflight(
    *,
    frozen_config_path: Path = DEFAULT_V2_1_FROZEN_DIR / "frozen-runner-config.json",
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
) -> dict[str, Any]:
    """Zero-cost preflight validating v2.1 frozen hashes, unchanged schema/system/model/B, & 134 disk images."""
    fcfg = json.loads(frozen_config_path.resolve().read_bytes().decode("utf-8"))
    fh = fcfg["frozenHashes"]
    m_sha = bench.sha256_hex(manifest_path.resolve().read_bytes())
    assert m_sha == fh["manifestSha256"], "manifestSha256 drift"
    assert bench.sha256_hex(Path(__file__).resolve().read_bytes()) == fh["runnerScriptSha256"], "runnerScriptSha256 drift"
    schema_sha = bench.sha256_hex(json.dumps(v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    assert schema_sha == fh["responseSchemaSha256"], "schema must remain identical"
    assert bench.sha256_hex(v5.PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")) == fh["systemPromptSha256"], "systemPrompt must remain identical"
    assert bench.sha256_hex(build_v2_1_shared_rules().encode("utf-8")) == fh["sharedRulesSha256"]
    assert bench.sha256_hex(build_v2_1_stage1_prompt().encode("utf-8")) == fh["stage1PromptSha256"]

    cases = list(json.loads(manifest_path.resolve().read_bytes().decode("utf-8")).get("cases", []))
    b_by_id, b_meta = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )
    assert b_meta["bPredictionsSha256"] == fh["bPredictionsSha256"]
    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    p_a2, p_c = _assert_v2_1_stage2_parity(sample_s1, b_by_id[str(cases[0]["case_id"])])
    assert bench.sha256_hex(p_a2.encode("utf-8")) == fh["stage2A2TemplateSha256"]
    assert bench.sha256_hex(p_c.encode("utf-8")) == fh["stage2CTemplateSha256"]

    for c in cases:
        img_p = p3._resolve_case_disk_image_path(
            c, d1_root=c2c.DEFAULT_D1_ROOT, d2_root=c2c.DEFAULT_D2_ROOT,
            external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
            prev_coco_root=c2c.DEFAULT_PREV_COCO_ROOT,
            ask_external_review_dir=p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
        )
        assert img_p is not None and img_p.is_file()
        assert bench.sha256_hex(img_p.read_bytes()) == str(c["image_sha256"]).lower()

    return {
        "preflightPassed": True,
        "verifiedCases": len(cases),
        "runnerConfigCompositeSha256": fh["runnerConfigCompositeSha256"],
        "v5BaselineFrozenCompositeSha256": fh["v5BaselineFrozenCompositeSha256"],
        "paidApiCalled": False,
    }


def compute_v2_1_resume_plan(
    *,
    run_dir: Path = DEFAULT_V2_1_LIVE_DIR,
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
    detail: Literal["low", "high"] = "high",
    retry_headroom_ratio: float = 0.15,
) -> dict[str, Any]:
    """Read existing budget ledger & attempts read-only and compute exact remaining steps & caps."""
    rdir = run_dir.resolve()
    m_path = manifest_path.resolve()
    m_bytes = m_path.read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    cases = list(json.loads(m_bytes.decode("utf-8")).get("cases", []))

    b_by_id, _ = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )

    state = json.loads((rdir / "budget-state.json").read_text(encoding="utf-8"))
    att = [json.loads(ln) for ln in (rdir / "attempts.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
    by_key: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for rec in att:
        by_key.setdefault((str(rec["case_id"]), str(rec["arm"])), []).append(rec)

    def _is_done(cid: str, step: str) -> bool:
        recs = by_key.get((cid, step), [])
        return bool(recs and recs[-1].get("terminal_status") in ("OK", "ABSTAIN", "INVALID_OUTPUT"))

    completed_cases: list[str] = []
    completed_consensus = 0
    partial_cases_with_error: list[str] = []
    unstarted_cases: list[str] = []
    remaining_steps_min = 0
    remaining_steps_max = 0

    for c in cases:
        cid = str(c["case_id"])
        has_any = any((cid, st) in by_key for st in ("stage1", "stage2_a2", "stage2_c"))
        s1_done = _is_done(cid, "stage1")
        if s1_done:
            s1_rec = by_key[(cid, "stage1")][-1]
            if v5.is_v5_consensus_skip(s1_rec, b_by_id[cid]):
                completed_cases.append(cid)
                completed_consensus += 1
                continue
            a2_done = _is_done(cid, "stage2_a2")
            c_done = _is_done(cid, "stage2_c")
            if a2_done and c_done:
                completed_cases.append(cid)
                continue
            if not a2_done:
                remaining_steps_min += 1
                remaining_steps_max += 1
            if not c_done:
                remaining_steps_min += 1
                remaining_steps_max += 1
            partial_cases_with_error.append(cid)
        else:
            remaining_steps_min += 1  # Stage 1 at minimum (if it matches B consensus)
            remaining_steps_max += 3  # Stage 1 + A2 + C if non-consensus
            if has_any:
                partial_cases_with_error.append(cid)
            else:
                unstarted_cases.append(cid)

    budget_unit = estimate_v2_1_budget(n_cases=len(cases), model_id=model_id, detail=detail)
    worst_per_call = float(budget_unit["worstPerCallUsd"])
    nom_per_call = float(budget_unit["nominalPerCallUsd"])

    rem_cap_with_headroom = math.ceil(remaining_steps_max * (1.0 + retry_headroom_ratio))
    prior_reqs = int(state["totalRequestsMade"])
    prior_measured_usd = float(state["measuredUsageCostUsd"])
    prior_conservative_usd = float(state["conservativeSpentOrReservedUsd"])

    likely_rem_calls = remaining_steps_min if remaining_steps_min == remaining_steps_max else round(
        len(cases) * 0.0 + (len(partial_cases_with_error) + len(unstarted_cases)) * (1 + 2 * 0.85)
    )
    cum_max_reqs = prior_reqs + rem_cap_with_headroom
    worst_rem_usd = round(rem_cap_with_headroom * worst_per_call, 6)
    cum_conservative_cap = round(math.ceil((prior_conservative_usd + worst_rem_usd) * 4) / 4, 2)

    return {
        "schemaVersion": "pilot-3class-v2_1-resume-plan-v1",
        "readOnlyAuditOfDir": str(rdir.relative_to(REPO_ROOT)).replace("\\", "/"),
        "priorLedgerPreservedUntouched": {
            "totalRequestsMade": prior_reqs,
            "completedPairsCount": int(state["completedPairsCount"]),
            "measuredUsageCostUsd": prior_measured_usd,
            "conservativeSpentOrReservedUsd": prior_conservative_usd,
            "prior429UnknownCostAttempts": sum(1 for r in att if r.get("http_status") == 429),
        },
        "caseBreakdown": {
            "totalCases": len(cases),
            "completedCasesCount": len(completed_cases),
            "completedConsensusSkipCount": completed_consensus,
            "remainingCasesCount": len(partial_cases_with_error) + len(unstarted_cases),
            "partialWithPrior429Count": len(partial_cases_with_error),
            "unstartedCount": len(unstarted_cases),
        },
        "remainingCallsEstimate": {
            "remainingNominalCallsMin": remaining_steps_min,
            "remainingNominalCallsMax": remaining_steps_max,
            "likelyRemainingCallsAt85PctDisagreement": likely_rem_calls,
            "additionalRequestCapWith15PctHeadroom": rem_cap_with_headroom,
            "proposedCumulativeMaxRequests": cum_max_reqs,
        },
        "remainingBudgetEstimateUsd": {
            "note": (
                "Dollar figures below are planning ESTIMATES under fixed assumptions (worstPromptTok=2771, maxCompletion=300), "
                "NOT guaranteed OpenAI spend ceilings. Enforced hard caps are ONLY: +297 additional requests (760 cumulative max_requests) "
                "and $1.25 cumulative conservative ledger cap (retaining $0.660663 prior conservative balance incl $0.528804 from 333 prior 429s)."
            ),
            "nominalPerCallEstimateUsd": nom_per_call,
            "worstPerCallEstimateUsd": worst_per_call,
            "estimatedAdditionalRealUsdRange": [
                round(remaining_steps_min * nom_per_call, 6),
                round(remaining_steps_max * nom_per_call, 6),
            ],
            "estimatedAdditionalUsdAtPlus297AssumedWorstPerCall": worst_rem_usd,
            "estimatedTotalRealUsdRangeAfterResume": [
                round(prior_measured_usd + remaining_steps_min * nom_per_call, 6),
                round(prior_measured_usd + remaining_steps_max * nom_per_call, 6),
            ],
            "estimatedTotalRealUsdAtPlus297AssumedWorstPerCall": round(prior_measured_usd + worst_rem_usd, 6),
            "requiredConservativeLedgerFloorUsdAtPlus297": round(prior_conservative_usd + worst_rem_usd, 6),
        },
        "enforcedHardCaps": {
            "additionalRequestsAllowed": rem_cap_with_headroom,
            "cumulativeMaxRequestsCap": cum_max_reqs,
            "cumulativeLedgerMaxBudgetUsdCap": cum_conservative_cap,
            "priorLedgerConservativeBalanceRetainedUsd": prior_conservative_usd,
        },
    }


def freeze_v2_1_exec_v2_config(
    *,
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
    prior_prompt_freeze_path: Path = DEFAULT_V2_1_FROZEN_DIR / "frozen-runner-config.json",
    resume_run_dir: Path = DEFAULT_V2_1_LIVE_DIR,
    out_dir: Path = DEFAULT_V2_1_EXEC_V2_FROZEN_DIR,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Freeze execution-mechanism update separately, proving prompt/schema/model/routing/manifest/B unchanged."""
    prior_cfg = json.loads(prior_prompt_freeze_path.resolve().read_bytes().decode("utf-8"))
    pfh = prior_cfg["frozenHashes"]

    m_sha = bench.sha256_hex(manifest_path.resolve().read_bytes())
    assert m_sha == pfh["manifestSha256"], "manifest must remain unchanged"
    schema_sha = bench.sha256_hex(json.dumps(v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    assert schema_sha == pfh["responseSchemaSha256"], "schema must remain unchanged"
    assert bench.sha256_hex(v5.PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")) == pfh["systemPromptSha256"]
    assert bench.sha256_hex(build_v2_1_shared_rules().encode("utf-8")) == pfh["sharedRulesSha256"]
    assert bench.sha256_hex(build_v2_1_stage1_prompt().encode("utf-8")) == pfh["stage1PromptSha256"]

    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    cases = list(json.loads(manifest_path.resolve().read_bytes().decode("utf-8")).get("cases", []))
    b_by_id, b_meta = p3._verify_and_load_reused_b_records(
        cases=cases, manifest_sha256=m_sha, b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path, expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )
    p_a2, p_c = _assert_v2_1_stage2_parity(sample_s1, b_by_id[str(cases[0]["case_id"])])
    assert bench.sha256_hex(p_a2.encode("utf-8")) == pfh["stage2A2TemplateSha256"]
    assert bench.sha256_hex(p_c.encode("utf-8")) == pfh["stage2CTemplateSha256"]
    assert b_meta["bPredictionsSha256"] == pfh["bPredictionsSha256"]

    resume_plan = compute_v2_1_resume_plan(
        run_dir=resume_run_dir, manifest_path=manifest_path,
        b_summary_path=b_summary_path, b_predictions_path=b_predictions_path,
        model_id=model_id, detail="high",
    )

    runner_path = Path(__file__).resolve()
    exec_policy = {
        "maxRetriesPerStep": 2,
        "baseBackoffSeconds": 1.0,
        "maxBackoffSeconds": 30.0,
        "honorsRetryAfterHeader": True,
        "haltsWithoutTruncationIfRetryAfterExceedsMaxBackoff": True,
        "maxConsecutive429CircuitBreaker": 8,
        "captures429HeadersAndBody": True,
        "skipsStage2WhenStage1OperationalError": True,
        "distinguishesOperationalErrorFromValidAskAndOoc": True,
        "resumeTreats429AndErrorAsIncomplete": True,
        "preservesPriorLedgerWithoutResetting": True,
    }
    exec_policy_sha = bench.sha256_hex(json.dumps(exec_policy, sort_keys=True).encode("utf-8"))

    frozen_hashes = {
        **{k: v for k, v in pfh.items() if k != "runnerConfigCompositeSha256"},
        "priorPromptV2_1FreezeCompositeSha256": pfh["runnerConfigCompositeSha256"],
        "runnerScriptSha256": bench.sha256_hex(runner_path.read_bytes()),
        "executionPolicySha256": exec_policy_sha,
    }
    composite_sha = bench.sha256_hex(json.dumps(frozen_hashes, sort_keys=True, ensure_ascii=False).encode("utf-8"))
    frozen_hashes["runnerConfigCompositeSha256"] = composite_sha

    cum_reqs = resume_plan["enforcedHardCaps"]["cumulativeMaxRequestsCap"]
    cum_usd = resume_plan["enforcedHardCaps"]["cumulativeLedgerMaxBudgetUsdCap"]
    preflight_cmd = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py preflight "
        f"--frozen-config {out_dir.resolve().relative_to(REPO_ROOT)}\\frozen-runner-config.json"
    )
    live_resume_tpl = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_v2_1_exp.py live "
        f"--run-id live-aba2c-v2_1-gpt41mini-20261202 "
        f"--frozen-config {out_dir.resolve().relative_to(REPO_ROOT)}\\frozen-runner-config.json "
        f"--model {model_id} --detail high "
        f"--max-requests {cum_reqs} --max-budget-usd {cum_usd:.2f} "
        f"--out-dir {resume_run_dir.resolve().relative_to(REPO_ROOT)} "
        f"--execute-live --confirm-live-budget-approved"
    )

    out_obj = {
        "schemaVersion": "pilot-3class-aba2c-v2_1-exec-v2-frozen-config-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionEnabled": False,
        "paidApiCalled": False,
        "unchangedArtifacts": "manifest v5-dev, prompt v2.1 (stage1/A2/C), systemPrompt, responseSchema, model, routing, and CPU B replay are BYTE-IDENTICAL to frozen-aba2c-v2_1-runner.",
        "executionPolicy": exec_policy,
        "frozenHashes": frozen_hashes,
        "resumePlan": resume_plan,
        "commands": {"preflightCommand": preflight_cmd, "liveResumeCommandTemplateNotAuthorizedYet": live_resume_tpl},
    }
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "frozen-runner-config.json", out_obj)
    bench._atomic_write_text(
        out_dir / "frozen-runner-config.md",
        "\n".join(
            [
                "# Freeze Riêng Cơ Chế Thực Thi `v2.1 Exec-v2` (Chuẩn Bị Resume `86` Ca Còn Lại — Chưa Gọi API)",
                "",
                f"> **Composite Hash (`exec-v2`):** `{composite_sha}` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**",
                f"> **Giữ nguyên 100% từ vòng `v2.1` đầu:** `manifestSha256`, `stage1PromptSha256`, `stage2A2TemplateSha256`, `stage2CTemplateSha256`, `systemPromptSha256`, `responseSchemaSha256`, `bPredictionsSha256`, model `{model_id}` (`detail=high`), routing `Stage1.SUPPORTED == B.SUPPORTED`.",
                "",
                "## 1. Thay đổi cơ chế thực thi (đóng băng riêng)",
                "",
                "- Bắt `Retry-After` / `retry-after-ms`, `rate_limit_headers` & `error_type/code/message` khi HTTP != 200.",
                "- Bounded exponential backoff (`1s → 2s → ...`, trần `30s`). Nếu `Retry-After > 30s`, **lưu trạng thái ledger rồi dừng ngay (`RetryAfterExceededError`)**; tuyệt đối không cắt ngắn thời gian chờ để gọi lại sớm.",
                "- Ngắt mạch (`max_consecutive_429 = 8` hoặc ngắt ngay khi `insufficient_quota`).",
                "- Không gọi `A2`/`C` khi `Stage 1` lỗi vận hành (`ERROR`/`TIMEOUT`/`INVALID_OUTPUT`), vẫn giữ nguyên routing cho `ASK` & `OUT_OF_SCOPE` hợp lệ.",
                "- Resume giữ nguyên lịch sử `attempts.jsonl` / `budget-state.json` (`48` ca xong = `130` OK giữ `0` re-call; `56` ca `429` + `30` ca chưa chạy được chạy tiếp).",
                "",
                "## 2. Kế hoạch Resume, Dự Toán vs Cap Cứng (`86` ca còn lại, giữ ledger `463` req cũ)",
                "",
                f"- **Đã hoàn tất & tái sử dụng:** **`{resume_plan['caseBreakdown']['completedCasesCount']}/134`** ca (`130` calls `200 OK`, usage đã đo `$0.131859 USD`, conservative ledger `$0.660663 USD`, `totalRequestsMade = {resume_plan['priorLedgerPreservedUntouched']['totalRequestsMade']}`).",
                f"- **Còn thiếu:** **`{resume_plan['caseBreakdown']['remainingCasesCount']}`** ca (`{resume_plan['caseBreakdown']['partialWithPrior429Count']}` ca kẹt `429` + `{resume_plan['caseBreakdown']['unstartedCount']}` ca chưa chạm tới).",
                f"- **Cap cứng bắt buộc thực thi (`enforcedHardCaps`):** bổ sung tối đa **`+{resume_plan['enforcedHardCaps']['additionalRequestsAllowed']}` requests**, trần tích lũy **`--max-requests {cum_reqs}`**, và trần ngân sách bảo thủ tích lũy trên ledger **`--max-budget-usd {cum_usd:.2f}`**.",
                "- **Dự toán chi phí tham khảo (KHÔNG phải khẳng định trần chi tiêu thực tế ở OpenAI):** gọi danh nghĩa `86..258` (`$0.1108–$0.3323` thêm); tại kịch bản `+297` call × `$0.001588`/call (`worstPromptTok = 2771, maxCompletion = 300`), dự toán thêm `~$0.4716` / tổng `~$0.6035` — thực tế phụ thuộc số token API trả về và không được cam kết cứng `<= $0.6035`.",
                "",
                "## 3. Lệnh Preflight & Mẫu Lệnh Resume Live (Chưa mở khóa)",
                "",
                "```powershell",
                preflight_cmd,
                "```",
                "",
                "```powershell",
                live_resume_tpl,
                "```",
                "",
            ]
        ),
    )
    return out_obj


def run_v2_1_mock_eval(
    *,
    manifest_path: Path = v5.DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = v5.DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = v5.DEFAULT_V5_B_PREDICTIONS_PATH,
    v5_live_dir: Path | None = DEFAULT_V5_LIVE_DIR,
    out_dir: Path = DEFAULT_V2_1_MOCK_OUT_DIR,
    model_id: str = v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Run full 134-case offline MockTransport regression evaluation."""
    out_dir_res = out_dir.resolve()
    for stale in ("budget-state.json", "attempts.jsonl"):
        p = out_dir_res / stale
        if p.is_file():
            p.unlink()
    manifest = json.loads(manifest_path.resolve().read_bytes().decode("utf-8"))
    transport = v5._make_full_v5_mock_transport(list(manifest["cases"]))
    budget = estimate_v2_1_budget(n_cases=len(manifest["cases"]), model_id=model_id, detail="high")
    return run_v2_1_regression_experiment(
        manifest_path=manifest_path,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        v5_live_dir=v5_live_dir,
        out_dir=out_dir,
        run_id="mock-aba2c-v2_1-134",
        model_id=model_id,
        image_detail="high",
        max_requests=budget["hardRequestCapWithRetryHeadroom"],
        max_budget_usd=budget["recommendedStandaloneHardUsdCap"],
        transport=transport,
        resume=False,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pilot 3-class prompt v2.1 offline regression runner")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_frz = sub.add_parser("freeze")
    p_frz.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_frz.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_frz.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)
    p_frz.add_argument("--out-dir", type=Path, default=DEFAULT_V2_1_FROZEN_DIR)
    p_frz.add_argument("--model", type=str, default=v5.DEFAULT_PINNED_SNAPSHOT_MODEL)

    p_fe2 = sub.add_parser("freeze-exec-v2")
    p_fe2.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_fe2.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_fe2.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)
    p_fe2.add_argument("--prior-frozen", type=Path, default=DEFAULT_V2_1_FROZEN_DIR / "frozen-runner-config.json")
    p_fe2.add_argument("--resume-run-dir", type=Path, default=DEFAULT_V2_1_LIVE_DIR)
    p_fe2.add_argument("--out-dir", type=Path, default=DEFAULT_V2_1_EXEC_V2_FROZEN_DIR)
    p_fe2.add_argument("--model", type=str, default=v5.DEFAULT_PINNED_SNAPSHOT_MODEL)

    p_rplan = sub.add_parser("resume-plan")
    p_rplan.add_argument("--run-dir", type=Path, default=DEFAULT_V2_1_LIVE_DIR)
    p_rplan.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_rplan.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_rplan.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)

    p_pre = sub.add_parser("preflight")
    p_pre.add_argument("--frozen-config", type=Path, default=DEFAULT_V2_1_EXEC_V2_FROZEN_DIR / "frozen-runner-config.json")
    p_pre.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_pre.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_pre.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)

    p_mock = sub.add_parser("mock-eval")
    p_mock.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_mock.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_mock.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)
    p_mock.add_argument("--v5-live-dir", type=Path, default=DEFAULT_V5_LIVE_DIR)
    p_mock.add_argument("--out-dir", type=Path, default=DEFAULT_V2_1_MOCK_OUT_DIR)
    p_mock.add_argument("--model", type=str, default=v5.DEFAULT_PINNED_SNAPSHOT_MODEL)

    p_live = sub.add_parser("live")
    p_live.add_argument("--manifest", type=Path, default=v5.DEFAULT_V5_MANIFEST_PATH)
    p_live.add_argument("--b-summary", type=Path, default=v5.DEFAULT_V5_B_SUMMARY_PATH)
    p_live.add_argument("--b-predictions", type=Path, default=v5.DEFAULT_V5_B_PREDICTIONS_PATH)
    p_live.add_argument("--v5-live-dir", type=Path, default=DEFAULT_V5_LIVE_DIR)
    p_live.add_argument("--frozen-config", type=Path, default=DEFAULT_V2_1_EXEC_V2_FROZEN_DIR / "frozen-runner-config.json")
    p_live.add_argument("--out-dir", type=Path, required=True)
    p_live.add_argument("--run-id", type=str, required=True)
    p_live.add_argument("--model", type=str, default=v5.DEFAULT_PINNED_SNAPSHOT_MODEL)
    p_live.add_argument("--detail", choices=["low", "high"], default="high")
    p_live.add_argument("--max-requests", type=int, default=760)
    p_live.add_argument("--max-budget-usd", type=float, default=1.25)
    p_live.add_argument("--max-retries", type=int, default=2)
    p_live.add_argument("--max-consecutive-429", type=int, default=8)
    p_live.add_argument("--execute-live", action="store_true")
    p_live.add_argument("--confirm-live-budget-approved", action="store_true")

    args = parser.parse_args(argv)
    if args.cmd == "freeze":
        print(json.dumps(freeze_v2_1_config(manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions, out_dir=args.out_dir, model_id=args.model), indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "freeze-exec-v2":
        print(json.dumps(freeze_v2_1_exec_v2_config(manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions, prior_prompt_freeze_path=args.prior_frozen, resume_run_dir=args.resume_run_dir, out_dir=args.out_dir, model_id=args.model), indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "resume-plan":
        print(json.dumps(compute_v2_1_resume_plan(run_dir=args.run_dir, manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions), indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "preflight":
        print(json.dumps(run_v2_1_preflight(frozen_config_path=args.frozen_config, manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions), indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "mock-eval":
        res = run_v2_1_mock_eval(manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions, v5_live_dir=args.v5_live_dir, out_dir=args.out_dir, model_id=args.model)
        print(json.dumps(res["regressionCohorts"]["byArm"]["C"], indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "live":
        if not (args.execute_live and args.confirm_live_budget_approved):
            raise bench.LiveApiDisabledError("Refusing live v2.1 run: pass BOTH --execute-live AND --confirm-live-budget-approved.")
        run_v2_1_preflight(frozen_config_path=args.frozen_config, manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions)
        res = run_v2_1_regression_experiment(
            manifest_path=args.manifest, b_summary_path=args.b_summary, b_predictions_path=args.b_predictions,
            v5_live_dir=args.v5_live_dir, out_dir=args.out_dir, run_id=args.run_id,
            model_id=args.model, image_detail=args.detail, max_requests=args.max_requests, max_budget_usd=args.max_budget_usd,
            max_retries_per_step=args.max_retries, max_consecutive_429=args.max_consecutive_429,
            allow_live_api=True, confirm_live_budget_approved=True, resume=True,
        )
        print(json.dumps(res["routingAndCalls"], indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
