#!/usr/bin/env python3
"""Offline tests for tools/pilot_3class_v2_1_exp.py (zero paid API calls)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import httpx
import pytest

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import exercise_image_benchmark as bench
import pilot_3class_aba2c_v5 as v5
import pilot_3class_v2_1_exp as v21
import test_pilot_3class_aba2c_v5 as t5


def test_v2_1_prompt_requirements_and_identical_schema() -> None:
    rules = v21.build_v2_1_shared_rules()
    # Side plank excluded right inside 1) 'plank', while wall plank & side camera prone plank kept
    plank_block = rules.split("2) 'push-up'", 1)[0]
    assert "wall plank" in plank_block
    assert "Side camera views (45-90 deg) of a chest-down prone plank" in plank_block
    assert "EXCLUDED from 'plank'" in plank_block
    assert "lateral side plank" in plank_block
    assert "reverse plank" in plank_block

    # Wall push-up kept
    pushup_block = rules.split("2) 'push-up'", 1)[1].split("3) 'squat'", 1)[0]
    assert "wall push-up" in pushup_block

    # Squat distinguishes lunge/jumping jacks without over-strictly rejecting 3/4 views
    squat_block = rules.split("3) 'squat'", 1)[1].split("OUT_OF_SCOPE vs ASK boundaries:", 1)[0]
    assert "3/4 side views where one foot appears slightly ahead in perspective" in squat_block
    assert "lunge" in squat_block
    assert "jumping jacks with near-straight knees and arms raised overhead" in squat_block
    assert "side-by-side" not in squat_block

    # Identical schema & system prompt kept untouched
    assert v5.PILOT_3CLASS_V5_RESPONSE_SCHEMA["name"] == "exercise_image_3class_pilot_v2_prediction"
    diffs = v21.build_v2_vs_v2_1_prompt_diff()
    assert "Side camera angles" in diffs["sharedRulesDiff"]
    assert "Do NOT flip Step-1 OUT_OF_SCOPE" in diffs["stage2CDiff"]


def test_v2_1_prompt_parity_anti_leak_and_stage2_guard() -> None:
    case = {
        "case_id": "v21-test-001",
        "source_group": "sg_v21_unique",
        "pilot_status": "OUT_OF_SCOPE",
        "pilot_label": "OUT_OF_SCOPE:side_plank",
    }
    s1_prompt = v21.build_v2_1_stage1_prompt()
    v5._assert_v5_prompt_security(arm_step="stage1", prompt_text=s1_prompt, case=case)

    s1_rec = {"decision": "OUT_OF_SCOPE", "predicted_label": None, "observed_exercise": "lateral side plank"}
    b_rec = {
        "raw_22_top3": [{"label": "push-up", "score": 0.90}],
        "scope_decision": "SUPPORTED",
        "scope_predicted_label": "push-up",
        "raw_22_outside_3class_label": None,
    }
    p_a2, p_c = v21._assert_v2_1_stage2_parity(s1_rec, b_rec)
    v5._assert_v5_prompt_security(arm_step="stage2_a2", prompt_text=p_a2, case=case)
    v5._assert_v5_prompt_security(arm_step="stage2_c", prompt_text=p_c, case=case)
    assert "Do NOT flip Step-1 OUT_OF_SCOPE to SUPPORTED" in p_a2
    assert "Do NOT flip Step-1 OUT_OF_SCOPE to SUPPORTED" in p_c


def test_v2_1_cohort_tracking_and_c2cand_006_separate_reporting(tmp_path: Path) -> None:
    specs = [
        {"case_id": "c2cand-008", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:side_plank", "b_raw_label": "push-up"},
        {"case_id": "p3dev-sp-001", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:side_plank", "b_raw_label": "push-up"},
        {"case_id": "c2cand-055", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:jumping_jacks", "b_raw_label": "deadlift"},
        {"case_id": "c2cand-006", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:handstand", "b_raw_label": "hammer curl"},
        {"case_id": "c2cand-021", "pilot_status": "SUPPORTED", "pilot_label": "push-up", "b_raw_label": "push-up"},
        {"case_id": "v4sp-plank-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},
    ]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)
    seq = iter(
        [
            # Stage1 A across 6 cases:
            ("OUT_OF_SCOPE", None, "side_plank_008"),
            ("OUT_OF_SCOPE", None, "side_plank_tn"),
            ("OUT_OF_SCOPE", None, "jacks_055"),
            ("SUPPORTED", "plank", "rot_plank_006"),
            ("SUPPORTED", "plank", "wrong_021"),
            ("SUPPORTED", "plank", "forearm_001"),
        ]
    )

    def handler(request: httpx.Request) -> httpx.Response:
        txt = json.loads(request.content.decode("utf-8"))["messages"][1]["content"][0]["text"]
        if "Independent Step-1 visual assessment:" not in txt:
            dec, lbl, obs = next(seq)
        elif "No external classifier output is provided in this control arm." in txt:
            if "wrong_021" in txt:
                dec, lbl, obs = ("SUPPORTED", "plank", "a2_still_wrong")
            elif "rot_plank_006" in txt:
                dec, lbl, obs = ("SUPPORTED", "plank", "a2_rot_plank")
            else:
                dec, lbl, obs = ("OUT_OF_SCOPE", None, "a2_ooc")
        else:
            if "wrong_021" in txt:
                dec, lbl, obs = ("SUPPORTED", "push-up", "c_fixed_with_b")
            elif "rot_plank_006" in txt:
                dec, lbl, obs = ("SUPPORTED", "plank", "c_rot_plank")
            else:
                dec, lbl, obs = ("OUT_OF_SCOPE", None, "c_ooc")
        payload = {
            "observed_exercise": obs,
            "reasoning_brief": "Mock v2.1 cohort run.",
            "decision": dec,
            "predicted_label": lbl,
            "out_of_scope_detail": "ooc" if dec == "OUT_OF_SCOPE" else None,
            "ask_reason": None,
            "top3": [{"label": lbl or "OUT_OF_SCOPE", "score": 0.9}],
        }
        return httpx.Response(
            200,
            headers={"x-request-id": "mock-v21"},
            json={"model": "mock-gpt-4.1-mini-2025-04-14", "usage": {"prompt_tokens": 950, "completion_tokens": 80}, "choices": [{"message": {"content": json.dumps(payload)}}]},
        )

    out_dir = tmp_path / "v21_out"
    res = v21.run_v2_1_regression_experiment(
        manifest_path=m_path,
        b_summary_path=b_sum,
        b_predictions_path=b_pred,
        v5_live_dir=None,
        out_dir=out_dir,
        run_id="unit-v21",
        external_review_dir=img_root,
        max_requests=30,
        max_budget_usd=1.0,
        transport=httpx.MockTransport(handler),
        resume=False,
    )
    assert res["routingAndCalls"]["sharedConsensusSkippedCount"] == 1  # v4sp-plank-001
    c_coh = res["regressionCohorts"]["byArm"]["C"]
    assert c_coh["cohort1a_sidePlankOocFa7Fixed"]["passed"] == 1
    assert c_coh["cohort1b_otherOocFa5Fixed"]["passed"] == 1
    assert c_coh["cohort2_sidePlankTn12Retained"]["passed"] == 1
    assert c_coh["cohort3a_forearmPlank18Retained"]["passed"] == 1
    assert c_coh["cohort4_cFixedOverA3Retained"]["passed"] == 1

    c006 = res["regressionCohorts"]["c2cand006SeparateReport"]
    assert c006["storedGroundTruthUnchanged"] == "OUT_OF_SCOPE:OUT_OF_SCOPE:handstand"
    assert c006["v2_1Outcomes"]["C"]["predicted_label"] == "plank"


def test_v2_1_live_fail_closed_and_budget_math(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    specs = [{"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"}]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)

    with pytest.raises(bench.LiveApiDisabledError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred,
            v5_live_dir=None, out_dir=tmp_path / "fail_live", run_id="x",
            external_review_dir=img_root, transport=None, allow_live_api=False,
        )

    with pytest.raises(bench.LiveApiDisabledError):
        v21.main(["live", "--out-dir", str(tmp_path / "cli_fail"), "--run-id", "x"])

    est = v21.estimate_v2_1_budget(n_cases=134)
    assert est["imageTokensPerCall"] == 648
    assert est["nominalCallsMinConsensus100Pct"] == 134
    assert est["nominalCallsMaxDisagreement100Pct"] == 402
    assert est["hardRequestCapWithRetryHeadroom"] == 463


def _ok_resp(dec: str, lbl: str | None, obs: str) -> httpx.Response:
    payload = {
        "observed_exercise": obs,
        "reasoning_brief": "Mock OK.",
        "decision": dec,
        "predicted_label": lbl,
        "out_of_scope_detail": "ooc" if dec == "OUT_OF_SCOPE" else None,
        "ask_reason": "unclear" if dec == "ASK" else None,
        "top3": [{"label": lbl or dec, "score": 0.9}],
    }
    return httpx.Response(
        200,
        headers={"x-request-id": "mock-200"},
        json={"model": "mock-gpt-4.1-mini-2025-04-14", "usage": {"prompt_tokens": 900, "completion_tokens": 70}, "choices": [{"message": {"content": json.dumps(payload)}}]},
    )


def test_v2_1_429_retry_after_bounded_backoff_and_header_body_capture(tmp_path: Path) -> None:
    specs = [{"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"}]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)
    sleeps: list[float] = []
    call_idx = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_idx
        call_idx += 1
        if call_idx == 1:
            return httpx.Response(
                429,
                headers={"x-request-id": "rl-1", "Retry-After": "2.5", "x-ratelimit-remaining-requests": "0"},
                json={"error": {"type": "requests", "code": "rate_limit_exceeded", "message": "Rate limit reached for RPM."}},
            )
        if call_idx == 2:
            # No Retry-After -> exponential backoff 1.0 * 2^1 = 2.0s
            return httpx.Response(
                429,
                headers={"x-request-id": "rl-2"},
                json={"error": {"type": "tokens", "code": "rate_limit_exceeded", "message": "Rate limit TPM."}},
            )
        return _ok_resp("SUPPORTED", "plank", "plank_ok")

    out_dir = tmp_path / "backoff_out"
    res = v21.run_v2_1_regression_experiment(
        manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
        out_dir=out_dir, run_id="backoff", external_review_dir=img_root,
        max_requests=10, max_budget_usd=1.0, max_retries_per_step=2,
        base_backoff_seconds=1.0, max_backoff_seconds=10.0, max_consecutive_429=5,
        sleep_fn=sleeps.append, transport=httpx.MockTransport(handler), resume=False,
    )
    assert sleeps == [2.5, 2.0]  # honors Retry-After 2.5s (<= 10s), then exp backoff 2.0s
    assert res["routingAndCalls"]["sharedConsensusSkippedCount"] == 1
    att = [json.loads(ln) for ln in (out_dir / "attempts.jsonl").read_text(encoding="utf-8").splitlines()]
    assert att[0]["retry_after_seconds"] == 2.5
    assert att[0]["rate_limit_headers"]["x-ratelimit-remaining-requests"] == "0"
    assert att[0]["error_code"] == "rate_limit_exceeded"
    assert "Rate limit reached for RPM." in att[0]["error_message"]


def test_v2_1_retry_after_exceeding_max_backoff_saves_state_and_halts_without_early_retry(tmp_path: Path) -> None:
    specs = [
        {"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},
        {"case_id": "p3dev-sp-002", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},
    ]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)
    sleeps: list[float] = []
    sent = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal sent
        sent += 1
        return httpx.Response(
            429,
            headers={"x-request-id": "rl-long", "Retry-After": "45"},
            json={"error": {"type": "requests", "code": "rate_limit_exceeded", "message": "Retry after 45s."}},
        )

    out_dir = tmp_path / "long_ra_out"
    with pytest.raises(v21.RetryAfterExceededError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=out_dir, run_id="long-ra", external_review_dir=img_root,
            max_requests=10, max_budget_usd=1.0, max_retries_per_step=3,
            base_backoff_seconds=1.0, max_backoff_seconds=10.0, max_consecutive_429=8,
            sleep_fn=sleeps.append, transport=httpx.MockTransport(handler), resume=False,
        )
    # Must NOT truncate 45s -> 10s, must NOT sleep or retry early, MUST persist attempt & state!
    assert sent == 1
    assert sleeps == []
    bs = json.loads((out_dir / "budget-state.json").read_text(encoding="utf-8"))
    assert bs["totalRequestsMade"] == 1
    att = [json.loads(ln) for ln in (out_dir / "attempts.jsonl").read_text(encoding="utf-8").splitlines()]
    assert len(att) == 1 and att[0]["retry_after_seconds"] == 45.0

    # When later resumed with healthy transport, it continues cleanly from attempt #2 without losing #1
    res = v21.run_v2_1_regression_experiment(
        manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
        out_dir=out_dir, run_id="long-ra", external_review_dir=img_root,
        max_requests=10, max_budget_usd=1.0, sleep_fn=sleeps.append,
        transport=httpx.MockTransport(lambda req: _ok_resp("SUPPORTED", "plank", "ok_after_wait")), resume=True,
    )
    assert res["routingAndCalls"]["ledgerTotalRequestsMade"] == 3  # 1 prior 429 + 2 OK consensus calls
    assert res["routingAndCalls"]["sharedConsensusSkippedCount"] == 2


def test_v2_1_circuit_breaker_and_insufficient_quota_halt(tmp_path: Path) -> None:
    specs = [{"case_id": f"p3dev-sp-00{i}", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "russian twist"} for i in (1, 2, 3)]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)

    # 1. Consecutive 429 breaker halts cleanly at max_consecutive_429=3 while persisting all 3 attempts
    def storm_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, headers={"Retry-After": "1"}, json={"error": {"type": "requests", "code": "rate_limit_exceeded"}})

    out_storm = tmp_path / "storm_out"
    with pytest.raises(v21.ConsecutiveRateLimitError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=out_storm, run_id="storm", external_review_dir=img_root,
            max_requests=20, max_budget_usd=1.0, max_retries_per_step=5,
            max_consecutive_429=3, sleep_fn=lambda _: None, transport=httpx.MockTransport(storm_handler), resume=False,
        )
    assert len((out_storm / "attempts.jsonl").read_text(encoding="utf-8").splitlines()) == 3

    # 2. insufficient_quota halts on attempt #1 without wasting retries
    q_calls = 0

    def quota_handler(request: httpx.Request) -> httpx.Response:
        nonlocal q_calls
        q_calls += 1
        return httpx.Response(429, json={"error": {"type": "insufficient_quota", "code": "insufficient_quota", "message": "Quota empty"}})

    with pytest.raises(v21.ConsecutiveRateLimitError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=tmp_path / "quota_out", run_id="quota", external_review_dir=img_root,
            max_requests=20, max_budget_usd=1.0, max_retries_per_step=3,
            max_consecutive_429=5, sleep_fn=lambda _: None, transport=httpx.MockTransport(quota_handler), resume=False,
        )
    assert q_calls == 1


def test_v2_1_stage1_error_skips_stage2_while_valid_ask_ooc_proceed(tmp_path: Path) -> None:
    specs = [
        {"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},  # Stage1 500 error -> skip Stage2!
        {"case_id": "p3dev-sp-002", "pilot_status": "ASK", "pilot_label": "ASK:unclear", "b_raw_label": "plank"},  # Valid ASK -> run A2 & C!
        {"case_id": "p3dev-sp-003", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:side_plank", "b_raw_label": "push-up"},  # Valid OOC -> run A2 & C!
    ]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)
    sent = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal sent
        sent += 1
        txt = json.loads(request.content.decode("utf-8"))["messages"][1]["content"][0]["text"]
        if "Independent Step-1 visual assessment:" not in txt:
            # Stage1 #1 & #2 retries on case1 -> 500
            if sent <= 2:
                return httpx.Response(500, json={"error": {"message": "server err"}})
            if sent == 3:
                return _ok_resp("ASK", None, "obs_ask")
            return _ok_resp("OUT_OF_SCOPE", None, "obs_ooc")
        if "obs_ask" in txt:
            return _ok_resp("ASK", None, "stage2_ask")
        return _ok_resp("OUT_OF_SCOPE", None, "stage2_ooc")

    res = v21.run_v2_1_regression_experiment(
        manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
        out_dir=tmp_path / "op_guard", run_id="op-guard", external_review_dir=img_root,
        max_requests=20, max_budget_usd=1.0, max_retries_per_step=1,
        sleep_fn=lambda _: None, transport=httpx.MockTransport(handler), resume=False,
    )
    rc = res["routingAndCalls"]
    assert rc["stage1OperationalErrorSkippedStage2Count"] == 1
    assert rc["armA2Stage2Calls"] == 2  # case2 ASK + case3 OOC ran A2
    assert rc["armCStage2Calls"] == 2   # case2 ASK + case3 OOC ran C
    assert sent == 8  # case1(2 fail, 0 Stage2) + case2(1+2) + case3(1+2) = 8


def test_v2_1_resume_preserves_completed_and_reruns_429_and_enforces_caps(tmp_path: Path) -> None:
    specs = [
        {"case_id": "p3dev-sp-001", "pilot_status": "SUPPORTED", "pilot_label": "plank", "b_raw_label": "plank"},  # consensus skip
        {"case_id": "p3dev-sp-002", "pilot_status": "OUT_OF_SCOPE", "pilot_label": "OUT_OF_SCOPE:side_plank", "b_raw_label": "push-up"},
    ]
    m_path, b_sum, b_pred, img_root = t5._build_fixture_env(tmp_path, specs)
    run_phase = {"n": 0}
    seen_in_phase2: list[str] = []

    def handler1(request: httpx.Request) -> httpx.Response:
        run_phase["n"] += 1
        if run_phase["n"] == 1:
            return _ok_resp("SUPPORTED", "plank", "obs_1")  # case1 stage1 OK -> consensus
        return httpx.Response(429, json={"error": {"code": "rate_limit_exceeded"}})  # case2 hits 429 x2 -> trips breaker!

    out_dir = tmp_path / "resume_429"
    with pytest.raises(v21.ConsecutiveRateLimitError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=out_dir, run_id="res429", external_review_dir=img_root,
            max_requests=10, max_budget_usd=1.0, max_retries_per_step=1, max_consecutive_429=2,
            sleep_fn=lambda _: None, transport=httpx.MockTransport(handler1), resume=False,
        )
    # Ledger now has 3 attempts (case1 ok + case2 2x429)
    bs_mid = json.loads((out_dir / "budget-state.json").read_text(encoding="utf-8"))
    assert bs_mid["totalRequestsMade"] == 3
    assert bs_mid["completedPairsCount"] == 1

    # Enforcing tight request cap on resume refuses overspend immediately (0 new calls)
    with pytest.raises(bench.LiveBudgetExhaustedError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=out_dir, run_id="res429", external_review_dir=img_root,
            max_requests=3, max_budget_usd=1.0, transport=httpx.MockTransport(lambda req: _ok_resp("OUT_OF_SCOPE", None, "x")), resume=True,
        )

    # Enforcing tight USD cap on resume refuses overspend immediately
    with pytest.raises(bench.LiveBudgetExhaustedError):
        v21.run_v2_1_regression_experiment(
            manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
            out_dir=out_dir, run_id="res429", external_review_dir=img_root,
            max_requests=10, max_budget_usd=0.004, transport=httpx.MockTransport(lambda req: _ok_resp("OUT_OF_SCOPE", None, "x")), resume=True,
        )

    # Valid resume: skips case1 (0 calls!), retries case2 stage1 -> stage2_a2 -> stage2_c (3 new calls), keeps old 3 attempts (total 6)
    def handler2(request: httpx.Request) -> httpx.Response:
        txt = json.loads(request.content.decode("utf-8"))["messages"][1]["content"][0]["text"]
        seen_in_phase2.append("stage2" if "Independent Step-1" in txt else "stage1")
        return _ok_resp("OUT_OF_SCOPE", None, "obs_2_ok")

    res = v21.run_v2_1_regression_experiment(
        manifest_path=m_path, b_summary_path=b_sum, b_predictions_path=b_pred, v5_live_dir=None,
        out_dir=out_dir, run_id="res429", external_review_dir=img_root,
        max_requests=10, max_budget_usd=1.0, sleep_fn=lambda _: None,
        transport=httpx.MockTransport(handler2), resume=True,
    )
    assert seen_in_phase2 == ["stage1", "stage2", "stage2"]
    assert res["routingAndCalls"]["ledgerTotalRequestsMade"] == 6
    assert res["arms"]["A"]["scope3ClassKnownMetrics"]["knownCorrectCount"] == 1
    assert res["arms"]["C"]["outOfScopeMetrics"]["oocFalseAcceptanceCount"] == 0


def _build_fixed_463_partial_ledger_fixture(run_dir: Path) -> None:
    """Build a deterministic 463-attempt partial ledger fixture (48 OK / 86 left) without reading live files."""
    manifest = json.loads(v5.DEFAULT_V5_MANIFEST_PATH.resolve().read_bytes().decode("utf-8"))
    cases = list(manifest["cases"])
    m_sha = bench.sha256_hex(v5.DEFAULT_V5_MANIFEST_PATH.resolve().read_bytes())
    b_by_id, _ = v21.p3._verify_and_load_reused_b_records(
        cases=cases,
        manifest_sha256=m_sha,
        b_summary_path=v5.DEFAULT_V5_B_SUMMARY_PATH,
        b_predictions_path=v5.DEFAULT_V5_B_PREDICTIONS_PATH,
        expected_model_sha256=v21.p3.DEFAULT_EXPECTED_MODEL_SHA256,
    )
    ledger = bench.PersistentBudgetLedger.load_or_create(
        run_dir=run_dir,
        max_requests=760,
        max_budget_usd=1.25,
        model_id=v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
        image_detail="high",
        resume=False,
    )
    consensus_candidates = [
        c
        for c in cases[:48]
        if b_by_id[str(c["case_id"])].get("operational_status") == "OK"
        and b_by_id[str(c["case_id"])].get("scope_decision") == "SUPPORTED"
    ][:7]
    assert len(consensus_candidates) == 7
    consensus_ids = {str(c["case_id"]) for c in consensus_candidates}

    seq = 0
    ok_costs = [0.001014] * 129 + [0.001053]  # exact sum = $0.131859
    ok_idx = 0

    def _rec_ok(cid: str, arm: str, decision: str, pred_label: str | None) -> None:
        nonlocal seq, ok_idx
        seq += 1
        cost = ok_costs[ok_idx]
        ok_idx += 1
        ledger.record_attempt(
            {
                "attempt_seq": seq,
                "case_id": cid,
                "arm": arm,
                "attempt_num": 1,
                "timestamp_utc": "2026-12-02T14:50:00+00:00",
                "model_id": v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
                "image_detail": "high",
                "reserved_worst_usd": 0.001588,
                "conservative_charge_usd": cost,
                "http_status": 200,
                "terminal_status": "OK",
                "decision": decision,
                "predicted_label": pred_label,
                "observed_exercise": "fixture_obs",
                "reasoning_brief": "fixture",
                "top3": [],
                "usage_cost_usd": cost,
                "latency_ms": 500.0,
            }
        )

    for c in cases[:48]:
        cid = str(c["case_id"])
        if cid in consensus_ids:
            b_lbl = b_by_id[cid]["scope_predicted_label"]
            _rec_ok(cid, "stage1", "SUPPORTED", b_lbl)
        else:
            _rec_ok(cid, "stage1", "OUT_OF_SCOPE", None)
            _rec_ok(cid, "stage2_a2", "OUT_OF_SCOPE", None)
            _rec_ok(cid, "stage2_c", "OUT_OF_SCOPE", None)

    for idx, c in enumerate(cases[48:104]):  # 56 partial cases -> 55*6 + 1*3 = 333 HTTP 429 attempts
        cid = str(c["case_id"])
        attempts_for_case = 6 if idx < 55 else 3
        for a_num in range(1, attempts_for_case + 1):
            seq += 1
            ledger.record_attempt(
                {
                    "attempt_seq": seq,
                    "case_id": cid,
                    "arm": "stage1",
                    "attempt_num": a_num,
                    "timestamp_utc": "2026-12-02T14:55:00+00:00",
                    "model_id": v5.DEFAULT_PINNED_SNAPSHOT_MODEL,
                    "image_detail": "high",
                    "reserved_worst_usd": 0.001588,
                    "conservative_charge_usd": 0.001588,
                    "http_status": 429,
                    "terminal_status": "ERROR",
                    "retryable": True,
                    "latency_ms": 250.0,
                    "error": "http_429",
                }
            )


def test_v2_1_resume_reuses_exact_48_fixture_cases_and_accounts_all_86_remaining(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify exact 48/86 resume accounting using a fixed 463-attempt fixture without touching live ledger."""
    fixture_dir = tmp_path / "fixed_live_48_done"
    _build_fixed_463_partial_ledger_fixture(fixture_dir)
    monkeypatch.setattr(v21, "REPO_ROOT", tmp_path)

    plan = v21.compute_v2_1_resume_plan(run_dir=fixture_dir)
    assert plan["priorLedgerPreservedUntouched"]["totalRequestsMade"] == 463
    assert plan["priorLedgerPreservedUntouched"]["measuredUsageCostUsd"] == 0.131859
    assert plan["priorLedgerPreservedUntouched"]["conservativeSpentOrReservedUsd"] == 0.660663
    assert plan["caseBreakdown"]["completedCasesCount"] == 48
    assert plan["caseBreakdown"]["completedConsensusSkipCount"] == 7
    assert plan["caseBreakdown"]["remainingCasesCount"] == 86
    assert plan["caseBreakdown"]["partialWithPrior429Count"] == 56
    assert plan["caseBreakdown"]["unstartedCount"] == 30
    assert plan["caseBreakdown"]["completedCasesCount"] + plan["caseBreakdown"]["remainingCasesCount"] == 134
    assert plan["enforcedHardCaps"]["additionalRequestsAllowed"] == 297
    assert plan["enforcedHardCaps"]["cumulativeMaxRequestsCap"] == 760
    assert plan["enforcedHardCaps"]["cumulativeLedgerMaxBudgetUsdCap"] == 1.25

    new_http_calls = 0

    def healthy_resume_handler(request: httpx.Request) -> httpx.Response:
        nonlocal new_http_calls
        new_http_calls += 1
        return _ok_resp("OUT_OF_SCOPE", None, "mock_resumed_ooc")

    res = v21.run_v2_1_regression_experiment(
        out_dir=fixture_dir,
        run_id="verify-fixture-48-86-resume",
        max_requests=plan["enforcedHardCaps"]["cumulativeMaxRequestsCap"],
        max_budget_usd=plan["enforcedHardCaps"]["cumulativeLedgerMaxBudgetUsdCap"],
        sleep_fn=lambda _: None,
        transport=httpx.MockTransport(healthy_resume_handler),
        resume=True,
    )
    # All 48 completed fixture cases (7 consensus + 41 3-step = 130 prior calls) take 0 new calls;
    # all 86 remaining cases (56 partial 429 + 30 unstarted) execute cleanly (86 * 3 = 258 calls).
    assert new_http_calls == 86 * 3
    assert res["routingAndCalls"]["ledgerTotalRequestsMade"] == 463 + 86 * 3
    assert res["routingAndCalls"]["stage1CallsSharedAsArmA"] == 134
    assert res["routingAndCalls"]["sharedConsensusSkippedCount"] == 7
    bs_after = json.loads((fixture_dir / "budget-state.json").read_text(encoding="utf-8"))
    assert bs_after["completedPairsCount"] == 130 + 86 * 3

