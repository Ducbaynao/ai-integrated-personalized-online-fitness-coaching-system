#!/usr/bin/env python3
"""Offline tests for tools/pilot_3class_aba2c_v5.py (zero paid API calls)."""

from __future__ import annotations

import json
import struct
import sys
import zlib
from pathlib import Path
from typing import Any

import httpx
import pytest

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import exercise_image_benchmark as bench
import pilot_3class as p3
import pilot_3class_aba2c_v5 as v5


def _make_png(width: int = 16, height: int = 16, rgb: tuple[int, int, int] = (40, 120, 200)) -> bytes:
    row = b"\x00" + bytes(rgb) * width
    raw = row * height

    def _chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw)) + _chunk(b"IEND", b"")


def _build_fixture_env(
    tmp_path: Path,
    cases_spec: list[dict[str, Any]],
) -> tuple[Path, Path, Path, Path]:
    img_root = tmp_path / "external_review"
    ext_imgs = img_root / "images"
    ext_imgs.mkdir(parents=True, exist_ok=True)
    manifest_cases: list[dict[str, Any]] = []
    b_rows: list[dict[str, Any]] = []

    for idx, spec in enumerate(cases_spec):
        cid = spec["case_id"]
        png = _make_png(16, 16, (10 + idx * 20, 80, 150))
        sha = bench.sha256_hex(png)
        (ext_imgs / f"{cid}.png").write_bytes(png)
        manifest_cases.append(
            {
                "case_id": cid,
                "source_group": f"sg_{cid}_unique",
                "pilot_status": spec["pilot_status"],
                "pilot_label": spec["pilot_label"],
                "image_sha256": sha,
                "local_path": f"{cid}.png",
            }
        )
        b_lbl = spec["b_raw_label"]
        in3 = b_lbl in p3.PILOT_3CLASS_LABELS
        b_rows.append(
            {
                "case_id": cid,
                "source_group": f"sg_{cid}_unique",
                "image_sha256": sha,
                "pilot_status": spec["pilot_status"],
                "pilot_label": spec["pilot_label"],
                "operational_status": "OK",
                "raw_22_top1_label": b_lbl,
                "raw_22_top1_score": spec.get("b_score", 0.85),
                "raw_22_top3": [{"label": b_lbl, "score": spec.get("b_score", 0.85)}],
                "raw_22_in_3class": in3,
                "raw_22_outside_3class_label": None if in3 else b_lbl,
                "scope_decision": "SUPPORTED" if in3 else "OUT_OF_SCOPE",
                "scope_predicted_label": b_lbl if in3 else None,
                "scoreType": "uncalibrated_softmax",
                "latency_ms": 25.5,
            }
        )

    m_path = tmp_path / "manifest-v5-test.json"
    m_obj = {
        "manifestVersion": "3class-pilot-v5-dev",
        "taxonomyVersion": v5.PILOT_3CLASS_V5_TAXONOMY_VERSION,
        "cases": manifest_cases,
    }
    m_bytes = json.dumps(m_obj, indent=2).encode("utf-8")
    m_path.write_bytes(m_bytes)
    m_sha = bench.sha256_hex(m_bytes)

    b_dir = tmp_path / "b_out"
    b_dir.mkdir(parents=True, exist_ok=True)
    b_pred_path = b_dir / "predictions.jsonl"
    b_pred_path.write_text("\n".join(json.dumps(r) for r in b_rows) + "\n", encoding="utf-8")
    b_sum_path = b_dir / "summary.json"
    b_sum_path.write_text(
        json.dumps(
            {
                "runManifest": {
                    "manifestSha256": m_sha,
                    "modelSha256": p3.DEFAULT_EXPECTED_MODEL_SHA256,
                },
                "metrics": {"operational": {"latencyMs": {"p50": 25.5, "mean": 25.5, "p95": 25.5, "max": 25.5}}},
            }
        ),
        encoding="utf-8",
    )
    return m_path, b_sum_path, b_pred_path, img_root


