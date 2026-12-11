from __future__ import annotations

import hashlib
import json
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.evaluation.wf29_runner import (
    EvalBudgetConfig,
    EvalBudgetTracker,
    EvalPricingBasis,
    EvalPricingRate,
    load_manifest,
    run_wf29_evaluation,
)
from app.services.exercise_image_vision import LlmExerciseImageRecognizer
from app.services.nutrition_meal_plan_proposer import OpenAiMealPlanProposer


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def _manifest_path() -> Path:
    return _repo_root() / "data" / "evaluation" / "wf29-evaluation-manifest.json"


def _sample_pricing() -> EvalPricingBasis:
    return EvalPricingBasis(
        effective_date="2026-12-09",
        source="TEST_FIXTURE_ONLY",
        rates_by_model={
            "gpt-4.1-mini-2025-04-14": EvalPricingRate(0.40, 1.60, image_usd_per_call=0.002),
            "gpt-4o-mini-2024-07-18": EvalPricingRate(0.15, 0.60, image_usd_per_call=0.0),
        },
    )


def test_offline_runner_separates_structural_checks_from_quality_and_never_passes_unreviewed_holdout():
    report = run_wf29_evaluation(
        _manifest_path(),
        mode="offline",
        repo_root=_repo_root(),
    )

    assert report["mode"] == "offline"
    assert report["domainWritesPerformed"] == 0
    assert report["proposedThresholdsStatus"] == "PROPOSED_NOT_APPROVED"
    assert report["milestonePassClaimed"] is False
    assert report["holdoutAcceptanceStatus"] == "NOT_READY_PENDING_REVIEW"

    summary = report["summaryByWorkflow"]
    assert set(summary.keys()) == {
        "EXERCISE_IDENTIFY",
        "INBODY_EXTRACT",
        "PLAN_RANGE_CREATE",
        "NUTRITION_MEAL_PLAN",
    }
    for wf_summary in summary.values():
        assert wf_summary["evaluated"] == wf_summary["totalCases"]
        assert wf_summary["schemaValidCount"] == wf_summary["totalCases"]
        assert wf_summary["structuralCheckPassedCount"] == wf_summary["totalCases"]
        # Unreviewed/synthetic cases MUST NOT be marked contentQualityPassed!
        assert wf_summary["contentQualityPassedCount"] == 0
        assert wf_summary["contentQualityNotReviewedCount"] == wf_summary["totalCases"]
        assert wf_summary["realMediaEvaluatedCount"] == 0
        assert wf_summary["attempts"] == 0

    pr_dev = next(c for c in report["cases"] if c["caseId"] == "WF29-PR-DEV-01")
    assert pr_dev["structuralCheckPassed"] is True
    assert pr_dev["contentQualityStatus"] == "NOT_REVIEWED"
    assert pr_dev["validatorStatus"] == "SEPARATE_SPRING_WF22_REQUIRED"

    nm_hold = next(c for c in report["cases"] if c["caseId"] == "WF29-NM-HOLD-01")
    assert nm_hold["structuralCheckPassed"] is True
    assert nm_hold["details"] == {"status": "PROPOSED", "daysCount": 3}
    assert nm_hold["clarificationOrAbstentionOk"] is True
    assert nm_hold["validatorStatus"] == "SEPARATE_SPRING_WF26_REQUIRED"
    assert nm_hold["contentQualityStatus"] == "NOT_REVIEWED"
    assert nm_hold["holdoutAcceptanceEligible"] is False


def test_budget_config_rejects_negative_zero_or_non_finite_values():
    with pytest.raises(ValueError, match="WF_EVAL_INVALID_BUDGET_CONFIG"):
        EvalBudgetConfig(max_cases=0)
    with pytest.raises(ValueError, match="WF_EVAL_INVALID_BUDGET_CONFIG"):
        EvalBudgetConfig(max_attempts=-1)
    with pytest.raises(ValueError, match="WF_EVAL_INVALID_BUDGET_CONFIG"):
        EvalBudgetConfig(max_estimated_cost_usd=float("nan"))
    with pytest.raises(ValueError, match="WF_EVAL_INVALID_BUDGET_CONFIG"):
        EvalBudgetConfig(max_estimated_cost_usd=-0.5)


