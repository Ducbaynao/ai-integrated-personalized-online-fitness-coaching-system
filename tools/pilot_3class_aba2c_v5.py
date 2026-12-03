#!/usr/bin/env python3
"""Synchronized v2 4-arm A / B / A2 / C runner for 3-class pilot manifest v5-dev (134 images).

Arms:
- A:  Stage 1 independent LLM vision (v2 synchronized taxonomy/schema, blind to B).
- B:  Offline IMAGE-001 CPU predictions verified against manifest/model SHA-256 (0 LLM calls).
- A2: Stage 2 blind re-inspection (original image + Stage 1 summary, NO B visibility).
- C:  Stage 2 Reconcile (identical to A2 except adds B top-3 + 3-class scope mapping + guard).

A2 and C execute on the exact same non-consensus routing subset (k cases) and skip on the exact
same consensus subset (Stage1.SUPPORTED == B.SUPPORTED), isolating B's effect cleanly via (C - A2).
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import os
import sys
import time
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

PILOT_3CLASS_V5_TAXONOMY_VERSION = "IMAGE-001-3class-pilot-v2-owner-reviewed"
PILOT_3CLASS_V5_SCHEMA_VERSION = "pilot-3class-aba2c-v5-v1"
PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS = 300

DEFAULT_V5_MANIFEST_PATH = (
    p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v5-dev.json"
)
DEFAULT_V5_B_SUMMARY_PATH = (
    p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v5/summary.json"
)
DEFAULT_V5_B_PREDICTIONS_PATH = (
    p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "offline-baseline-image001-v5/predictions.jsonl"
)
DEFAULT_V5_FROZEN_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "frozen-aba2c-v5-runner"
DEFAULT_V5_MOCK_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "mock-aba2c-run-134"
DEFAULT_PINNED_SNAPSHOT_MODEL = "gpt-4.1-mini-2025-04-14"

PILOT_3CLASS_V5_SYSTEM_PROMPT = (
    "You are an objective computer-vision verifier for a 3-exercise fitness pilot "
    "(plank, push-up, squat). First inspect body orientation (prone/supine/lateral/upright), "
    "joint angles (elbows, hips, knees), support points (forearms, hands, feet, wall), and "
    "image clarity (blur/darkness/distance/crop). Output strict JSON in exact schema order so "
    "your brief reasoning precedes the final decision. Never fabricate certainty on unclear images."
)

PILOT_3CLASS_V5_RESPONSE_SCHEMA: dict[str, Any] = {
    "name": "exercise_image_3class_pilot_v2_prediction",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "observed_exercise": {"type": "string"},
            "reasoning_brief": {"type": "string"},
            "decision": {
                "type": "string",
                "enum": ["SUPPORTED", "OUT_OF_SCOPE", "ASK"],
            },
            "predicted_label": {
                "type": ["string", "null"],
                "enum": ["plank", "push-up", "squat", None],
            },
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
            "observed_exercise",
            "reasoning_brief",
            "decision",
            "predicted_label",
            "out_of_scope_detail",
            "ask_reason",
            "top3",
        ],
        "additionalProperties": False,
    },
}

_B_LEAK_MARKERS = (
    "classifier image-001",
    "image-001 (",
    "image-001 cannot",
    "efficientnet",
    "uncalibrated_softmax",
    "raw_22",
    "scope_decision",
    "scope_predicted_label",
    "raw_top1_outside_3class",
    "auxiliary local classifier",
)


def build_v5_shared_rules() -> str:
    """Owner-approved v2 taxonomy & boundary rules shared across A (Stage 1), A2, and C."""
    return (
        f"Classify the primary gym exercise under 3-class pilot taxonomy {PILOT_3CLASS_V5_TAXONOMY_VERSION}.\n"
        "Supported product classes (exact strings only): [plank, push-up, squat].\n"
        "1) 'plank': prone body (chest/abdomen/hips/toes facing downward toward the floor) holding straight alignment "
        "on two forearms (forearm plank) OR static straight arms (high plank), AND ALSO INCLUDES wall plank. "
        "Side camera angles (45-90 deg) of a prone plank STILL belong to 'plank' even when the far arm is partially occluded. "
        "(If a straight-arm prone image shows clear static plank context/cue, use 'plank'; if it clearly belongs to an active "
        "push-up lowering/pressing context, use 'push-up'; if a single frame with locked elbows lacks discriminating cues "
        "between static high plank and top of push-up, set decision='ASK'. Reverse plank facing upward is OUT_OF_SCOPE).\n"
        "2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase "
        "(includes standard push-up, knee push-up, incline push-up, AND wall push-up).\n"
        "3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED "
        "SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, "
        "and barbell back / front squat.\n"
        "OUT_OF_SCOPE vs ASK boundaries:\n"
        "- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is "
        "CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE forearm/hand, "
        "reverse plank facing upward, lunge/split squat, crunches, jumping jacks, yoga poses such as upward "
        "plank/Purvottanasana or locust/cobra/child, handstand/inverted hold, bird-dog, dumbbell deadlift hip-hinge, "
        "or clearly upright standing idle).\n"
        "- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably "
        "(severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy occlusion, "
        "or genuinely ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER downgrade an "
        "unreadable/dark/blurry image into OUT_OF_SCOPE unless a clear unsupported exercise is visible.\n"
        "Note on sideways orientation or multi-panel collages: if the exercise itself is unmistakable (e.g. a rotated photo "
        "clearly showing bilateral squat, or a multi-frame push-up sequence), classify it as that exercise rather than "
        "rejecting for layout alone."
    )


def build_v5_stage1_prompt() -> str:
    """Stage-1 prompt (= Arm A, blind to classifier B and used once per image)."""
    rules = build_v5_shared_rules()
    return (
        f"{rules}\n\n"
        "First state what posture/joints you observe in observed_exercise and reasoning_brief, then emit decision and "
        f"predicted_label in strict JSON matching schema {PILOT_3CLASS_V5_RESPONSE_SCHEMA['name']}."
    )


def build_v5_stage2_parts(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any] | None = None,
) -> tuple[str, str, str, str]:
    """Return (common_prefix, common_suffix, prompt_a2_without_b, prompt_c_with_b)."""
    rules = build_v5_shared_rules()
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
        "mislabeled, OR if an unclear/indistinguishable frame needs 'ASK'. "
    )
    common_suffix = (
        "\nFirst write observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching "
        f"schema {PILOT_3CLASS_V5_RESPONSE_SCHEMA['name']}."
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


def build_v5_stage2_pair(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any] | None = None,
) -> tuple[str, str]:
    """Return matched Stage-2 prompts (prompt_a2_without_b, prompt_c_with_b)."""
    _, _, prompt_a2, prompt_c = build_v5_stage2_parts(stage1_rec, b_rec)
    return prompt_a2, prompt_c


def _assert_v5_schema_valid() -> None:
    req = PILOT_3CLASS_V5_RESPONSE_SCHEMA["schema"]["required"]
    assert req[0] == "observed_exercise"
    assert req[1] == "reasoning_brief"
    assert req.index("reasoning_brief") < req.index("decision")
    pred_enum = PILOT_3CLASS_V5_RESPONSE_SCHEMA["schema"]["properties"]["predicted_label"]["enum"]
    assert pred_enum == ["plank", "push-up", "squat", None]


def _assert_v5_prompt_security(
    *,
    arm_step: Literal["stage1", "stage2_a2", "stage2_c"],
    prompt_text: str,
    case: dict[str, Any],
) -> None:
    low = prompt_text.lower()
    for forbidden_meta in ("ground_truth", "pilot_status", "pilot_label"):
        if forbidden_meta in low:
            raise AssertionError(f"{arm_step}: forbidden metadata marker '{forbidden_meta}' leaked for {case.get('case_id')}")
    cid_low = str(case.get("case_id", "")).strip().lower()
    if cid_low and cid_low in low:
        raise AssertionError(f"{arm_step}: case_id '{cid_low}' leaked into prompt")
    sg = str(case.get("source_group") or "").strip().lower()
    if sg and len(sg) >= 8 and sg in low:
        raise AssertionError(f"{arm_step}: source_group leakage detected ({sg})")
    pl_low = str(case.get("pilot_label") or "").strip().lower()
    if ":" in pl_low and pl_low in low:
        raise AssertionError(f"{arm_step}: prefixed pilot_label '{pl_low}' leaked into prompt")

    if arm_step in ("stage1", "stage2_a2"):
        for marker in _B_LEAK_MARKERS:
            if marker in low:
                raise AssertionError(f"{arm_step}: forbidden classifier-B marker '{marker}' leaked into prompt")


def _assert_v5_stage2_parity(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any],
) -> tuple[str, str]:
    prefix, suffix, p_a2, p_c = build_v5_stage2_parts(stage1_rec, b_rec)
    assert p_a2.startswith(prefix) and p_a2.endswith(suffix), "A2 prompt drifted from common Stage-2 scaffold"
    assert p_c.startswith(prefix) and p_c.endswith(suffix), "C prompt drifted from common Stage-2 scaffold"
    for marker in _B_LEAK_MARKERS:
        assert marker not in p_a2.lower(), f"B marker leaked into A2 prompt: {marker}"
    assert "Auxiliary local classifier IMAGE-001" in p_c
    return p_a2, p_c


def is_v5_consensus_skip(stage1_rec: dict[str, Any], b_rec: dict[str, Any]) -> bool:
    """Shared deterministic routing rule used identically by A2 and C."""
    return (
        stage1_rec.get("terminal_status") == "OK"
        and stage1_rec.get("decision") == "SUPPORTED"
        and b_rec.get("operational_status") == "OK"
        and b_rec.get("scope_decision") == "SUPPORTED"
        and stage1_rec.get("predicted_label") == b_rec.get("scope_predicted_label")
    )


def _worst_text_tokens_bound() -> int:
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
    _, prompt_c = build_v5_stage2_pair(sample_s1, sample_b)
    schema_text = json.dumps(PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False)
    total_chars = len(PILOT_3CLASS_V5_SYSTEM_PROMPT) + len(prompt_c) + len(schema_text)
    return math.ceil(total_chars / 3.0) + 100


def estimate_v5_aba2c_budget(
    *,
    n_cases: int = 134,
    width: int = 640,
    height: int = 640,
    model_id: str = DEFAULT_PINNED_SNAPSHOT_MODEL,
    detail: Literal["low", "high"] = "high",
    max_completion_tokens: int = PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
    retry_headroom_ratio: float = 0.15,
) -> dict[str, Any]:
    """Compute nominal (N..3N), capped worst-case (ceil(3N*1.15)), and 100%-retry USD budgets."""
    img_tok = p3.compute_3class_model_image_tokens(width, height, model_id=model_id, detail=detail)
    worst_text_tok = _worst_text_tokens_bound()
    worst_prompt_tok = img_tok + worst_text_tok
    nominal_text_tok = max(550, worst_text_tok - 150)

    worst_per_call_usd = p3.compute_3class_model_cost_usd(
        model_id=model_id,
        prompt_tokens=worst_prompt_tok,
        completion_tokens=max_completion_tokens,
    )
    nominal_per_call_usd = p3.compute_3class_model_cost_usd(
        model_id=model_id,
        prompt_tokens=img_tok + nominal_text_tok,
        completion_tokens=140,
    )

    nominal_min_calls = n_cases  # 100% consensus -> Stage 1 only (A2 & C skip)
    nominal_max_calls = n_cases * 3  # 0% consensus -> Stage 1 (N) + A2 (N) + C (N)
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
        "worstCaseAtHardRequestCapUsd": worst_at_cap_usd,
        "uncapped100PctRetryWorstUsd": uncapped_retry_usd,
        "recommendedStandaloneHardUsdCap": recommended_cap_usd,
    }


def _execute_v5_vision_call(
    *,
    api_key: str,
    model_id: str,
    image_detail: Literal["low", "high"],
    prompt_text: str,
    image_bytes: bytes,
    max_completion_tokens: int = PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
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
            {"role": "system", "content": PILOT_3CLASS_V5_SYSTEM_PROMPT},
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
        "response_format": {"type": "json_schema", "json_schema": PILOT_3CLASS_V5_RESPONSE_SCHEMA},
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


def _pct(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, math.ceil((p / 100.0) * len(sorted_vals)) - 1))
    return round(float(sorted_vals[idx]), 3)


def _lat_stats(vals: list[float]) -> dict[str, float]:
    s = sorted(float(v) for v in vals)
    return {
        "p50": _pct(s, 50),
        "mean": round(sum(s) / len(s), 3) if s else 0.0,
        "p95": _pct(s, 95),
        "max": round(max(s), 3) if s else 0.0,
    }


def _is_case_correct(rec: dict[str, Any]) -> bool:
    ps = rec.get("pilot_status")
    t_st = rec.get("terminal_status")
    dec = rec.get("decision")
    if ps == "SUPPORTED":
        return t_st == "OK" and dec == "SUPPORTED" and rec.get("predicted_label") == rec.get("pilot_label")
    if ps == "OUT_OF_SCOPE":
        return t_st in ("OK", "ABSTAIN") and dec == "OUT_OF_SCOPE"
    if ps == "ASK":
        return t_st in ("OK", "ABSTAIN") and dec == "ASK"
    return False


def _compute_paired_comparison(
    left_name: str,
    left_records: list[dict[str, Any]],
    right_name: str,
    right_records: list[dict[str, Any]],
    *,
    left_metrics: dict[str, Any],
    right_metrics: dict[str, Any],
    left_total_cost: float | str,
    right_total_cost: float | str,
    subset_case_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Compare right_arm minus left_arm across all cases (and optional routed subset)."""
    l_by_id = {r["case_id"]: r for r in left_records}
    r_by_id = {r["case_id"]: r for r in right_records}

    def _tallies(cids: list[str]) -> dict[str, Any]:
        both_known_ok = 0
        only_right_known_ok = 0
        only_left_known_ok = 0
        both_known_wrong = 0
        ooc_fixed = 0
        ooc_broken = 0
        side_plank_fixed = 0
        side_plank_broken = 0
        overall_improved = 0
        overall_regressed = 0
        improved_ids: list[str] = []
        regressed_ids: list[str] = []

        for cid in cids:
            l = l_by_id[cid]
            r = r_by_id[cid]
            l_good = _is_case_correct(l)
            r_good = _is_case_correct(r)
            if not l_good and r_good:
                overall_improved += 1
                improved_ids.append(cid)
            elif l_good and not r_good:
                overall_regressed += 1
                regressed_ids.append(cid)

            if l["pilot_status"] == "SUPPORTED":
                if l_good and r_good:
                    both_known_ok += 1
                elif not l_good and r_good:
                    only_right_known_ok += 1
                elif l_good and not r_good:
                    only_left_known_ok += 1
                else:
                    both_known_wrong += 1
            elif l["pilot_status"] == "OUT_OF_SCOPE":
                if not l_good and r_good:
                    ooc_fixed += 1
                    if l["pilot_label"] == "OUT_OF_SCOPE:side_plank":
                        side_plank_fixed += 1
                elif l_good and not r_good:
                    ooc_broken += 1
                    if l["pilot_label"] == "OUT_OF_SCOPE:side_plank":
                        side_plank_broken += 1

        return {
            "casesCount": len(cids),
            "overallImprovedCount": overall_improved,
            "overallRegressedCount": overall_regressed,
            "overallNetFlip": overall_improved - overall_regressed,
            "knownPairedCounts": {
                "bothRight": both_known_ok,
                f"only_{right_name}_Right_Fixed": only_right_known_ok,
                f"only_{left_name}_Right_Broken": only_left_known_ok,
                "bothWrong": both_known_wrong,
            },
            "outOfScopePairedCounts": {
                f"fixedBy_{right_name}": ooc_fixed,
                f"brokenBy_{right_name}": ooc_broken,
                f"sidePlankFixedBy_{right_name}": side_plank_fixed,
                f"sidePlankBrokenBy_{right_name}": side_plank_broken,
            },
            "improvedCaseIdsSample": improved_ids[:20],
            "regressedCaseIdsSample": regressed_ids[:20],
        }

    all_cids = [r["case_id"] for r in left_records]
    all_tallies = _tallies(all_cids)

    acc_l = left_metrics["scope3ClassKnownMetrics"]["knownTop1Accuracy"]
    acc_r = right_metrics["scope3ClassKnownMetrics"]["knownTop1Accuracy"]
    mf1_l = left_metrics["scope3ClassKnownMetrics"]["macroF1IncludingOocFp"]
    mf1_r = right_metrics["scope3ClassKnownMetrics"]["macroF1IncludingOocFp"]
    ooc_l = left_metrics["outOfScopeMetrics"]["oocFalseAcceptanceRate"]
    ooc_r = right_metrics["outOfScopeMetrics"]["oocFalseAcceptanceRate"]

    inc_lats = [
        float(r_by_id[cid]["executed_steps_latency_ms"]) - float(l_by_id[cid]["executed_steps_latency_ms"])
        for cid in all_cids
    ]
    delta_cost: float | str = "UNKNOWN"
    if isinstance(left_total_cost, (int, float)) and isinstance(right_total_cost, (int, float)):
        delta_cost = round(float(right_total_cost) - float(left_total_cost), 6)

    def _delta(left_v: float | None, right_v: float | None, *, scale: float = 1.0, digits: int = 4) -> float | None:
        if left_v is None or right_v is None:
            return None
        return round((float(right_v) - float(left_v)) * scale, digits)

    out: dict[str, Any] = {
        "comparison": f"{right_name}_minus_{left_name}",
        "knownAccuracyDeltaPp": _delta(acc_l, acc_r, scale=100.0, digits=4),
        "macroF1InclOocFpDelta": _delta(mf1_l, mf1_r, scale=1.0, digits=6),
        "oocFalseAcceptanceDeltaPp": _delta(ooc_l, ooc_r, scale=100.0, digits=4),
        "allCases": all_tallies,
        "latencyMs": {
            left_name: _lat_stats([float(l_by_id[cid]["executed_steps_latency_ms"]) for cid in all_cids]),
            right_name: _lat_stats([float(r_by_id[cid]["executed_steps_latency_ms"]) for cid in all_cids]),
            "incrementalDeltaMs": _lat_stats(inc_lats),
        },
        "totalCostDeltaUsd": delta_cost,
    }
    if subset_case_ids is not None:
        routed_cids = [cid for cid in all_cids if cid in subset_case_ids]
        out["routedSubsetOnly"] = _tallies(routed_cids)
    return out