def test_v5_taxonomy_sync_and_schema_order() -> None:
    rules = v5.build_v5_shared_rules()
    assert "ALSO INCLUDES wall plank" in rules
    assert "AND wall push-up" in rules
    assert "Reverse plank facing upward is OUT_OF_SCOPE" in rules
    assert "deep/mobility squat" in rules
    assert "wide-stance / sumo / plie squat" in rules
    assert "goblet / dumbbell squat" in rules
    assert "barbell back / front squat" in rules

    req = v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA["schema"]["required"]
    assert req == [
        "observed_exercise",
        "reasoning_brief",
        "decision",
        "predicted_label",
        "out_of_scope_detail",
        "ask_reason",
        "top3",
    ]
    assert v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA["schema"]["properties"]["predicted_label"]["enum"] == [
        "plank",
        "push-up",
        "squat",
        None,
    ]


def test_prompt_parity_and_no_leakage() -> None:
    case = {
        "case_id": "p5-test-001",
        "source_group": "sg_unique_group_name",
        "pilot_status": "OUT_OF_SCOPE",
        "pilot_label": "OUT_OF_SCOPE:side_plank",
    }
    s1_prompt = v5.build_v5_stage1_prompt()
    v5._assert_v5_prompt_security(arm_step="stage1", prompt_text=s1_prompt, case=case)

    s1_rec = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "obs_posture"}
    b_rec = {
        "raw_22_top3": [{"label": "push-up", "score": 0.91}],
        "scope_decision": "SUPPORTED",
        "scope_predicted_label": "push-up",
        "raw_22_outside_3class_label": None,
    }
    p_a2, p_c = v5._assert_v5_stage2_parity(s1_rec, b_rec)
    v5._assert_v5_prompt_security(arm_step="stage2_a2", prompt_text=p_a2, case=case)
    v5._assert_v5_prompt_security(arm_step="stage2_c", prompt_text=p_c, case=case)

    with pytest.raises(AssertionError):
        v5._assert_v5_prompt_security(
            arm_step="stage2_a2",
            prompt_text=p_a2 + " Auxiliary local classifier IMAGE-001 (frozen)",
            case=case,
        )
    with pytest.raises(AssertionError):
        v5._assert_v5_prompt_security(
            arm_step="stage1",
            prompt_text=s1_prompt + " sg_unique_group_name",
            case=case,
        )