def test_live_mode_blocks_without_opt_in_wf_o05_approval_pricing_or_api_key():
    with pytest.raises(PermissionError, match="WF_EVAL_LIVE_OPT_IN_REQUIRED"):
        run_wf29_evaluation(_manifest_path(), mode="live", live_opt_in=False, repo_root=_repo_root())

    with pytest.raises(PermissionError, match="WF_EVAL_WF_O05_NOT_APPROVED"):
        run_wf29_evaluation(
            _manifest_path(),
            mode="live",
            live_opt_in=True,
            budget_config=EvalBudgetConfig(wf_o05_approved=False),
            repo_root=_repo_root(),
        )

    with pytest.raises(RuntimeError, match="COST_BUDGET_UNVERIFIABLE"):
        run_wf29_evaluation(
            _manifest_path(),
            mode="live",
            live_opt_in=True,
            budget_config=EvalBudgetConfig(wf_o05_approved=True, pricing_basis=None),
            repo_root=_repo_root(),
        )

    no_key_settings = Settings(openai_api_key=SecretStr(""))
    with pytest.raises(RuntimeError, match="WF_EVAL_MISSING_API_KEY"):
        run_wf29_evaluation(
            _manifest_path(),
            mode="live",
            live_opt_in=True,
            budget_config=EvalBudgetConfig(wf_o05_approved=True, pricing_basis=_sample_pricing()),
            app_settings=no_key_settings,
            repo_root=_repo_root(),
        )


def test_remaining_attempts_caps_adapter_retries_and_missing_usage_retains_reservation(tmp_path: Path):
    img_bytes = b"\xff\xd8\xff\xe0FAKE_JPEG"
    img_path = tmp_path / "ex.jpg"
    img_path.write_bytes(img_bytes)
    img_sha = hashlib.sha256(img_bytes).hexdigest()

    manifest = {
        "dataset_version": "0.1.0-test",
        "cases": [
            {
                "caseId": "FAKE-EX-1",
                "workflow": "EXERCISE_IDENTIFY",
                "split": "DEVELOPMENT",
                "sourceAndRights": {"ownerApproved": True, "piiDeidentified": True},
                "artifact": {"status": "ARTIFACT_READY", "path": "ex.jpg", "sha256": img_sha, "mimeType": "image/jpeg"},
                "groundTruth": {"expectedDecision": "SUPPORTED", "acceptableLabels": ["Plank"]},
                "labelReview": {"status": "APPROVED"},
            },
            {
                "caseId": "FAKE-EX-2",
                "workflow": "EXERCISE_IDENTIFY",
                "split": "DEVELOPMENT",
                "sourceAndRights": {"ownerApproved": True, "piiDeidentified": True},
                "artifact": {"status": "ARTIFACT_READY", "path": "ex.jpg", "sha256": img_sha, "mimeType": "image/jpeg"},
                "groundTruth": {"expectedDecision": "SUPPORTED", "acceptableLabels": ["Plank"]},
                "labelReview": {"status": "APPROVED"},
            },
        ],
    }
    mf = tmp_path / "m.json"
    mf.write_text(json.dumps(manifest), encoding="utf-8")

    seen_calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal seen_calls
        seen_calls += 1
        # Return 503 on first call, or valid JSON without usage!
        # Since max_attempts=1, adapter MUST NOT retry even though settings.exercise_image_vision_max_retries=2!
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "decision": "SUPPORTED",
                                    "predicted_label": "Plank",
                                    "observed_exercise": "Forearm plank",
                                    "reasoning_brief": "Clear plank posture",
                                    "ask_reason": None,
                                    "out_of_scope_detail": None,
                                }
                            )
                        }
                    }
                ]
                # Deliberately omit 'usage' -> missing usage!
            },
        )

    transport = httpx.MockTransport(handler)
    settings_obj = Settings(
        openai_api_key=SecretStr("sk-fake"),
        exercise_image_vision_max_retries=2,
        exercise_image_vision_max_completion_tokens=300,
    )

    report = run_wf29_evaluation(
        mf,
        mode="live",
        live_opt_in=True,
        app_settings=settings_obj,
        budget_config=EvalBudgetConfig(
            wf_o05_approved=True,
            pricing_basis=_sample_pricing(),
            max_cases=5,
            max_attempts=1,  # Strictly 1 attempt total (< 1 + 2 configured retries)
            max_output_tokens_budget=5000,
        ),
        repo_root=tmp_path,
        exercise_recognizer_factory=lambda eff_retries: LlmExerciseImageRecognizer(
            provider="openai",
            model_name="gpt-4.1-mini-2025-04-14",
            api_key_getter=lambda: "sk-fake",
            max_completion_tokens=300,
            max_retries=eff_retries,
            transport=transport,
        ),
    )

    assert seen_calls == 1
    by_id = {c["caseId"]: c for c in report["cases"]}
    assert by_id["FAKE-EX-1"]["executionStatus"] == "EVALUATED"
    assert by_id["FAKE-EX-1"]["tokensComplete"] is False
    assert by_id["FAKE-EX-2"]["executionStatus"] == "BUDGET_STOPPED"
    assert by_id["FAKE-EX-2"]["details"]["stopReason"] == "WF_EVAL_MAX_ATTEMPTS_REACHED"
    assert report["budget"]["tokensComplete"] is False
    assert report["budget"]["knownOutputTokensUsed"] is None
    assert report["budget"]["unreconciledOutputTokensPending"] == 300