def run_3class_aba2c_experiment(
    *,
    manifest_path: Path = DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = DEFAULT_V5_B_PREDICTIONS_PATH,
    out_dir: Path,
    run_id: str,
    model_id: str,
    image_detail: Literal["low", "high"] = "high",
    max_requests: int = 463,
    max_budget_usd: float = 1.00,
    max_retries_per_step: int = 1,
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
    max_completion_tokens: int = PILOT_3CLASS_V5_MAX_COMPLETION_TOKENS,
) -> dict[str, Any]:
    """Execute 4-arm A / B / A2 / C pilot experiment on v5-dev manifest (134 images)."""
    _assert_v5_schema_valid()
    is_mock_transport = transport is not None
    if not is_mock_transport:
        if not (allow_live_api and confirm_live_budget_approved):
            raise bench.LiveApiDisabledError(
                "Live API is disabled by default. MockTransport requires no live calls; live execution "
                "requires BOTH allow_live_api=True AND confirm_live_budget_approved=True."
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

    prompt_stage1 = build_v5_stage1_prompt()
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
    worst_text_tok = _worst_text_tokens_bound()

    def _run_llm_step(
        c: dict[str, Any],
        step_key: Literal["stage1", "stage2_a2", "stage2_c"],
        prompt_text: str,
    ) -> dict[str, Any]:
        cid = str(c["case_id"])
        _assert_v5_prompt_security(arm_step=step_key, prompt_text=prompt_text, case=c)
        raw_bytes = case_bytes[cid]
        w, h = case_dims[cid]
        img_tok = p3.compute_3class_model_image_tokens(w, h, model_id=model_id, detail=image_detail)
        reserve_usd = p3.compute_3class_model_cost_usd(
            model_id=model_id,
            prompt_tokens=img_tok + worst_text_tok,
            completion_tokens=max_completion_tokens,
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
                res = _execute_v5_vision_call(
                    api_key=api_key or "mock-key",
                    model_id=model_id,
                    image_detail=image_detail,
                    prompt_text=prompt_text,
                    image_bytes=raw_bytes,
                    max_completion_tokens=max_completion_tokens,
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

    for c in cases:
        cid = str(c["case_id"])
        b_rec = b_by_id[cid]

        # 1. Stage 1 executed ONCE and shared directly as Arm A
        s1_rec = _run_llm_step(c, "stage1", prompt_stage1)
        stage1_records.append(s1_rec)
        a_records.append({**s1_rec, "arm": "A", "sharedStage1Source": True})

        # 2. Shared routing rule: consensus skips BOTH A2 and C; disagreement runs BOTH A2 and C
        if is_v5_consensus_skip(s1_rec, b_rec):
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
            p_a2, p_c = _assert_v5_stage2_parity(s1_rec, b_rec)

            # Execute A2 (blind re-inspection without B) and C (reconcile with B) on exact same case
            a2_s2 = _run_llm_step(c, "stage2_a2", p_a2)
            a2_stage2_records.append(a2_s2)

            c_s2 = _run_llm_step(c, "stage2_c", p_c)
            c_stage2_records.append(c_s2)

            for arm_name, s2_rec, target_list, extra in (
                ("A2", a2_s2, a2_records, {"reason_code": "A2_STAGE2_BLIND_EXECUTED"}),
                ("C", c_s2, c_records, {"reconcile_called": True, "reason_code": "C_STAGE2_RECONCILE_EXECUTED"}),
            ):
                tot_ms = round(
                    float(s1_rec["executed_steps_latency_ms"]) + float(s2_rec["executed_steps_latency_ms"]),
                    3,
                )
                tot_cost: float | str = (
                    round(float(s1_rec["cost_usd"]) + float(s2_rec["cost_usd"]), 6)
                    if isinstance(s1_rec["cost_usd"], (int, float))
                    and isinstance(s2_rec["cost_usd"], (int, float))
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

    paired_a2_vs_a = _compute_paired_comparison(
        "A", a_records, "A2", a2_records,
        left_metrics=a_metrics, right_metrics=a2_metrics,
        left_total_cost=s1_cost, right_total_cost=a2_total_cost,
        subset_case_ids=routed_case_ids,
    )
    paired_c_vs_a = _compute_paired_comparison(
        "A", a_records, "C", c_records,
        left_metrics=a_metrics, right_metrics=c_metrics,
        left_total_cost=s1_cost, right_total_cost=c_total_cost,
        subset_case_ids=routed_case_ids,
    )
    paired_c_vs_a2 = _compute_paired_comparison(
        "A2", a2_records, "C", c_records,
        left_metrics=a2_metrics, right_metrics=c_metrics,
        left_total_cost=a2_total_cost, right_total_cost=c_total_cost,
        subset_case_ids=routed_case_ids,
    )

    s1_att = sum(r["attempts_count"] for r in stage1_records)
    a2_att = sum(r["attempts_count"] for r in a2_stage2_records)
    c_att = sum(r["attempts_count"] for r in c_stage2_records)
    ask_in_manifest = sum(1 for c in cases if c.get("pilot_status") == "ASK")

    summary_obj: dict[str, Any] = {
        "schemaVersion": PILOT_3CLASS_V5_SCHEMA_VERSION,
        "runMetadata": {
            "runId": run_id,
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "executionMode": "OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY" if is_mock_transport else "LIVE_API",
            "paidApiCalled": not is_mock_transport,
            "manifestFile": m_path.name,
            "manifestSha256": m_sha,
            "taxonomyVersion": PILOT_3CLASS_V5_TAXONOMY_VERSION,
            "responseSchemaName": PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"],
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
            "armA_stage1": _lat_stats([float(r["executed_steps_latency_ms"]) for r in a_records]),
            "armA2_stage2IncrementalExecutedOnly": _lat_stats([float(r["stage2_latency_ms"]) for r in a2_records if r["stage2_called"]]),
            "armA2_endToEndExecuted": _lat_stats([float(r["executed_steps_latency_ms"]) for r in a2_records]),
            "armC_stage2IncrementalExecutedOnly": _lat_stats([float(r["stage2_latency_ms"]) for r in c_records if r["stage2_called"]]),
            "armC_endToEndExecuted": _lat_stats([float(r["executed_steps_latency_ms"]) for r in c_records]),
            "armB_priorOfflineCpuReferenceOnly": _lat_stats([float(b_by_id[str(c["case_id"])].get("latency_ms", 0.0)) for c in cases]),
        },
        "arms": {
            "A": a_metrics,
            "B": b_metrics,
            "A2": a2_metrics,
            "C": c_metrics,
        },
        "pairedComparisons": {
            "A2_vs_A": paired_a2_vs_a,
            "C_vs_A": paired_c_vs_a,
            "C_vs_A2_isolatedEffectOfB": paired_c_vs_a2,
        },
        "warnings": [
            f"askTotal = {ask_in_manifest} (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.",
            f"DEV_ONLY ({len(cases)} {manifest.get('manifestVersion')} images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.",
            "Arm B latencies come from prior offline CPU run and are NEVER mixed into executed LLM Stage-1/A2/C latency.",
        ],
    }

    for fname, recs in (
        ("arm-a-predictions.jsonl", a_records),
        ("arm-a2-predictions.jsonl", a2_records),
        ("arm-c-predictions.jsonl", c_records),
    ):
        (out_dir / fname).write_text(
            "\n".join(json.dumps(r, ensure_ascii=False) for r in recs) + "\n",
            encoding="utf-8",
        )
    bench._atomic_write_json(out_dir / "summary.json", summary_obj)
    bench._atomic_write_text(out_dir / "report.md", _render_aba2c_report_md(summary_obj))
    return summary_obj


def _render_aba2c_report_md(summary_obj: dict[str, Any]) -> str:
    meta = summary_obj["runMetadata"]
    rc = summary_obj["routingAndCalls"]
    cost = summary_obj["costAccountingUsd"]
    lat = summary_obj["latencyAccountingMs"]
    arms = summary_obj["arms"]
    pc = summary_obj["pairedComparisons"]

    lines = [
        f"# Pilot 3 Bài — A / B / A2 / C Report (`{meta['runId']}`)",
        "",
        f"> **Mode:** `{meta['executionMode']}` | **Paid API:** `{meta['paidApiCalled']}` | **Model:** `{meta['modelId']}` (`detail={meta['imageDetail']}`)",
        f"> **Manifest:** `{meta['manifestFile']}` (`{meta['totalCases']}` ảnh, SHA `{meta['manifestSha256']}`) | **Taxonomy:** `{meta['taxonomyVersion']}`",
        f"> **ASK caveat:** `askTotal = {meta['askTotal']}` (`{meta['askEvaluationStatus']}`) — **chưa đủ mẫu đánh giá khả năng ASK**.",
        "",
        "## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)",
        "",
        "| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    arm_costs = {
        "A": cost["armA_stage1CostUsd"],
        "B": 0.0,
        "A2": cost["armA2_totalCostUsd"],
        "C": cost["armC_totalCostUsd"],
    }
    arm_lats = {
        "A": f"{lat['armA_stage1']['p50']} / {lat['armA_stage1']['mean']}",
        "B": "0 (offline ref only)",
        "A2": f"{lat['armA2_endToEndExecuted']['p50']} / {lat['armA2_endToEndExecuted']['mean']}",
        "C": f"{lat['armC_endToEndExecuted']['p50']} / {lat['armC_endToEndExecuted']['mean']}",
    }
    def _fmt_acc(v: float | None, c: int, t: int) -> str:
        return f"{v*100:.2f}% ({c}/{t})" if v is not None else f"N/A ({c}/{t})"

    def _fmt_f1(v: float | None) -> str:
        return f"{v:.4f}" if v is not None else "N/A"

    for arm_key in ("A", "B", "A2", "C"):
        am = arms[arm_key]
        km = am["scope3ClassKnownMetrics"]
        ooc = am["outOfScopeMetrics"]
        sp = ooc["breakdownByGroundTruth"].get("OUT_OF_SCOPE:side_plank", {})
        pc_map = km["perClass"]
        lines.append(
            f"| **{arm_key}** | {_fmt_acc(km['knownTop1Accuracy'], km['knownCorrectCount'], km['knownTotal'])} "
            f"| {_fmt_f1(km['macroF1WithinKnown'])} | {_fmt_f1(km['macroF1IncludingOocFp'])} "
            f"| {pc_map['plank']['recall']:.2f}/{pc_map['plank']['f1IncludingOocFp']:.2f} "
            f"| {pc_map['push-up']['recall']:.2f}/{pc_map['push-up']['f1IncludingOocFp']:.2f} "
            f"| {pc_map['squat']['recall']:.2f}/{pc_map['squat']['f1IncludingOocFp']:.2f} "
            f"| {_fmt_acc(ooc['oocFalseAcceptanceRate'], ooc['oocFalseAcceptanceCount'], ooc['oocTotal'])} "
            f"| {sp.get('falseAcceptanceCount', 0)}/{sp.get('total', 0)} "
            f"| `${arm_costs[arm_key]}` | {arm_lats[arm_key]} |"
        )

    def _fmt_delta(v: float | None, suffix: str = "", digits: int = 2) -> str:
        if v is None:
            return "N/A"
        return f"{v:+.{digits}f}{suffix}"

    c_vs_a2 = pc["C_vs_A2_isolatedEffectOfB"]
    a2_vs_a = pc["A2_vs_A"]
    c_vs_a = pc["C_vs_A"]
    r_sub = c_vs_a2.get("routedSubsetOnly", {})
    lines.extend(
        [
            "",
            "## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)",
            "",
            f"- **Stage 1 (Arm A) executed once:** `{rc['stage1CallsSharedAsArmA']}` calls (`armBLlmCalls = 0`).",
            f"- **Shared routing:** consensus skipped = `{rc['sharedConsensusSkippedCount']}` | routed non-consensus = **`{rc['sharedRoutedNonConsensusCount']}`** (cả `A2` và `C` chạy đúng cùng tập `{rc['sharedRoutedNonConsensusCount']}` ca).",
            f"- **Tổng unique LLM calls:** `Stage1({rc['stage1CallsSharedAsArmA']}) + A2({rc['armA2Stage2Calls']}) + C({rc['armCStage2Calls']}) = {rc['totalExperimentUniqueSteps']}` (ledger incl retries: `{rc['ledgerTotalRequestsMade']}`).",
            f"- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `{_fmt_delta(a2_vs_a['knownAccuracyDeltaPp'], ' pp')}`, Macro F1 delta `{_fmt_delta(a2_vs_a['macroF1InclOocFpDelta'], digits=4)}`, OOC FA delta `{_fmt_delta(a2_vs_a['oocFalseAcceptanceDeltaPp'], ' pp')}`, net flip = `{a2_vs_a['allCases']['overallNetFlip']:+d}`.",
            f"- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `{_fmt_delta(c_vs_a['knownAccuracyDeltaPp'], ' pp')}`, Macro F1 delta `{_fmt_delta(c_vs_a['macroF1InclOocFpDelta'], digits=4)}`, OOC FA delta `{_fmt_delta(c_vs_a['oocFalseAcceptanceDeltaPp'], ' pp')}`, net flip = `{c_vs_a['allCases']['overallNetFlip']:+d}`.",
            f"- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `{rc['sharedRoutedNonConsensusCount']}` ca routed):** Known delta `{_fmt_delta(c_vs_a2['knownAccuracyDeltaPp'], ' pp')}`, Macro F1 delta `{_fmt_delta(c_vs_a2['macroF1InclOocFpDelta'], digits=4)}`, OOC FA delta `{_fmt_delta(c_vs_a2['oocFalseAcceptanceDeltaPp'], ' pp')}`, trên tập routed: cải thiện = `{r_sub.get('overallImprovedCount', 0)}`, làm sai thêm = `{r_sub.get('overallRegressedCount', 0)}`, net = `{r_sub.get('overallNetFlip', 0):+d}`.",
            "",
            "## 3. Cảnh báo bắt buộc",
            "",
        ]
    )
    for w in summary_obj["warnings"]:
        lines.append(f"- {w}")
    return "\n".join(lines) + "\n"


def freeze_v5_aba2c_config(
    *,
    manifest_path: Path = DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = DEFAULT_V5_B_PREDICTIONS_PATH,
    out_dir: Path = DEFAULT_V5_FROZEN_DIR,
    model_id: str = DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Freeze manifest v5, synced v2 prompt/schema, B replay hashes, and gpt-4.1-mini budget."""
    _assert_v5_schema_valid()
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
    p_stage1 = build_v5_stage1_prompt()
    p_a2_tpl, p_c_tpl = _assert_v5_stage2_parity(sample_s1, sample_b)
    _assert_v5_prompt_security(arm_step="stage1", prompt_text=p_stage1, case={"case_id": "__TPL__"})
    _assert_v5_prompt_security(arm_step="stage2_a2", prompt_text=p_a2_tpl, case={"case_id": "__TPL__"})
    _assert_v5_prompt_security(arm_step="stage2_c", prompt_text=p_c_tpl, case={"case_id": "__TPL__"})

    dims_set: set[tuple[int, int]] = set()
    for c in cases:
        img_p = p3._resolve_case_disk_image_path(
            c,
            d1_root=c2c.DEFAULT_D1_ROOT,
            d2_root=c2c.DEFAULT_D2_ROOT,
            external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
            prev_coco_root=c2c.DEFAULT_PREV_COCO_ROOT,
            ask_external_review_dir=p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
        )
        assert img_p is not None and img_p.is_file(), f"Missing image for {c['case_id']}"
        raw = img_p.read_bytes()
        assert bench.sha256_hex(raw) == str(c["image_sha256"]).lower(), f"Hash mismatch for {c['case_id']}"
        dims_set.add(bench.read_jpeg_png_dimensions(raw))
    assert dims_set == {(640, 640)}, f"Unexpected image resolutions in v5-dev: {dims_set}"

    budget = estimate_v5_aba2c_budget(
        n_cases=len(cases),
        width=640,
        height=640,
        model_id=model_id,
        detail="high",
    )

    runner_path = Path(__file__).resolve()
    schema_bytes = json.dumps(PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()
    sys_bytes = PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")
    rules_bytes = build_v5_shared_rules().encode("utf-8")

    frozen_hashes = {
        "runnerScript": str(runner_path.relative_to(REPO_ROOT)).replace("\\", "/"),
        "runnerScriptSha256": bench.sha256_hex(runner_path.read_bytes()),
        "manifestFile": m_path.name,
        "manifestVersion": manifest.get("manifestVersion"),
        "manifestSha256": m_sha,
        "taxonomyVersion": PILOT_3CLASS_V5_TAXONOMY_VERSION,
        "sharedRulesSha256": bench.sha256_hex(rules_bytes),
        "systemPromptSha256": bench.sha256_hex(sys_bytes),
        "stage1PromptSha256": bench.sha256_hex(p_stage1.encode("utf-8")),
        "stage2A2TemplateSha256": bench.sha256_hex(p_a2_tpl.encode("utf-8")),
        "stage2CTemplateSha256": bench.sha256_hex(p_c_tpl.encode("utf-8")),
        "responseSchemaName": PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"],
        "responseSchemaSha256": bench.sha256_hex(schema_bytes),
        "bSummarySha256": b_reused_meta["bSummarySha256"],
        "bPredictionsSha256": b_reused_meta["bPredictionsSha256"],
        "bModelSha256": b_reused_meta["bModelSha256"],
    }
    composite_sha = bench.sha256_hex(
        json.dumps(frozen_hashes, sort_keys=True, ensure_ascii=False).encode("utf-8")
    )
    frozen_hashes["runnerConfigCompositeSha256"] = composite_sha

    ask_total = sum(1 for c in cases if c.get("pilot_status") == "ASK")
    preflight_cmd = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_aba2c_v5.py preflight "
        f"--frozen-config {out_dir.resolve().relative_to(REPO_ROOT)}\\frozen-runner-config.json"
    )
    live_cmd_template = (
        f"services\\ai-service\\.venv\\Scripts\\python.exe tools\\pilot_3class_aba2c_v5.py live "
        f"--run-id live-aba2c-v5-gpt41mini-YYYYMMDD --model {model_id} --detail high "
        f"--max-requests {budget['hardRequestCapWithRetryHeadroom']} "
        f"--max-budget-usd {budget['recommendedStandaloneHardUsdCap']:.2f} "
        f"--out-dir reports\\evaluation\\exercise-image\\pilot-3class-20261202\\live-aba2c-gpt41mini-YYYYMMDD "
        f"--execute-live --confirm-live-budget-approved"
    )

    freeze_obj = {
        "schemaVersion": "pilot-3class-aba2c-v5-frozen-config-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "liveExecutionEnabled": False,
        "paidApiCalled": False,
        "totalCases": len(cases),
        "counts": manifest.get("counts", {}),
        "askEvaluationCaveat": f"askTotal = {ask_total}; additional ASK collection deferred, so ASK defer capability CANNOT be evaluated yet.",
        "pinnedModel": model_id,
        "imageDetail": "high",
        "frozenHashes": frozen_hashes,
        "budgetEstimate": budget,
        "commands": {
            "preflightCommand": preflight_cmd,
            "liveCommandTemplateNotAuthorizedYet": live_cmd_template,
        },
    }
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_json(out_dir / "frozen-runner-config.json", freeze_obj)

    md_lines = [
        "# Freeze Config A / B / A2 / C — Pilot 3 Bài `v5-dev` (`134` ảnh, Chưa Chạy Live)",
        "",
        f"> **Composite Hash:** `{composite_sha}` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**",
        f"> **ASK Caveat:** `askTotal = {ask_total}` (tạm hoãn thu thập thêm ASK; **không đánh giá được khả năng ASK**).",
        "",
        "## 1. Hashes đóng băng (Runner / Manifest v5 / Prompt v2 / Schema / B Replay)",
        "",
        "| Thành phần | Giá trị / SHA-256 |",
        "|---|---|",
    ]
    for k, v in frozen_hashes.items():
        md_lines.append(f"| `{k}` | `{v}` |")
    md_lines.extend(
        [
            "",
            "## 2. Dự Toán Ngân Sách `gpt-4.1-mini-2025-04-14` (`N = 134`, `640×640`, `detail = high`, `max_completion_tokens = 300`)",
            "",
            f"- **Đơn giá:** Input `${budget['pricingUsdPer1M']['input']}/1M` · Cached `${budget['pricingUsdPer1M']['cached_input']}/1M` · Output `${budget['pricingUsdPer1M']['output']}/1M`.",
            f"- **Image tokens/call (`640×640`):** `{budget['imageTokensPerCall']}` | **Worst prompt tokens/call:** `{budget['worstPromptTokensPerCall']}` (text bound `{budget['worstTextTokensBound']}`).",
            f"- **Số call danh nghĩa (`A=N` + `A2<=N` + `C<=N`, `B=0`):** min `{budget['nominalCallsMinConsensus100Pct']}` (100% đồng thuận) → max **`{budget['nominalCallsMaxDisagreement100Pct']}`** (0% đồng thuận).",
            f"- **Cap request cứng (+15% retry headroom):** **`{budget['hardRequestCapWithRetryHeadroom']}`** requests (cộng 0–1 `GET /v1/models/{model_id}` miễn phí ngoài ledger).",
            f"- **Chi phí danh nghĩa kỳ vọng (`134..402` calls):** `${budget['expectedNominalUsdRange'][0]:.4f}` – `${budget['expectedNominalUsdRange'][1]:.4f}`.",
            f"- **Worst-case tại cap `{budget['hardRequestCapWithRetryHeadroom']}` req:** **`${budget['worstCaseAtHardRequestCapUsd']:.4f}`** (uncapped 100% retry `804` req = `${budget['uncapped100PctRetryWorstUsd']:.4f}`).",
            f"- **Hard USD cap đề xuất (standalone):** **`${budget['recommendedStandaloneHardUsdCap']:.2f}`**.",
            "",
            "## 3. Lệnh Preflight (0-cost) & Mẫu Lệnh Live (Chờ xác nhận riêng)",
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
    )
    bench._atomic_write_text(out_dir / "frozen-runner-config.md", "\n".join(md_lines))
    return freeze_obj


def run_v5_aba2c_preflight(
    *,
    frozen_config_path: Path = DEFAULT_V5_FROZEN_DIR / "frozen-runner-config.json",
    manifest_path: Path = DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = DEFAULT_V5_B_PREDICTIONS_PATH,
) -> dict[str, Any]:
    """Zero-cost preflight validating frozen hashes, v2 parity, B CPU v5 hashes, and all 134 disk images."""
    fcfg = json.loads(frozen_config_path.resolve().read_bytes().decode("utf-8"))
    fh = fcfg["frozenHashes"]

    m_bytes = manifest_path.resolve().read_bytes()
    m_sha = bench.sha256_hex(m_bytes)
    assert m_sha == fh["manifestSha256"], f"manifestSha256 drift: {m_sha} != {fh['manifestSha256']}"
    runner_sha = bench.sha256_hex(Path(__file__).resolve().read_bytes())
    assert runner_sha == fh["runnerScriptSha256"], f"runnerScriptSha256 drift: {runner_sha} != {fh['runnerScriptSha256']}"

    _assert_v5_schema_valid()
    schema_sha = bench.sha256_hex(
        json.dumps(PILOT_3CLASS_V5_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
    )
    assert schema_sha == fh["responseSchemaSha256"], "responseSchemaSha256 drift"
    assert bench.sha256_hex(build_v5_shared_rules().encode("utf-8")) == fh["sharedRulesSha256"], "sharedRulesSha256 drift"
    assert bench.sha256_hex(PILOT_3CLASS_V5_SYSTEM_PROMPT.encode("utf-8")) == fh["systemPromptSha256"], "systemPromptSha256 drift"
    assert bench.sha256_hex(build_v5_stage1_prompt().encode("utf-8")) == fh["stage1PromptSha256"], "stage1PromptSha256 drift"

    manifest = json.loads(m_bytes.decode("utf-8"))
    cases = list(manifest.get("cases", []))
    b_by_id, b_meta = p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        expected_model_sha256=p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )
    assert b_meta["bSummarySha256"] == fh["bSummarySha256"]
    assert b_meta["bPredictionsSha256"] == fh["bPredictionsSha256"]

    sample_s1 = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"}
    p_a2_tpl, p_c_tpl = _assert_v5_stage2_parity(sample_s1, b_by_id[str(cases[0]["case_id"])])
    assert bench.sha256_hex(p_a2_tpl.encode("utf-8")) == fh["stage2A2TemplateSha256"]
    assert bench.sha256_hex(p_c_tpl.encode("utf-8")) == fh["stage2CTemplateSha256"]

    verified_imgs = 0
    for c in cases:
        img_p = p3._resolve_case_disk_image_path(
            c,
            d1_root=c2c.DEFAULT_D1_ROOT,
            d2_root=c2c.DEFAULT_D2_ROOT,
            external_review_dir=c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
            prev_coco_root=c2c.DEFAULT_PREV_COCO_ROOT,
            ask_external_review_dir=p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
        )
        assert img_p is not None and img_p.is_file(), f"Missing image {c['case_id']}"
        assert bench.sha256_hex(img_p.read_bytes()) == str(c["image_sha256"]).lower()
        verified_imgs += 1

    return {
        "preflightPassed": True,
        "verifiedCases": verified_imgs,
        "runnerConfigCompositeSha256": fh["runnerConfigCompositeSha256"],
        "bPredictionsSha256": b_meta["bPredictionsSha256"],
        "paidApiCalled": False,
        "askTotal": sum(1 for c in cases if c.get("pilot_status") == "ASK"),
    }


def _make_full_v5_mock_transport(manifest_cases: list[dict[str, Any]]) -> Any:
    """Deterministic MockTransport exercising consensus skip, disagreement routing, A2 vs C, and retries."""
    import httpx

    state = {"idx": 0}
    seen_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal seen_calls
        seen_calls += 1
        body = json.loads(request.content.decode("utf-8"))
        assert body["response_format"]["json_schema"]["name"] == PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"]
        assert body["messages"][0]["content"] == PILOT_3CLASS_V5_SYSTEM_PROMPT
        prompt_text = body["messages"][1]["content"][0]["text"]

        if "Independent Step-1 visual assessment:" not in prompt_text:
            # Stage 1 (Arm A)
            c = manifest_cases[state["idx"]]
            state["idx"] += 1
            for m in _B_LEAK_MARKERS:
                assert m not in prompt_text.lower(), f"B leak in Stage 1 prompt: {m}"
            ps = c["pilot_status"]
            pl = c["pilot_label"]
            if ps == "SUPPORTED":
                # Keep squats mostly right, flip a small deterministic subset wrong so Stage 2 triggers & tests fixes
                if int(seen_calls) % 9 == 0:
                    payload = {
                        "observed_exercise": "mock_stage1_error_bent_torso",
                        "reasoning_brief": "Mock Stage-1 error for testing second-pass routing.",
                        "decision": "OUT_OF_SCOPE",
                        "predicted_label": None,
                        "out_of_scope_detail": "mock_mislabeled_squat",
                        "ask_reason": None,
                        "top3": [{"label": "OUT_OF_SCOPE", "score": 0.6}],
                    }
                else:
                    payload = {
                        "observed_exercise": f"mock_{pl}",
                        "reasoning_brief": "Mock clear supported exercise.",
                        "decision": "SUPPORTED",
                        "predicted_label": pl,
                        "out_of_scope_detail": None,
                        "ask_reason": None,
                        "top3": [{"label": pl, "score": 0.9}],
                    }
            elif ps == "ASK":
                payload = {
                    "observed_exercise": "mock_indeterminate_locked_arms",
                    "reasoning_brief": "Mock indeterminate static high plank vs top push-up.",
                    "decision": "ASK",
                    "predicted_label": None,
                    "out_of_scope_detail": None,
                    "ask_reason": "indistinguishable_static_frame",
                    "top3": [{"label": "plank", "score": 0.5}],
                }
            else:
                ooc_sub = str(pl).split(":", 1)[-1]
                payload = {
                    "observed_exercise": f"mock_unsupported_{ooc_sub}",
                    "reasoning_brief": "Mock clear unsupported posture.",
                    "decision": "OUT_OF_SCOPE",
                    "predicted_label": None,
                    "out_of_scope_detail": ooc_sub,
                    "ask_reason": None,
                    "top3": [{"label": "OUT_OF_SCOPE", "score": 0.85}],
                }
        elif "No external classifier output is provided in this control arm." in prompt_text:
            # Stage 2 A2 (blind)
            for m in _B_LEAK_MARKERS:
                assert m not in prompt_text.lower(), f"B leak in A2 prompt: {m}"
            if "mock_stage1_error_bent_torso" in prompt_text:
                payload = {
                    "observed_exercise": "mock_a2_recovered_squat",
                    "reasoning_brief": "Mock A2 re-inspection spots squat knees & feet.",
                    "decision": "SUPPORTED",
                    "predicted_label": "squat",
                    "out_of_scope_detail": None,
                    "ask_reason": None,
                    "top3": [{"label": "squat", "score": 0.82}],
                }
            elif "mock_unsupported_side_plank" in prompt_text:
                payload = {
                    "observed_exercise": "mock_lateral_side_plank",
                    "reasoning_brief": "Mock A2 confirms lateral side plank is OUT_OF_SCOPE.",
                    "decision": "OUT_OF_SCOPE",
                    "predicted_label": None,
                    "out_of_scope_detail": "side_plank",
                    "ask_reason": None,
                    "top3": [{"label": "OUT_OF_SCOPE", "score": 0.9}],
                }
            else:
                payload = {
                    "observed_exercise": "mock_a2_keep_stage1",
                    "reasoning_brief": "Mock A2 confirms Stage 1 posture.",
                    "decision": "SUPPORTED" if "decision=SUPPORTED, predicted_label=plank" in prompt_text else (
                        "SUPPORTED" if "decision=SUPPORTED, predicted_label=push-up" in prompt_text else (
                            "ASK" if "decision=ASK" in prompt_text else "OUT_OF_SCOPE"
                        )
                    ),
                    "predicted_label": "plank" if "predicted_label=plank" in prompt_text else (
                        "push-up" if "predicted_label=push-up" in prompt_text else None
                    ),
                    "out_of_scope_detail": None if ("predicted_label=plank" in prompt_text or "predicted_label=push-up" in prompt_text or "decision=ASK" in prompt_text) else "ooc_other",
                    "ask_reason": "indistinguishable_static_frame" if "decision=ASK" in prompt_text else None,
                    "top3": [{"label": "plank", "score": 0.7}],
                }
        else:
            # Stage 2 C (with B)
            assert "Auxiliary local classifier IMAGE-001" in prompt_text
            if "decision=ASK" in prompt_text:
                payload = {
                    "observed_exercise": "mock_c_keep_ask",
                    "reasoning_brief": "Mock C retains ASK despite IMAGE-001 top-1.",
                    "decision": "ASK",
                    "predicted_label": None,
                    "out_of_scope_detail": None,
                    "ask_reason": "indistinguishable_static_frame",
                    "top3": [{"label": "plank", "score": 0.5}],
                }
            elif "decision=SUPPORTED, predicted_label=plank" in prompt_text or "decision=SUPPORTED, predicted_label=push-up" in prompt_text:
                lbl = "plank" if "predicted_label=plank" in prompt_text else "push-up"
                payload = {
                    "observed_exercise": f"mock_c_{lbl}",
                    "reasoning_brief": "Mock C keeps visual evidence over conflicting B.",
                    "decision": "SUPPORTED",
                    "predicted_label": lbl,
                    "out_of_scope_detail": None,
                    "ask_reason": None,
                    "top3": [{"label": lbl, "score": 0.88}],
                }
            elif "decision=SUPPORTED, predicted_label=squat" in prompt_text or "mock_stage1_error_bent_torso" in prompt_text:
                payload = {
                    "observed_exercise": "mock_c_squat",
                    "reasoning_brief": "Mock C keeps squat despite B outside-19 label.",
                    "decision": "SUPPORTED",
                    "predicted_label": "squat",
                    "out_of_scope_detail": None,
                    "ask_reason": None,
                    "top3": [{"label": "squat", "score": 0.88}],
                }
            else:
                payload = {
                    "observed_exercise": "mock_c_ooc",
                    "reasoning_brief": "Mock C resists OOC overconfidence from IMAGE-001.",
                    "decision": "OUT_OF_SCOPE",
                    "predicted_label": None,
                    "out_of_scope_detail": "ooc_mock",
                    "ask_reason": None,
                    "top3": [{"label": "OUT_OF_SCOPE", "score": 0.88}],
                }

        return httpx.Response(
            200,
            headers={"x-request-id": f"mock-v5-{seen_calls:04d}"},
            json={
                "model": f"mock-{DEFAULT_PINNED_SNAPSHOT_MODEL}",
                "usage": {
                    "prompt_tokens": 1150,
                    "completion_tokens": 95,
                    "prompt_tokens_details": {"cached_tokens": 0},
                },
                "choices": [{"message": {"content": json.dumps(payload)}}],
            },
        )

    return httpx.MockTransport(handler)


def run_v5_aba2c_mock_eval(
    *,
    manifest_path: Path = DEFAULT_V5_MANIFEST_PATH,
    b_summary_path: Path = DEFAULT_V5_B_SUMMARY_PATH,
    b_predictions_path: Path = DEFAULT_V5_B_PREDICTIONS_PATH,
    out_dir: Path = DEFAULT_V5_MOCK_OUT_DIR,
    model_id: str = DEFAULT_PINNED_SNAPSHOT_MODEL,
) -> dict[str, Any]:
    """Run full 134-case offline MockTransport A / B / A2 / C verification."""
    out_dir_res = out_dir.resolve()
    for stale in ("budget-state.json", "attempts.jsonl"):
        p = out_dir_res / stale
        if p.is_file():
            p.unlink()
    manifest = json.loads(manifest_path.resolve().read_bytes().decode("utf-8"))
    transport = _make_full_v5_mock_transport(list(manifest["cases"]))
    budget = estimate_v5_aba2c_budget(n_cases=len(manifest["cases"]), model_id=model_id, detail="high")
    return run_3class_aba2c_experiment(
        manifest_path=manifest_path,
        b_summary_path=b_summary_path,
        b_predictions_path=b_predictions_path,
        out_dir=out_dir,
        run_id="mock-aba2c-v5-134",
        model_id=model_id,
        image_detail="high",
        max_requests=budget["hardRequestCapWithRetryHeadroom"],
        max_budget_usd=budget["recommendedStandaloneHardUsdCap"],
        transport=transport,
        resume=False,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pilot 3-class v5-dev synchronized v2 A/B/A2/C runner")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_frz = sub.add_parser("freeze", help="Freeze v5 manifest, synced v2 prompt/schema, B replay & budget")
    p_frz.add_argument("--manifest", type=Path, default=DEFAULT_V5_MANIFEST_PATH)
    p_frz.add_argument("--b-summary", type=Path, default=DEFAULT_V5_B_SUMMARY_PATH)
    p_frz.add_argument("--b-predictions", type=Path, default=DEFAULT_V5_B_PREDICTIONS_PATH)
    p_frz.add_argument("--out-dir", type=Path, default=DEFAULT_V5_FROZEN_DIR)
    p_frz.add_argument("--model", type=str, default=DEFAULT_PINNED_SNAPSHOT_MODEL)

    p_pre = sub.add_parser("preflight", help="Run zero-cost preflight verification against frozen v5 config")
    p_pre.add_argument("--frozen-config", type=Path, default=DEFAULT_V5_FROZEN_DIR / "frozen-runner-config.json")
    p_pre.add_argument("--manifest", type=Path, default=DEFAULT_V5_MANIFEST_PATH)
    p_pre.add_argument("--b-summary", type=Path, default=DEFAULT_V5_B_SUMMARY_PATH)
    p_pre.add_argument("--b-predictions", type=Path, default=DEFAULT_V5_B_PREDICTIONS_PATH)

    p_mock = sub.add_parser("mock-eval", help="Run full 134-case offline MockTransport A/B/A2/C verification")
    p_mock.add_argument("--manifest", type=Path, default=DEFAULT_V5_MANIFEST_PATH)
    p_mock.add_argument("--b-summary", type=Path, default=DEFAULT_V5_B_SUMMARY_PATH)
    p_mock.add_argument("--b-predictions", type=Path, default=DEFAULT_V5_B_PREDICTIONS_PATH)
    p_mock.add_argument("--out-dir", type=Path, default=DEFAULT_V5_MOCK_OUT_DIR)
    p_mock.add_argument("--model", type=str, default=DEFAULT_PINNED_SNAPSHOT_MODEL)

    p_live = sub.add_parser("live", help="Guarded live A/B/A2/C runner (FAILS CLOSED without explicit flags)")
    p_live.add_argument("--manifest", type=Path, default=DEFAULT_V5_MANIFEST_PATH)
    p_live.add_argument("--b-summary", type=Path, default=DEFAULT_V5_B_SUMMARY_PATH)
    p_live.add_argument("--b-predictions", type=Path, default=DEFAULT_V5_B_PREDICTIONS_PATH)
    p_live.add_argument("--frozen-config", type=Path, default=DEFAULT_V5_FROZEN_DIR / "frozen-runner-config.json")
    p_live.add_argument("--out-dir", type=Path, required=True)
    p_live.add_argument("--run-id", type=str, required=True)
    p_live.add_argument("--model", type=str, default=DEFAULT_PINNED_SNAPSHOT_MODEL)
    p_live.add_argument("--detail", choices=["low", "high"], default="high")
    p_live.add_argument("--max-requests", type=int, default=463)
    p_live.add_argument("--max-budget-usd", type=float, default=1.00)
    p_live.add_argument("--execute-live", action="store_true")
    p_live.add_argument("--confirm-live-budget-approved", action="store_true")

    args = parser.parse_args(argv)
    if args.cmd == "freeze":
        res = freeze_v5_aba2c_config(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
            model_id=args.model,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "preflight":
        res = run_v5_aba2c_preflight(
            frozen_config_path=args.frozen_config,
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "mock-eval":
        res = run_v5_aba2c_mock_eval(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
            model_id=args.model,
        )
        print(json.dumps(res["routingAndCalls"], indent=2, ensure_ascii=False))
        print(json.dumps(res["pairedComparisons"], indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "live":
        if not (args.execute_live and args.confirm_live_budget_approved):
            raise bench.LiveApiDisabledError(
                "Refusing live run: pass BOTH --execute-live AND --confirm-live-budget-approved."
            )
        run_v5_aba2c_preflight(
            frozen_config_path=args.frozen_config,
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
        )
        res = run_3class_aba2c_experiment(
            manifest_path=args.manifest,
            b_summary_path=args.b_summary,
            b_predictions_path=args.b_predictions,
            out_dir=args.out_dir,
            run_id=args.run_id,
            model_id=args.model,
            image_detail=args.detail,
            max_requests=args.max_requests,
            max_budget_usd=args.max_budget_usd,
            allow_live_api=True,
            confirm_live_budget_approved=True,
            resume=True,
        )
        print(json.dumps(res["routingAndCalls"], indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