def test_shared_routing_consensus_skip_and_isolated_b_effect(tmp_path: Path) -> None:
    specs = [
        {"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},
        {"case_id": "p3dev-sp-002", "pilot_status": "SUPPORTED", "pilot_label": "squat", "b_raw_label": "russian twist"},
        {"case_id": "p3dev-sp-003", "pilot_status": "SUPPORTED", "pilot_label": "push-up", "b_raw_label": "push-up"},
        {"case_id": "p3dev-sp-004", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:side_plank", "b_raw_label": "push-up"},
    ]
    m_path, b_sum, b_pred, img_root = _build_fixture_env(tmp_path, specs)

    seen_prompts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        txt = body["messages"][1]["content"][0]["text"]
        seen_prompts.append(txt)
        idx = len(seen_prompts)

        # Sequence by case order:
        # c1 Stage1 -> plank (matches B plank -> consensus skip BOTH A2 and C!)
        # c2 Stage1 -> OUT_OF_SCOPE (squat missed) -> A2 blind fixes to squat, C fixes to squat
        # c3 Stage1 -> plank (wrong push-up) -> A2 blind stays plank, C sees B push-up -> push-up
        # c4 Stage1 -> OUT_OF_SCOPE -> A2 stays OUT_OF_SCOPE, C resists B push-up -> OUT_OF_SCOPE
        if "Independent Step-1 visual assessment:" not in txt:
            stage1_idx = sum(1 for p in seen_prompts if "Independent Step-1 visual assessment:" not in p)
            if stage1_idx == 1:
                ans = ("SUPPORTED", "plank", "obs_c1")
            elif stage1_idx == 2:
                ans = ("OUT_OF_SCOPE", None, "obs_c2_wrong")
            elif stage1_idx == 3:
                ans = ("SUPPORTED", "plank", "obs_c3_wrong")
            else:
                ans = ("OUT_OF_SCOPE", None, "obs_c4_side")
        elif "No external classifier output is provided in this control arm." in txt:
            assert "Auxiliary local classifier IMAGE-001" not in txt
            assert "uncalibrated_softmax" not in txt
            if "obs_c2_wrong" in txt:
                ans = ("SUPPORTED", "squat", "a2_fixed_squat")
            elif "obs_c3_wrong" in txt:
                ans = ("SUPPORTED", "plank", "a2_missed_pushup")
            else:
                ans = ("OUT_OF_SCOPE", None, "a2_kept_ooc")
        else:
            assert "Auxiliary local classifier IMAGE-001" in txt
            if "obs_c2_wrong" in txt:
                ans = ("SUPPORTED", "squat", "c_fixed_squat")
            elif "obs_c3_wrong" in txt:
                ans = ("SUPPORTED", "push-up", "c_fixed_pushup_with_b")
            else:
                ans = ("OUT_OF_SCOPE", None, "c_resisted_b")

        payload = {
            "observed_exercise": ans[2],
            "reasoning_brief": "Mock unit reasoning.",
            "decision": ans[0],
            "predicted_label": ans[1],
            "out_of_scope_detail": "side_plank" if ans[0] == "OUT_OF_SCOPE" else None,
            "ask_reason": None,
            "top3": [{"label": ans[1] or "OUT_OF_SCOPE", "score": 0.9}],
        }
        return httpx.Response(
            200,
            headers={"x-request-id": f"req-{idx}"},
            json={
                "model": "mock-gpt-4.1-mini-2025-04-14",
                "usage": {"prompt_tokens": 900, "completion_tokens": 80},
                "choices": [{"message": {"content": json.dumps(payload)}}],
            },
        )

    out_dir = tmp_path / "run_out"
    res = v5.run_3class_aba2c_experiment(
        manifest_path=m_path,
        b_summary_path=b_sum,
        b_predictions_path=b_pred,
        out_dir=out_dir,
        run_id="unit-aba2c",
        model_id="gpt-4.1-mini-2025-04-14",
        external_review_dir=img_root,
        max_requests=20,
        max_budget_usd=1.0,
        transport=httpx.MockTransport(handler),
        resume=False,
    )

    rc = res["routingAndCalls"]
    assert rc["stage1CallsSharedAsArmA"] == 4
    assert rc["armBLlmCalls"] == 0
    assert rc["sharedConsensusSkippedCount"] == 1
    assert rc["sharedRoutedNonConsensusCount"] == 3
    assert rc["armA2Stage2Calls"] == 3
    assert rc["armCStage2Calls"] == 3
    assert rc["totalExperimentUniqueSteps"] == 10
    assert rc["ledgerTotalRequestsMade"] == 10

    assert res["arms"]["A"]["scope3ClassKnownMetrics"]["knownCorrectCount"] == 1  # only c1
    assert res["arms"]["A2"]["scope3ClassKnownMetrics"]["knownCorrectCount"] == 2  # c1 + c2
    assert res["arms"]["C"]["scope3ClassKnownMetrics"]["knownCorrectCount"] == 3  # c1 + c2 + c3

    c_vs_a2 = res["pairedComparisons"]["C_vs_A2_isolatedEffectOfB"]
    assert c_vs_a2["allCases"]["overallImprovedCount"] == 1
    assert c_vs_a2["allCases"]["overallRegressedCount"] == 0
    assert c_vs_a2["allCases"]["overallNetFlip"] == 1
    assert c_vs_a2["routedSubsetOnly"]["casesCount"] == 3
    assert c_vs_a2["routedSubsetOnly"]["overallImprovedCount"] == 1

    # B offline latency must NOT leak into A2 or C latency
    a_rows = [json.loads(line) for line in (out_dir / "arm-a-predictions.jsonl").read_text().splitlines() if line]
    c_rows = [json.loads(line) for line in (out_dir / "arm-c-predictions.jsonl").read_text().splitlines() if line]
    assert c_rows[0]["stage2_called"] is False
    assert c_rows[0]["stage2_latency_ms"] == 0.0
    assert c_rows[0]["executed_steps_latency_ms"] == a_rows[0]["executed_steps_latency_ms"]
    assert c_rows[0]["prior_b_cpu_latency_ms"] == 25.5


def test_retry_resume_and_budget_caps(tmp_path: Path) -> None:
    specs = [
        {"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "russian twist"},
    ]
    m_path, b_sum, b_pred, img_root = _build_fixture_env(tmp_path, specs)
    call_num = 0

    def flaky_handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_num
        call_num += 1
        if call_num == 1:
            raise httpx.ReadTimeout("simulated timeout")
        payload = {
            "observed_exercise": "obs_plank",
            "reasoning_brief": "Recovered after retry.",
            "decision": "SUPPORTED",
            "predicted_label": "plank",
            "out_of_scope_detail": None,
            "ask_reason": None,
            "top3": [{"label": "plank", "score": 0.9}],
        }
        return httpx.Response(
            200,
            headers={"x-request-id": f"flaky-{call_num}"},
            json={
                "model": "mock-gpt-4.1-mini-2025-04-14",
                "usage": {"prompt_tokens": 900, "completion_tokens": 70},
                "choices": [{"message": {"content": json.dumps(payload)}}],
            },
        )

    out_dir = tmp_path / "resume_out"
    # Stage1 needs 2 attempts (timeout + OK), then A2 (1), then C (1) = 4 total; cap max_requests=2 triggers mid-run stop
    with pytest.raises(bench.LiveBudgetExhaustedError):
        v5.run_3class_aba2c_experiment(
            manifest_path=m_path,
            b_summary_path=b_sum,
            b_predictions_path=b_pred,
            out_dir=out_dir,
            run_id="resume-test",
            model_id="gpt-4.1-mini-2025-04-14",
            external_review_dir=img_root,
            max_requests=2,
            max_budget_usd=1.0,
            max_retries_per_step=1,
            transport=httpx.MockTransport(flaky_handler),
            resume=False,
        )
    assert call_num == 2

    # Resume with higher cap; completed Stage 1 must NOT be re-invoked!
    res = v5.run_3class_aba2c_experiment(
        manifest_path=m_path,
        b_summary_path=b_sum,
        b_predictions_path=b_pred,
        out_dir=out_dir,
        run_id="resume-test",
        model_id="gpt-4.1-mini-2025-04-14",
        external_review_dir=img_root,
        max_requests=10,
        max_budget_usd=1.0,
        max_retries_per_step=1,
        transport=httpx.MockTransport(flaky_handler),
        resume=True,
    )
    assert call_num == 4  # only A2 (3) + C (4) ran after resume
    assert res["routingAndCalls"]["attemptsInclRetriesByStep"] == {"stage1": 2, "stage2_a2": 1, "stage2_c": 1}

    # Tiny USD cap fails pre-call with 0 HTTP calls
    usd_calls = 0

    def never_handler(request: httpx.Request) -> httpx.Response:
        nonlocal usd_calls
        usd_calls += 1
        raise AssertionError("Should fail pre-call")

    with pytest.raises(bench.LiveBudgetExhaustedError):
        v5.run_3class_aba2c_experiment(
            manifest_path=m_path,
            b_summary_path=b_sum,
            b_predictions_path=b_pred,
            out_dir=tmp_path / "usd_cap_out",
            run_id="usd-cap",
            model_id="gpt-4.1-mini-2025-04-14",
            external_review_dir=img_root,
            max_requests=10,
            max_budget_usd=0.0001,
            transport=httpx.MockTransport(never_handler),
            resume=False,
        )
    assert usd_calls == 0


def test_live_api_fail_closed_and_budget_math(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    specs = [{"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"}]
    m_path, b_sum, b_pred, img_root = _build_fixture_env(tmp_path, specs)

    with pytest.raises(bench.LiveApiDisabledError):
        v5.run_3class_aba2c_experiment(
            manifest_path=m_path,
            b_summary_path=b_sum,
            b_predictions_path=b_pred,
            out_dir=tmp_path / "live_fail",
            run_id="live-fail",
            model_id="gpt-4.1-mini-2025-04-14",
            external_review_dir=img_root,
            transport=None,
            allow_live_api=False,
        )

    with pytest.raises(bench.LiveApiDisabledError):
        v5.main(["live", "--out-dir", str(tmp_path / "cli_fail"), "--run-id", "x"])

    est = v5.estimate_v5_aba2c_budget(n_cases=134, model_id="gpt-4.1-mini-2025-04-14", detail="high")
    assert est["imageTokensPerCall"] == 648
    assert est["nominalCallsMinConsensus100Pct"] == 134
    assert est["nominalCallsMaxDisagreement100Pct"] == 402
    assert est["hardRequestCapWithRetryHeadroom"] == 463
    assert est["uncapped100PctRetryCalls"] == 804
