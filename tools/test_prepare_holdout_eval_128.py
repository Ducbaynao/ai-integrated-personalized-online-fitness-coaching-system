"""Unit tests for 128-image Holdout Wave 1+2 offline preparation."""

from __future__ import annotations

import json
import sys
from pathlib import Path

_TOOLS_DIR = Path(__file__).resolve().parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import pilot_3class_aba2c_v5 as v5
import pilot_3class_v2_1_exp as v21
import prepare_holdout_eval_128 as prep


def test_pass_criteria_counts_match_128_denominators() -> None:
    counts = {
        "totalCases": 128,
        "supportedTotal": 72,
        "supportedByClass": {"plank": 31, "push-up": 11, "squat": 30},
        "outOfScopeTotal": 56,
        "outOfScopeByLabel": {"OUT_OF_SCOPE:side_plank": 15, "OUT_OF_SCOPE:lunge": 12},
    }
    res = prep._compute_pass_criteria_counts(counts)
    th = res["thresholds"]
    assert th["knownTop1MinCorrectCases"] == 62
    assert th["plankMinCorrectCases"] == 26
    assert th["pushUpMinCorrectCases"] == 10
    assert th["squatMinCorrectCases"] == 25
    assert th["oocMaxFalseAcceptCases"] == 2
    assert th["oocRejectionMinCorrectCases"] == 54
    assert th["sidePlankMaxFalseAcceptCases"] == 0
    assert th["lungeWatchMaxFalseAcceptCases"] == 2


def test_holdout_128_frozen_artifacts_and_parity() -> None:
    manifest = json.loads(prep.DEFAULT_HOLDOUT_MANIFEST_PATH.read_text(encoding="utf-8"))
    assert manifest["counts"]["totalCases"] == 128
    assert manifest["counts"]["uniqueImageSha256"] == 128
    assert manifest["counts"]["supportedByClass"] == {"plank": 31, "push-up": 11, "squat": 30}
    assert manifest["counts"]["outOfScopeTotal"] == 56
    assert manifest["counts"]["askTotal"] == 0
    assert manifest["reviewerCount"] == 1
    assert manifest["trainProvenanceStatus"] == "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"

    frozen = json.loads((prep.DEFAULT_HOLDOUT_FROZEN_DIR / "frozen-runner-config.json").read_text(encoding="utf-8"))
    exec_v2 = json.loads(prep.DEFAULT_EXEC_V2_FROZEN_JSON.read_text(encoding="utf-8"))
    fh, efh = frozen["frozenHashes"], exec_v2["frozenHashes"]
    for key in (
        "runnerScriptSha256",
        "sharedRulesSha256",
        "systemPromptSha256",
        "stage1PromptSha256",
        "stage2A2TemplateSha256",
        "responseSchemaSha256",
        "executionPolicySha256",
    ):
        assert fh[key] == efh[key], f"Frozen hash drift on {key}"

    # Verify A2 prompt never leaks Arm B outputs and maintains parity with C
    first_b = json.loads(
        (prep.DEFAULT_HOLDOUT_B_OUT_DIR / "predictions.jsonl").read_text(encoding="utf-8").splitlines()[0]
    )
    a2_prompt, c_prompt = v21._assert_v2_1_stage2_parity(
        {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "sample_obs"},
        first_b,
    )
    v5._assert_v5_prompt_security(arm_step="stage2_a2", prompt_text=a2_prompt, case={"case_id": "test"})
    v5._assert_v5_prompt_security(arm_step="stage2_c", prompt_text=c_prompt, case={"case_id": "test"})
    assert a2_prompt != c_prompt
    assert str(first_b.get("raw_top1_label") or first_b.get("b_top1") or "") in c_prompt