def test_exception_after_dispatch_retains_reservation_and_usd_cap_blocks(tmp_path: Path):
    manifest = {
        "dataset_version": "0.1.0-test",
        "cases": [
            {
                "caseId": "FAKE-NM-1",
                "workflow": "NUTRITION_MEAL_PLAN",
                "split": "DEVELOPMENT",
                "artifact": {"status": "FIXTURE_READY"},
                "inputFixture": {
                    "requestedPeriod": {
                        "startDate": "2026-12-30",
                        "endExclusive": "2027-01-01",
                        "inclusiveEndDate": "2026-12-31",
                        "totalDays": 2,
                    },
                    "modelContext": {"coachingMode": "SELF_DIRECTED"},
                    "foodCandidates": [{"catalogKey": "food-1", "name": "Chicken", "portions": []}],
                },
                "groundTruth": {"expectedStatus": "PROPOSED", "expectedTotalDays": 2},
                "labelReview": {"status": "SYNTHETIC_DEV_ONLY"},
            },
            {
                "caseId": "FAKE-NM-2",
                "workflow": "NUTRITION_MEAL_PLAN",
                "split": "DEVELOPMENT",
                "artifact": {"status": "FIXTURE_READY"},
                "inputFixture": {
                    "requestedPeriod": {
                        "startDate": "2027-01-02",
                        "endExclusive": "2027-01-04",
                        "inclusiveEndDate": "2027-01-03",
                        "totalDays": 2,
                    },
                    "modelContext": {"coachingMode": "SELF_DIRECTED"},
                    "foodCandidates": [{"catalogKey": "food-1", "name": "Chicken", "portions": []}],
                },
                "groundTruth": {"expectedStatus": "PROPOSED", "expectedTotalDays": 2},
                "labelReview": {"status": "SYNTHETIC_DEV_ONLY"},
            },
        ],
    }
    mf = tmp_path / "nm.json"
    mf.write_text(json.dumps(manifest), encoding="utf-8")

    # 1. Exception after dispatch retains full upper-bound reservation
    def failing_handler(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("Simulated network timeout")

    settings_obj = Settings(
        openai_api_key=SecretStr("sk-fake"),
        nutrition_meal_plan_max_retries=0,
        nutrition_meal_plan_max_completion_tokens=2500,
    )
    report_err = run_wf29_evaluation(
        mf,
        mode="live",
        live_opt_in=True,
        app_settings=settings_obj,
        budget_config=EvalBudgetConfig(
            wf_o05_approved=True,
            pricing_basis=_sample_pricing(),
            max_cases=5,
            max_attempts=5,
            max_output_tokens_budget=4000,
        ),
        repo_root=tmp_path,
        meal_plan_proposer_factory=lambda: OpenAiMealPlanProposer(
            settings_obj, transport=httpx.MockTransport(failing_handler)
        ),
    )
    assert report_err["cases"][0]["details"]["status"] == "PROVIDER_ERROR"
    assert report_err["cases"][0]["structuralCheckPassed"] is False
    assert report_err["cases"][1]["executionStatus"] == "BUDGET_STOPPED"
    assert report_err["budget"]["unreconciledOutputTokensPending"] == 2500
    assert report_err["budget"]["tokensComplete"] is False

    # 1b. Unhandled exception raised from adapter also retains upper-bound reservation
    class RaisingProposer:
        def propose(self, _req):
            raise RuntimeError("Unhandled transport crash")

    report_crash = run_wf29_evaluation(
        mf,
        mode="live",
        live_opt_in=True,
        app_settings=settings_obj,
        budget_config=EvalBudgetConfig(
            wf_o05_approved=True,
            pricing_basis=_sample_pricing(),
            max_cases=5,
            max_attempts=5,
            max_output_tokens_budget=4000,
        ),
        repo_root=tmp_path,
        meal_plan_proposer_factory=lambda: RaisingProposer(),  # type: ignore[return-value]
    )
    assert report_crash["cases"][0]["executionStatus"] == "ERROR"
    assert report_crash["cases"][1]["executionStatus"] == "BUDGET_STOPPED"
    assert report_crash["budget"]["unreconciledOutputTokensPending"] == 2500
    assert report_crash["budget"]["attemptsUsed"] == 1

    # 2. Tight USD cap blocks before dispatch (0 HTTP calls)
    called = 0

    def counting_handler(_request: httpx.Request) -> httpx.Response:
        nonlocal called
        called += 1
        return httpx.Response(500)

    report_usd = run_wf29_evaluation(
        mf,
        mode="live",
        live_opt_in=True,
        app_settings=settings_obj,
        budget_config=EvalBudgetConfig(
            wf_o05_approved=True,
            pricing_basis=_sample_pricing(),
            max_cases=5,
            max_attempts=5,
            max_output_tokens_budget=10000,
            max_estimated_cost_usd=0.0001,  # Too small for even 1 call
        ),
        repo_root=tmp_path,
        meal_plan_proposer_factory=lambda: OpenAiMealPlanProposer(
            settings_obj, transport=httpx.MockTransport(counting_handler)
        ),
    )
    assert called == 0
    assert report_usd["cases"][0]["executionStatus"] == "BUDGET_STOPPED"
    assert report_usd["cases"][0]["details"]["stopReason"] == "WF_EVAL_USD_CAP_EXCEEDED"


def test_holdout_acceptance_skips_unreviewed_cases_in_live_mode():
    settings_obj = Settings(openai_api_key=SecretStr("sk-fake"))
    report = run_wf29_evaluation(
        _manifest_path(),
        mode="live",
        eval_purpose="holdout_acceptance",
        live_opt_in=True,
        app_settings=settings_obj,
        budget_config=EvalBudgetConfig(
            wf_o05_approved=True,
            pricing_basis=_sample_pricing(),
            max_cases=20,
            max_attempts=20,
            max_output_tokens_budget=50000,
        ),
        repo_root=_repo_root(),
        workflows_filter={"PLAN_RANGE_CREATE", "NUTRITION_MEAL_PLAN"},
    )
    holdout_cases = [c for c in report["cases"] if c["split"] == "HOLDOUT"]
    assert len(holdout_cases) == 2
    assert all(c["executionStatus"] == "SKIPPED_NOT_READY_FOR_HOLDOUT" for c in holdout_cases)
    assert report["budget"]["attemptsUsed"] == 0


def test_budget_tracker_reconciles_unknown_tokens_without_losing_reservation():
    tracker = EvalBudgetTracker(
        EvalBudgetConfig(max_cases=3, max_attempts=3, max_output_tokens_budget=5000)
    )
    r1 = tracker.reserve_for_case(
        model_name="gpt-4o-mini-2024-07-18",
        configured_retries=0,
        per_call_output_tokens=2500,
        is_vision=False,
    )
    assert r1.allowed is True
    tracker.reconcile_case(
        r1,
        actual_attempts=1,
        input_tokens=None,
        output_tokens=None,
        tokens_complete=False,
        per_call_output_tokens=2500,
        model_name="gpt-4o-mini-2024-07-18",
        is_vision=False,
    )
    assert tracker.tokens_complete is False
    assert tracker.unreconciled_output_tokens_pending == 2500

    r2 = tracker.reserve_for_case(
        model_name="gpt-4o-mini-2024-07-18",
        configured_retries=0,
        per_call_output_tokens=2500,
        is_vision=False,
    )
    assert r2.allowed is True
    tracker.reconcile_case(
        r2,
        actual_attempts=1,
        input_tokens=500,
        output_tokens=1000,
        tokens_complete=True,
        per_call_output_tokens=2500,
        model_name="gpt-4o-mini-2024-07-18",
        is_vision=False,
    )

    r3 = tracker.reserve_for_case(
        model_name="gpt-4o-mini-2024-07-18",
        configured_retries=0,
        per_call_output_tokens=2500,
        is_vision=False,
    )
    assert r3.allowed is False
    assert r3.stop_reason == "WF_EVAL_TOKEN_BUDGET_EXCEEDED"


def test_manifest_has_development_and_holdout_splits_for_all_four_workflows():
    manifest = load_manifest(_manifest_path())
    cases = manifest["cases"]
    for wf in ["EXERCISE_IDENTIFY", "INBODY_EXTRACT", "PLAN_RANGE_CREATE", "NUTRITION_MEAL_PLAN"]:
        splits = {c["split"] for c in cases if c["workflow"] == wf}
        assert "DEVELOPMENT" in splits
        assert "HOLDOUT" in splits
