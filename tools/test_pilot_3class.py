"""Unit tests for tools/pilot_3class.py (0 paid APIs, offline verification)."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import sys
from pathlib import Path
from typing import Any

import httpx
import pytest
from PIL import Image

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT / "tools"))

import exercise_image_benchmark as bench
import pilot_3class as p3


def _make_fake_wave_a_v2_manifest(tmp_path: Path) -> tuple[Path, Path, dict[str, str]]:
    img_dir = tmp_path / "ext_review" / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    cases: list[dict[str, Any]] = []
    sha_by_id: dict[str, str] = {}
    idx = 1

    def _add(gt: str, ev: str) -> None:
        nonlocal idx
        cid = f"c2cand-{idx:03d}"
        raw_bytes = f"fake-jpeg-{cid}-{gt}".encode()
        sha = hashlib.sha256(raw_bytes).hexdigest()
        (img_dir / f"{cid}.jpg").write_bytes(raw_bytes)
        sha_by_id[sha] = cid
        cases.append(
            {
                "case_id": cid,
                "image_sha256": sha,
                "protected_uri": f"D2/train/{idx:04d}.jpg",
                "source_group": f"sg_{idx:03d}",
                "split": "dev",
                "ground_truth": gt,
                "evaluability": ev,
                "user_confirmed": True,
                "provisional_unreviewed": False,
                "slice_tags": ["cohort2_wave_a_v2_reviewed"],
            }
        )
        idx += 1

    for _ in range(13):
        _add("plank", "KNOWN_IN_CATALOG")
    for _ in range(16):
        _add("push-up", "KNOWN_IN_CATALOG")
    for _ in range(16):
        _add("squat", "KNOWN_IN_CATALOG")
    for _ in range(8):
        _add("OUT_OF_CATALOG:lunge", "OUT_OF_CATALOG")
    for _ in range(6):
        _add("OUT_OF_CATALOG:jumping_jacks", "OUT_OF_CATALOG")
    for _ in range(6):
        _add("OUT_OF_CATALOG:crunches", "OUT_OF_CATALOG")
    _add("OUT_OF_CATALOG:standing", "OUT_OF_CATALOG")
    _add("OUT_OF_CATALOG:superman", "OUT_OF_CATALOG")

    manifest_path = tmp_path / "cohort2-wave-a-manifest-v2-reviewed.json"
    manifest_path.write_text(json.dumps({"cases": cases}), encoding="utf-8")
    return manifest_path, tmp_path / "ext_review", sha_by_id


class _FakePredictor:
    model_sha256 = "f" * 64
    load_count = 1
    device = "cpu"

    def __init__(self, behaviors: dict[str, Any]) -> None:
        self.behaviors = behaviors

    def predict_bytes(self, image_bytes: bytes) -> dict[str, Any]:
        sha = hashlib.sha256(image_bytes).hexdigest()
        action = self.behaviors[sha]
        if isinstance(action, Exception):
            raise action
        if action == "INVALID":
            return {"top3": []}
        return {"scoreType": "uncalibrated_softmax", "top3": action}


def test_build_run_baseline_and_abc_spec_keep_67_and_score_outside19_and_errors_honestly(
    tmp_path: Path,
) -> None:
    src_manifest, ext_review, _ = _make_fake_wave_a_v2_manifest(tmp_path)
    out_dir = tmp_path / "pilot3"

    receipt = p3.build_3class_pilot_manifest(
        source_manifest_path=src_manifest,
        out_dir=out_dir,
        d1_root=None,
        d2_root=None,
        external_review_dir=ext_review,
    )
    assert receipt["counts"]["totalCases"] == 67
    assert receipt["counts"]["supportedByClass"] == {"plank": 13, "push-up": 16, "squat": 16}
    assert receipt["counts"]["outOfScopeTotal"] == 22
    assert receipt["counts"]["askTotal"] == 0

    pilot_manifest = json.loads((out_dir / "pilot-3class-manifest-v1.json").read_text(encoding="utf-8"))
    assert pilot_manifest["isUnseenHoldout"] is False
    assert pilot_manifest["droppedFromWaveA"] == 0
    assert (out_dir / "minimum-addition-checklist.json").is_file()

    # Craft deterministic predictions across all 67 cases:
    # - plank (c2cand-001..013):
    #     001..010 -> correct plank
    #     011 -> outside-19 "chest fly machine" (even though top2 is plank 0.30! Must NOT renorm, MUST count FN!)
    #     012 -> confused with push-up
    #     013 -> TimeoutError (must remain in denominator of 13!)
    # - push-up (014..029):
    #     014..028 -> push-up (15)
    #     029 -> INVALID payload (must remain in denominator of 16!)
    # - squat (030..045):
    #     all 16 -> squat (16)
    # - OOC (046..067, 22 cases):
    #     046, 047 -> false accept as plank!
    #     048..067 (20) -> outside-19 "russian twist" -> maps to OUT_OF_SCOPE
    behaviors: dict[str, Any] = {}
    for c in pilot_manifest["cases"]:
        cid = c["case_id"]
        sha = c["image_sha256"]
        n = int(cid.split("-")[1])
        if 1 <= n <= 10:
            behaviors[sha] = [
                {"label": "plank", "score": 0.90},
                {"label": "push-up", "score": 0.05},
                {"label": "squat", "score": 0.01},
            ]
        elif n == 11:
            behaviors[sha] = [
                {"label": "chest fly machine", "score": 0.55},
                {"label": "plank", "score": 0.30},
                {"label": "push-up", "score": 0.05},
            ]
        elif n == 12:
            behaviors[sha] = [
                {"label": "push-up", "score": 0.70},
                {"label": "plank", "score": 0.20},
                {"label": "squat", "score": 0.02},
            ]
        elif n == 13:
            behaviors[sha] = TimeoutError("simulated timeout")
        elif 14 <= n <= 28:
            behaviors[sha] = [
                {"label": "push-up", "score": 0.85},
                {"label": "plank", "score": 0.08},
                {"label": "squat", "score": 0.02},
            ]
        elif n == 29:
            behaviors[sha] = "INVALID"
        elif 30 <= n <= 45:
            behaviors[sha] = [
                {"label": "squat", "score": 0.92},
                {"label": "deadlift", "score": 0.04},
                {"label": "plank", "score": 0.01},
            ]
        elif n in (46, 47):
            behaviors[sha] = [
                {"label": "plank", "score": 0.88},
                {"label": "squat", "score": 0.05},
                {"label": "push-up", "score": 0.02},
            ]
        else:
            behaviors[sha] = [
                {"label": "russian twist", "score": 0.75},
                {"label": "leg raises", "score": 0.15},
                {"label": "plank", "score": 0.02},
            ]

    summary = p3.run_3class_image001_offline_baseline(
        manifest_path=out_dir / "pilot-3class-manifest-v1.json",
        out_dir=out_dir / "offline-baseline",
        d1_root=None,
        d2_root=None,
        external_review_dir=ext_review,
        predictor=_FakePredictor(behaviors),
    )
    m = summary["metrics"]
    assert m["denominators"] == {
        "totalCases": 67,
        "supportedKnownCases": 45,
        "outOfScopeCases": 22,
        "askCases": 0,
    }
    assert m["operational"]["okCases"] == 65
    assert m["operational"]["timeoutCount"] == 1
    assert m["operational"]["invalidOutputCount"] == 1
    assert m["operational"]["failedTotal"] == 2

    km = m["scope3ClassKnownMetrics"]
    # Known correct = 10 plank + 15 push-up + 16 squat = 41 / 45
    assert km["knownCorrectCount"] == 41
    assert km["knownTotal"] == 45
    assert km["knownAnsweredInScopeCount"] == 42  # 45 - 1 outside19 - 1 timeout - 1 invalid
    assert km["knownRejectedViaOutside19Count"] == 1
    assert km["knownOperationalFailedCount"] == 2
    assert abs(km["knownTop1Accuracy"] - 41 / 45) < 1e-5
    assert abs(km["knownCoverage"] - 42 / 45) < 1e-5
    assert abs(km["knownSelectiveAccuracy"] - 41 / 42) < 1e-5

    # Outside-19 on plank (n=11) was NOT counted correct and landed in OUTSIDE_19_AS_OOC column
    cm = m["confusionMatrix"]["matrix"]
    assert cm["plank"]["plank"] == 10
    assert cm["plank"]["push-up"] == 1
    assert cm["plank"]["OUTSIDE_19_AS_OOC"] == 1
    assert cm["plank"]["OP_ERROR"] == 1
    assert cm["push-up"]["OP_ERROR"] == 1
    assert cm["OUT_OF_SCOPE"]["plank"] == 2
    assert cm["OUT_OF_SCOPE"]["OUTSIDE_19_AS_OOC"] == 20

    om = m["outOfScopeMetrics"]
    assert om["oocFalseAcceptanceCount"] == 2
    assert om["oocMappedToOutOfScopeFromOther19Count"] == 20
    assert abs(om["oocFalseAcceptanceRate"] - 2 / 22) < 1e-5
    assert m["raw22ClassSummary"]["knownPredictedOutside3ClassLabels"] == {"chest fly machine": 1}

    spec = p3.prepare_3class_abc_comparison_spec(
        manifest_path=out_dir / "pilot-3class-manifest-v1.json",
        baseline_summary_path=out_dir / "offline-baseline/summary.json",
        out_dir=out_dir / "comparison-abc-spec",
    )
    assert spec["arms"]["C"]["seesImage"] is True
    assert "C-text" in spec["arms"]["C"]["explicitDistinctionFromCurrentCode"]
    assert (out_dir / "comparison-abc-spec/abc-comparison-protocol.md").is_file()

    # Verify prior baseline SHA consistency check on overlapping cases
    prior_preds = out_dir / "offline-baseline/predictions.jsonl"
    v3_summary = p3.run_3class_image001_offline_baseline(
        manifest_path=out_dir / "pilot-3class-manifest-v1.json",
        out_dir=out_dir / "offline-baseline-check",
        d1_root=None,
        d2_root=None,
        external_review_dir=ext_review,
        prev_coco_root=None,
        ask_external_review_dir=None,
        compare_prior_predictions_path=prior_preds,
        predictor=_FakePredictor(behaviors),
    )
    chk = v3_summary["priorBaselineShaConsistencyCheck"]
    assert chk["matchedByShaCount"] == 67
    assert chk["rawTop1LabelMismatches"] == 0
    assert chk["scopeDecisionMismatches"] == 0


def test_freeze_abc_protocol_and_apply_ask_review(tmp_path: Path) -> None:
    import csv

    v2_manifest_path = tmp_path / "pilot-3class-manifest-v2-dev.json"
    v2_cases = [
        {
            "case_id": "c2cand-001",
            "image_sha256": "a" * 64,
            "source_group": "sg_1",
            "pilot_status": "SUPPORTED",
            "pilot_label": "plank",
        },
        {
            "case_id": "p3dev-sp-001",
            "image_sha256": "b" * 64,
            "source_group": "sg_2",
            "pilot_status": "OUT_OF_SCOPE",
            "pilot_label": "OUT_OF_SCOPE:side_plank",
        },
    ]
    v2_manifest_path.write_text(json.dumps({"cases": v2_cases}), encoding="utf-8")

    proto = p3.freeze_3class_abc_protocol(
        manifest_path=v2_manifest_path,
        baseline_summary_path=None,
        out_dir=tmp_path / "frozen",
    )
    assert proto["paidApiCalled"] is False
    assert proto["liveExecutionStatus"] == "FROZEN_NOT_EXECUTED_LIVE_ENABLED_FALSE"
    assert "OUT_OF_SCOPE" in proto["prompts"]["armA_v1"]
    assert "ASK" in proto["prompts"]["armA_v1"]
    assert "C - A" in proto["armsDefinition"]["C"]["incrementalValueRequirement"]
    assert proto["frozenHashes"]["devManifestSha256"]

    ask_prov_path = tmp_path / "ask-candidates-provisional.json"
    ask_prov_path.write_text(
        json.dumps(
            {
                "cases": [
                    {
                        "case_id": "p3ask-001",
                        "image_sha256": "c" * 64,
                        "source_group": "ask_sg_1",
                        "ground_truth": "AMBIGUOUS:needs_ask_review",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    rev_csv = tmp_path / "ask-reviewed.csv"
    with rev_csv.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(
            fh,
            fieldnames=[
                "case_id",
                "source_group",
                "user_decision",
                "user_confirmed_label",
                "user_confirmed_evaluability",
                "include_in_pilot",
                "reviewer_note",
            ],
        )
        w.writeheader()
        w.writerow(
            {
                "case_id": "p3ask-001",
                "source_group": "ask_sg_1",
                "user_decision": "EDIT_LABEL",
                "user_confirmed_label": "UNREADABLE:motion_blur_low_light",
                "user_confirmed_evaluability": "UNREADABLE",
                "include_in_pilot": "YES",
                "reviewer_note": "too blurry",
            }
        )

    res_v3 = p3.apply_3class_ask_review(
        v2_manifest_path=v2_manifest_path,
        ask_provisional_manifest_path=ask_prov_path,
        reviewed_csv_path=rev_csv,
        out_dir=tmp_path,
        d1_root=None,
        d2_root=None,
        prev_coco_root=None,
        ask_external_review_dir=None,
    )
    assert res_v3["counts"]["totalCases"] == 3
    assert res_v3["counts"]["askTotal"] == 1
    assert res_v3["duplicateChecks"] == {
        "duplicateImageSha256AfterMerge": 0,
        "duplicateSourceGroupsAfterMerge": 0,
    }
    assert (tmp_path / "manifest-v3-receipt.json").is_file()
    assert (tmp_path / "v3-review-and-gap-report.md").is_file()

    # Refreeze protocol on v3 and verify datasetScope reflects counts
    proto_v3 = p3.freeze_3class_abc_protocol(
        manifest_path=tmp_path / "pilot-3class-manifest-v3-dev.json",
        baseline_summary_path=None,
        out_dir=tmp_path / "frozen_v3",
    )
    assert proto_v3["datasetScope"]["manifestVersion"] == "3class-pilot-v3-dev"
    assert proto_v3["datasetScope"]["askSamplesInManifest"] == 1
    assert proto_v3["datasetScope"]["canEvaluateAskDeferPerformance"] is True
    assert "INDEPENDENT_VISION_LLM" in proto_v3["armsDefinition"]["C"]["stage1"]
    assert proto_v3["armsDefinition"]["C"]["costDeduplicationRule"]["reuseStage1AsA"] is True


def _make_abc_png_fixture(tmp_path: Path) -> dict[str, Any]:
    d1_root = tmp_path / "d1"
    (d1_root / "train").mkdir(parents=True, exist_ok=True)
    specs = [
        ("c2cand-001", "grp_001", "SUPPORTED", "plank"),
        ("c2cand-002", "grp_002", "SUPPORTED", "squat"),
        ("p3dev-003", "grp_003", "OUT_OF_SCOPE", "OUT_OF_SCOPE:side_plank"),
        ("c2cand-004", "grp_004", "SUPPORTED", "push-up"),
        ("c2cand-005", "grp_005", "SUPPORTED", "plank"),
    ]
    cases: list[dict[str, Any]] = []
    sha_to_cid: dict[str, str] = {}
    for i, (cid, sg, pstat, plabel) in enumerate(specs, start=1):
        img_path = d1_root / "train" / f"{cid}.png"
        img = Image.new("RGB", (64, 64), color=(20 * i, 40 * i, 60))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        raw = buf.getvalue()
        img_path.write_bytes(raw)
        img_sha = hashlib.sha256(raw).hexdigest()
        sha_to_cid[img_sha] = cid
        cases.append(
            {
                "case_id": cid,
                "source_group": sg,
                "protected_uri": f"D1/train/{cid}.png",
                "image_sha256": img_sha,
                "pilot_status": pstat,
                "pilot_label": plabel,
                "ground_truth": plabel,
                "v2_reviewed_ground_truth": plabel,
            }
        )

    manifest_path = tmp_path / "pilot-3class-manifest-v3-dev.json"
    manifest_obj = {
        "schemaVersion": "pilot-3class-manifest-v3-dev",
        "manifestVersion": "3class-pilot-v3-dev",
        "counts": {
            "totalCases": len(cases),
            "knownTotal": 4,
            "oocTotal": 1,
            "askTotal": 0,
        },
        "cases": cases,
    }
    manifest_bytes = json.dumps(manifest_obj, indent=2).encode("utf-8")
    manifest_path.write_bytes(manifest_bytes)
    manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()

    # Reused Arm B CPU v3 records with intentional high prior_b_cpu_latency_ms (5000ms)
    # to prove C executed latency never merges fake/replay B latency.
    b_rows = [
        ("SUPPORTED", "plank", "plank", 0.91),
        ("OUT_OF_SCOPE", None, "barbell biceps curl", 0.72),
        ("SUPPORTED", "push-up", "push-up", 0.80),
        ("OUT_OF_SCOPE", None, "jumping jacks", 0.65),
        ("OUT_OF_SCOPE", None, "russian twist", 0.61),
    ]
    b_dir = tmp_path / "b_v3"
    b_dir.mkdir(parents=True, exist_ok=True)
    b_summary_path = b_dir / "summary.json"
    b_predictions_path = b_dir / "predictions.jsonl"
    b_lines: list[str] = []
    for c, (s_dec, s_lbl, raw22_lbl, raw22_sc) in zip(cases, b_rows, strict=True):
        b_lines.append(
            json.dumps(
                {
                    "case_id": c["case_id"],
                    "source_group": c["source_group"],
                    "image_sha256": c["image_sha256"],
                    "pilot_status": c["pilot_status"],
                    "pilot_label": c["pilot_label"],
                    "operational_status": "OK",
                    "scoreType": "uncalibrated_softmax",
                    "raw_22_top1_label": raw22_lbl,
                    "raw_22_top1_score": raw22_sc,
                    "raw_22_top3": [{"label": raw22_lbl, "score": raw22_sc}],
                    "raw_22_in_3class": s_dec == "SUPPORTED",
                    "scope_decision": s_dec,
                    "scope_predicted_label": s_lbl,
                    "raw_22_outside_3class_label": None if s_dec == "SUPPORTED" else raw22_lbl,
                    "latency_ms": 5000.0,
                }
            )
        )
    b_predictions_path.write_text("\n".join(b_lines) + "\n", encoding="utf-8")
    b_summary_path.write_text(
        json.dumps(
            {
                "runManifest": {
                    "manifestSha256": manifest_sha,
                    "modelSha256": p3.DEFAULT_EXPECTED_MODEL_SHA256,
                },
                "metrics": {},
            }
        ),
        encoding="utf-8",
    )
    return {
        "d1_root": d1_root,
        "manifest_path": manifest_path,
        "b_summary_path": b_summary_path,
        "b_predictions_path": b_predictions_path,
        "cases": cases,
        "sha_to_cid": sha_to_cid,
    }


def test_3class_runner_prompt_schema_and_leakage_guards(tmp_path: Path) -> None:
    fx = _make_abc_png_fixture(tmp_path)
    prompt_a = p3.build_pilot_3class_arm_a_prompt()
    p3._assert_3class_runner_no_22class_fallback(prompt_a)

    # Reject any P2 22-class fallback or taxonomy marker
    with pytest.raises(ValueError, match="forbidden 22-class P2 marker"):
        p3._assert_3class_runner_no_22class_fallback(prompt_a + "\nABSTAIN_UNKNOWN")
    with pytest.raises(ValueError, match="forbidden 22-class P2 marker"):
        p3._assert_3class_runner_no_22class_fallback("tax-v2-proposed")

    # Reject metadata / ground-truth / Stage-1 Arm-B leakage
    sample_case = fx["cases"][2]  # OUT_OF_SCOPE:side_plank
    with pytest.raises(ValueError, match="Metadata leakage"):
        p3._assert_no_3class_prompt_leakage(
            step_key="C-stage1", prompt_text=prompt_a + " grp_003", case=sample_case
        )
    with pytest.raises(ValueError, match="Ground-truth leakage"):
        p3._assert_no_3class_prompt_leakage(
            step_key="C-stage1",
            prompt_text=prompt_a + " OUT_OF_SCOPE:side_plank",
            case=sample_case,
        )
    with pytest.raises(ValueError, match="Stage-1 / Arm-A contamination"):
        p3._assert_no_3class_prompt_leakage(
            step_key="C-stage1",
            prompt_text=prompt_a + " Local classifier IMAGE-001",
            case=sample_case,
        )

    # Reject live API calls unless explicitly enabled AND budget approved
    with pytest.raises(bench.LiveApiDisabledError):
        p3.run_3class_abc_experiment(
            manifest_path=fx["manifest_path"],
            b_summary_path=fx["b_summary_path"],
            b_predictions_path=fx["b_predictions_path"],
            out_dir=tmp_path / "blocked_live",
            run_id="blocked-1",
            d1_root=fx["d1_root"],
            d2_root=None,
            external_review_dir=None,
            prev_coco_root=None,
            ask_external_review_dir=None,
            allow_live_api=False,
            transport=None,
        )
    with pytest.raises(bench.LiveApiDisabledError):
        p3.run_3class_abc_experiment(
            manifest_path=fx["manifest_path"],
            b_summary_path=fx["b_summary_path"],
            b_predictions_path=fx["b_predictions_path"],
            out_dir=tmp_path / "blocked_live_2",
            run_id="blocked-2",
            d1_root=fx["d1_root"],
            d2_root=None,
            external_review_dir=None,
            prev_coco_root=None,
            ask_external_review_dir=None,
            allow_live_api=True,
            confirm_live_budget_approved=False,
            api_key="dummy",
            transport=None,
        )

    # Reject pre-call reserve when USD budget cap is too low (0.0001 < worst reserve)
    mock_called = 0

    def _never_handler(request: httpx.Request) -> httpx.Response:
        nonlocal mock_called
        mock_called += 1
        return httpx.Response(200, json={})

    with pytest.raises(bench.LiveBudgetExhaustedError):
        p3.run_3class_abc_experiment(
            manifest_path=fx["manifest_path"],
            b_summary_path=fx["b_summary_path"],
            b_predictions_path=fx["b_predictions_path"],
            out_dir=tmp_path / "blocked_usd_cap",
            run_id="blocked-usd",
            d1_root=fx["d1_root"],
            d2_root=None,
            external_review_dir=None,
            prev_coco_root=None,
            ask_external_review_dir=None,
            max_requests=20,
            max_budget_usd=0.0001,
            resume=False,
            transport=httpx.MockTransport(_never_handler),
        )
    assert mock_called == 0


def test_3class_abc_mock_routing_cost_latency_retry_and_resume(tmp_path: Path) -> None:
    fx = _make_abc_png_fixture(tmp_path)
    call_log: list[tuple[str, str]] = []
    attempt_counts: dict[tuple[str, str], int] = {}

    def _ok_resp(cid: str, payload: dict[str, Any]) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"x-request-id": f"req-{cid}"},
            json={
                "model": "mock-gpt-4.1-mini",
                "usage": {"prompt_tokens": 900, "completion_tokens": 80, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"content": json.dumps(payload)}}],
            },
        )

    def _handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        user_content = body["messages"][1]["content"]
        prompt_txt = user_content[0]["text"]
        b64 = user_content[1]["image_url"]["url"].split(",", 1)[1]
        sha = hashlib.sha256(base64.b64decode(b64)).hexdigest()
        cid = fx["sha_to_cid"][sha]
        is_stage2 = "Local classifier IMAGE-001" in prompt_txt
        step = "C-stage2" if is_stage2 else "C-stage1"
        call_log.append((cid, step))
        attempt_counts[(cid, step)] = attempt_counts.get((cid, step), 0) + 1

        if not is_stage2:
            assert "Local classifier IMAGE-001" not in prompt_txt and "uncalibrated_softmax" not in prompt_txt
            if cid == "c2cand-001":
                return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "plank", "observed_exercise": "plank", "out_of_scope_detail": None, "ask_reason": None, "top3": []})
            if cid == "c2cand-002":
                # First Stage-1 attempt times out, second recovers!
                if attempt_counts[(cid, step)] == 1:
                    raise httpx.ReadTimeout("simulated timeout")
                return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "squat", "observed_exercise": "squat", "out_of_scope_detail": None, "ask_reason": None, "top3": []})
            if cid == "p3dev-003":
                return _ok_resp(cid, {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "side_plank_visual", "out_of_scope_detail": "side plank", "ask_reason": None, "top3": []})
            if cid == "c2cand-004":
                return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "plank", "observed_exercise": "plank", "out_of_scope_detail": None, "ask_reason": None, "top3": []})
            return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "plank", "observed_exercise": "plank", "out_of_scope_detail": None, "ask_reason": None, "top3": []})

        # Stage 2 Reconcile
        assert cid != "c2cand-001", "Consensus case c2cand-001 must skip Stage 2!"
        if cid == "c2cand-002":
            return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "squat", "observed_exercise": "squat", "out_of_scope_detail": None, "ask_reason": None, "top3": []})
        if cid == "p3dev-003":
            return _ok_resp(cid, {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "side_plank_visual", "out_of_scope_detail": "side plank", "ask_reason": None, "top3": []})
        if cid == "c2cand-004":
            return _ok_resp(cid, {"decision": "SUPPORTED", "predicted_label": "push-up", "observed_exercise": "push-up", "out_of_scope_detail": None, "ask_reason": None, "top3": []})
        return _ok_resp(cid, {"decision": "ASK", "predicted_label": None, "observed_exercise": "blur", "out_of_scope_detail": None, "ask_reason": "occluded", "top3": []})

    out_dir = tmp_path / "abc_run"
    # 1. Interrupt with small request cap (4 requests stops mid-run) then resume!
    with pytest.raises(bench.LiveBudgetExhaustedError):
        p3.run_3class_abc_experiment(
            manifest_path=fx["manifest_path"],
            b_summary_path=fx["b_summary_path"],
            b_predictions_path=fx["b_predictions_path"],
            out_dir=out_dir,
            run_id="mock-abc-1",
            d1_root=fx["d1_root"],
            d2_root=None,
            external_review_dir=None,
            prev_coco_root=None,
            ask_external_review_dir=None,
            max_requests=4,
            max_budget_usd=0.50,
            max_retries_per_step=1,
            resume=False,
            transport=httpx.MockTransport(_handler),
        )
    calls_before_resume = len(call_log)
    assert calls_before_resume == 4

    summary = p3.run_3class_abc_experiment(
        manifest_path=fx["manifest_path"],
        b_summary_path=fx["b_summary_path"],
        b_predictions_path=fx["b_predictions_path"],
        out_dir=out_dir,
        run_id="mock-abc-1",
        d1_root=fx["d1_root"],
        d2_root=None,
        external_review_dir=None,
        prev_coco_root=None,
        ask_external_review_dir=None,
        max_requests=20,
        max_budget_usd=0.50,
        max_retries_per_step=1,
        resume=True,
        transport=httpx.MockTransport(_handler),
    )

    # Stage 1 runs 5 logical calls (+1 retry on c2cand-002 = 6 attempts);
    # Consensus skips 1 case (c2cand-001); Stage 2 runs 4 calls. Total = 5 + 4 = 9 logical, 10 attempts.
    acc = summary["callAndCostAccounting"]
    assert acc["stage1Calls"] == 5
    assert acc["reconcileSkippedConsensusCount"] == 1
    assert acc["stage2Calls"] == 4
    assert acc["armBLlmCalls"] == 0
    assert acc["totalExperimentLlmCalls"] == 9
    assert acc["stage1AttemptsInclRetries"] == 6
    assert acc["stage2AttemptsInclRetries"] == 4
    assert acc["ledgerTotalRequestsMade"] == 10
    assert len(call_log) == 10  # resume did NOT re-execute the 4 prior HTTP requests!

    # Paired C vs A: c2cand-004 fixed (plank->push-up), c2cand-005 broken (plank->ASK)
    assert summary["pairedCvsA"]["knownPairedCounts"]["fixedByC_A_Wrong_C_Right"] == 1
    assert summary["pairedCvsA"]["knownPairedCounts"]["brokenByC_A_Right_C_Wrong"] == 1
    assert summary["pairedCvsA"]["executedLatencyMs"]["armC_executedStepsOnly"]["p95"] < 2000.0

    # Verify stage1 shared identically as A and consensus skipped c2cand-001; B fake 5000ms latency excluded
    c_rows = [json.loads(line) for line in (out_dir / "c_predictions.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    assert c_rows[0]["case_id"] == "c2cand-001"
    assert c_rows[0]["reconcile_called"] is False
    assert c_rows[0]["prior_b_cpu_latency_ms"] == 5000.0
    assert c_rows[0]["executed_steps_latency_ms"] < 2000.0
    assert c_rows[4]["decision"] == "ASK" and c_rows[4]["reconcile_called"] is True


def test_3class_runner_exhausted_timeout_and_invalid_label_stay_in_denominator(tmp_path: Path) -> None:
    fx = _make_abc_png_fixture(tmp_path)

    def _handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        user_content = body["messages"][1]["content"]
        b64 = user_content[1]["image_url"]["url"].split(",", 1)[1]
        sha = hashlib.sha256(base64.b64decode(b64)).hexdigest()
        cid = fx["sha_to_cid"][sha]
        is_stage2 = "Local classifier IMAGE-001" in user_content[0]["text"]
        if cid == "c2cand-001" and not is_stage2:
            raise httpx.ReadTimeout("persistent timeout")
        if cid == "c2cand-002" and not is_stage2:
            # Unknown 22-class label outside 3-class taxonomy -> must be rejected as INVALID_OUTPUT
            return httpx.Response(
                200,
                json={
                    "model": "mock-gpt-4.1-mini",
                    "usage": {"prompt_tokens": 500, "completion_tokens": 50},
                    "choices": [{"message": {"content": json.dumps({"decision": "SUPPORTED", "predicted_label": "bench press", "observed_exercise": "bench press", "out_of_scope_detail": None, "ask_reason": None, "top3": []})}}],
                },
            )
        return httpx.Response(
            200,
            json={
                "model": "mock-gpt-4.1-mini",
                "usage": {"prompt_tokens": 500, "completion_tokens": 50},
                "choices": [{"message": {"content": json.dumps({"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "other", "out_of_scope_detail": "other", "ask_reason": None, "top3": []})}}],
            },
        )

    out_dir = tmp_path / "abc_err"
    summary = p3.run_3class_abc_experiment(
        manifest_path=fx["manifest_path"],
        b_summary_path=fx["b_summary_path"],
        b_predictions_path=fx["b_predictions_path"],
        out_dir=out_dir,
        run_id="mock-abc-err",
        d1_root=fx["d1_root"],
        d2_root=None,
        external_review_dir=None,
        prev_coco_root=None,
        ask_external_review_dir=None,
        max_requests=30,
        max_budget_usd=0.50,
        max_retries_per_step=1,
        resume=False,
        transport=httpx.MockTransport(_handler),
    )
    arm_a = summary["metricsByArm"]["A"]
    assert arm_a["operational"]["timeoutCount"] == 1
    assert arm_a["operational"]["invalidOutputCount"] == 1
    assert arm_a["operational"]["failedTotal"] == 2
    assert arm_a["scope3ClassKnownMetrics"]["knownTotal"] == 4
    # Neither timeout nor invalid label skipped Stage 2
    assert summary["callAndCostAccounting"]["stage2Calls"] == 5

