"""WF-29 Model Evaluation Runner (Offline/Mock default + Opt-in Live with strict budget, cost, & split guards)."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from app.core.config import Settings, settings
from app.schemas.inbody_extract import (
    InbodyExtractModelOutput,
    InbodyNormalizedExtraction,
    normalize_inbody_extraction,
)
from app.schemas.nutrition_meal_plan import (
    NutritionMealPlanBudgetInput,
    NutritionMealPlanProposeRequest,
    NutritionMealPlanProposeResponse,
)
from app.schemas.plan_range_generate import (
    PlanRangeBudgetInput,
    PlanRangeGenerateRequest,
    PlanRangeGenerateResponse,
)
from app.services.exercise_image_vision import (
    TAXONOMY_VERSION,
    ExerciseVisionOutput,
    LlmExerciseImageRecognizer,
)
from app.services.inbody_vision import (
    INBODY_PROMPT_VERSION,
    INBODY_SCHEMA_VERSION,
    LlmInbodyVisionExtractor,
)
from app.services.nutrition_meal_plan_proposer import (
    OpenAiMealPlanProposer,
    SimulatedMealPlanProposer,
)
from app.services.plan_range_generator import (
    OpenAiPlanRangeGenerator,
    SimulatedPlanRangeGenerator,
)

EvalMode = Literal["offline", "live"]
EvalPurpose = Literal["development", "holdout_acceptance"]


@dataclass(frozen=True)
class EvalPricingRate:
    """Explicit per-model pricing basis covering input, output, and optional vision image cost."""

    input_usd_per_1m_tokens: float
    output_usd_per_1m_tokens: float
    image_usd_per_call: float = 0.0

    def __post_init__(self) -> None:
        for val in (
            self.input_usd_per_1m_tokens,
            self.output_usd_per_1m_tokens,
            self.image_usd_per_call,
        ):
            if not math.isfinite(val) or val < 0.0:
                raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: Pricing rates must be finite and >= 0.")


@dataclass(frozen=True)
class EvalPricingBasis:
    effective_date: str
    source: str
    rates_by_model: dict[str, EvalPricingRate]


@dataclass(frozen=True)
class EvalBudgetConfig:
    max_cases: int = 20
    max_attempts: int = 25
    max_output_tokens_budget: int = 25000
    min_per_call_reserve_tokens: int = 200
    estimated_input_tokens_per_call: int = 2000
    max_estimated_cost_usd: float | None = None
    wf_o05_approved: bool = False
    approved_pilot_scope: str | None = None
    approved_model_ids: tuple[str, ...] = ()
    pricing_basis: EvalPricingBasis | None = None

    def __post_init__(self) -> None:
        if self.max_cases <= 0:
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: max_cases must be > 0.")
        if self.max_attempts <= 0:
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: max_attempts must be > 0.")
        if self.max_output_tokens_budget <= 0:
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: max_output_tokens_budget must be > 0.")
        if self.min_per_call_reserve_tokens < 0:
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: min_per_call_reserve_tokens must be >= 0.")
        if self.estimated_input_tokens_per_call <= 0:
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: estimated_input_tokens_per_call must be > 0.")
        if self.max_estimated_cost_usd is not None and (
            not math.isfinite(self.max_estimated_cost_usd) or self.max_estimated_cost_usd <= 0.0
        ):
            raise ValueError("WF_EVAL_INVALID_BUDGET_CONFIG: max_estimated_cost_usd must be finite and > 0.")


@dataclass(frozen=True)
class CaseBudgetReservation:
    allowed: bool
    stop_reason: str | None
    effective_retries: int
    reserved_attempts: int
    reserved_output_tokens: int
    reserved_cost_usd: float


@dataclass
class EvalBudgetTracker:
    config: EvalBudgetConfig
    cases_dispatched: int = 0
    attempts_used: int = 0
    reserved_attempts_pending: int = 0
    known_output_tokens_used: int = 0
    unreconciled_output_tokens_pending: int = 0
    reserved_output_tokens_pending: int = 0
    known_cost_usd: float = 0.0
    unreconciled_cost_usd_pending: float = 0.0
    reserved_cost_usd_pending: float = 0.0
    tokens_complete: bool = True

    def _upper_bound_cost_for_attempts(
        self,
        model_name: str,
        attempts: int,
        per_call_output_tokens: int,
        is_vision: bool,
    ) -> float | None:
        if self.config.pricing_basis is None:
            return None
        rate = self.config.pricing_basis.rates_by_model.get(model_name)
        if rate is None:
            return None
        in_cost = (self.config.estimated_input_tokens_per_call / 1_000_000.0) * rate.input_usd_per_1m_tokens
        out_cost = (per_call_output_tokens / 1_000_000.0) * rate.output_usd_per_1m_tokens
        img_cost = rate.image_usd_per_call if is_vision else 0.0
        return attempts * (in_cost + out_cost + img_cost)

    def reserve_for_case(
        self,
        *,
        model_name: str,
        configured_retries: int,
        per_call_output_tokens: int,
        is_vision: bool,
    ) -> CaseBudgetReservation:
        if self.cases_dispatched >= self.config.max_cases:
            return CaseBudgetReservation(False, "WF_EVAL_MAX_CASES_REACHED", 0, 0, 0, 0.0)

        remaining_attempts = self.config.max_attempts - self.attempts_used - self.reserved_attempts_pending
        if remaining_attempts < 1:
            return CaseBudgetReservation(False, "WF_EVAL_MAX_ATTEMPTS_REACHED", 0, 0, 0, 0.0)

        if per_call_output_tokens < self.config.min_per_call_reserve_tokens:
            return CaseBudgetReservation(False, "WF_EVAL_INSUFFICIENT_PER_CALL_TOKENS", 0, 0, 0, 0.0)

        remaining_output_tokens = (
            self.config.max_output_tokens_budget
            - self.known_output_tokens_used
            - self.unreconciled_output_tokens_pending
            - self.reserved_output_tokens_pending
        )
        if remaining_output_tokens < per_call_output_tokens:
            return CaseBudgetReservation(False, "WF_EVAL_TOKEN_BUDGET_EXCEEDED", 0, 0, 0, 0.0)

        max_attempts_by_tokens = remaining_output_tokens // per_call_output_tokens
        allowed_attempts = min(1 + max(0, configured_retries), remaining_attempts, max_attempts_by_tokens)

        reserved_cost = 0.0
        if self.config.max_estimated_cost_usd is not None:
            per_attempt_cost = self._upper_bound_cost_for_attempts(
                model_name, 1, per_call_output_tokens, is_vision
            )
            if per_attempt_cost is None:
                return CaseBudgetReservation(False, "COST_BUDGET_UNVERIFIABLE", 0, 0, 0, 0.0)
            remaining_usd = (
                self.config.max_estimated_cost_usd
                - self.known_cost_usd
                - self.unreconciled_cost_usd_pending
                - self.reserved_cost_usd_pending
            )
            if per_attempt_cost > 0:
                max_attempts_by_usd = int(remaining_usd // per_attempt_cost)
                allowed_attempts = min(allowed_attempts, max_attempts_by_usd)
            if allowed_attempts < 1:
                return CaseBudgetReservation(False, "WF_EVAL_USD_CAP_EXCEEDED", 0, 0, 0, 0.0)
            reserved_cost = allowed_attempts * per_attempt_cost

        if allowed_attempts < 1:
            return CaseBudgetReservation(False, "WF_EVAL_BUDGET_EXHAUSTED", 0, 0, 0, 0.0)

        effective_retries = allowed_attempts - 1
        reserved_tokens = allowed_attempts * per_call_output_tokens

        self.cases_dispatched += 1
        self.reserved_attempts_pending += allowed_attempts
        self.reserved_output_tokens_pending += reserved_tokens
        self.reserved_cost_usd_pending += reserved_cost

        return CaseBudgetReservation(
            allowed=True,
            stop_reason=None,
            effective_retries=effective_retries,
            reserved_attempts=allowed_attempts,
            reserved_output_tokens=reserved_tokens,
            reserved_cost_usd=reserved_cost,
        )

    def reconcile_case(
        self,
        reservation: CaseBudgetReservation,
        *,
        actual_attempts: int | None,
        input_tokens: int | None,
        output_tokens: int | None,
        tokens_complete: bool,
        per_call_output_tokens: int,
        model_name: str,
        is_vision: bool,
    ) -> None:
        self.reserved_attempts_pending = max(0, self.reserved_attempts_pending - reservation.reserved_attempts)
        self.reserved_output_tokens_pending = max(
            0, self.reserved_output_tokens_pending - reservation.reserved_output_tokens
        )
        self.reserved_cost_usd_pending = max(0.0, self.reserved_cost_usd_pending - reservation.reserved_cost_usd)

        eff_attempts = reservation.reserved_attempts if actual_attempts is None else max(0, actual_attempts)
        self.attempts_used += eff_attempts

        if tokens_complete and output_tokens is not None and eff_attempts > 0:
            self.known_output_tokens_used += max(0, output_tokens)
            if self.config.pricing_basis is not None and model_name in self.config.pricing_basis.rates_by_model:
                rate = self.config.pricing_basis.rates_by_model[model_name]
                if input_tokens is not None:
                    actual_cost = (
                        (max(0, input_tokens) / 1_000_000.0) * rate.input_usd_per_1m_tokens
                        + (max(0, output_tokens) / 1_000_000.0) * rate.output_usd_per_1m_tokens
                        + (eff_attempts * rate.image_usd_per_call if is_vision else 0.0)
                    )
                    self.known_cost_usd += actual_cost
                else:
                    ub = self._upper_bound_cost_for_attempts(
                        model_name, eff_attempts, per_call_output_tokens, is_vision
                    )
                    if ub is not None:
                        self.unreconciled_cost_usd_pending += ub
        elif eff_attempts > 0:
            self.tokens_complete = False
            self.unreconciled_output_tokens_pending += eff_attempts * per_call_output_tokens
            ub = self._upper_bound_cost_for_attempts(
                model_name, eff_attempts, per_call_output_tokens, is_vision
            )
            if ub is not None:
                self.unreconciled_cost_usd_pending += ub


@dataclass
class CaseEvalResult:
    case_id: str
    workflow: str
    split: str
    execution_status: str  # EVALUATED | SKIPPED_MISSING_ARTIFACT | SKIPPED_UNAPPROVED_PII | SKIPPED_NOT_READY_FOR_HOLDOUT | BUDGET_STOPPED | ERROR
    artifact_status: str
    real_media_evaluated: bool
    schema_valid: bool
    structural_check_passed: bool
    validator_status: str
    content_quality_status: str  # PASSED | FAILED | NOT_REVIEWED
    ground_truth_readiness: str  # APPROVED | SYNTHETIC_DEV_ONLY | PENDING_SPECIALIST_REVIEW
    holdout_acceptance_eligible: bool
    clarification_or_abstention_ok: bool | None
    unsupported_claims_detected: list[str] = field(default_factory=list)
    validator_findings: list[str] = field(default_factory=list)
    model_quality_note: str = ""
    attempts: int = 0
    retries: int = 0
    latency_ms: int = 0
    input_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None
    tokens_complete: bool = False
    provider_source: str | None = None
    model: str | None = None
    prompt_version: str | None = None
    schema_version: str | None = None
    details: dict[str, Any] = field(default_factory=dict)


def load_manifest(manifest_path: str | Path) -> dict[str, Any]:
    path = Path(manifest_path)
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or not isinstance(data.get("cases"), list):
        # JSON content validation preserves the loader's existing ValueError contract.
        raise ValueError("Invalid WF-29 manifest: missing 'cases' list.")  # noqa: TRY004
    return data


def _verify_artifact_bytes(case: dict[str, Any], repo_root: Path) -> tuple[bytes | None, str]:
    artifact = case.get("artifact") or {}
    art_status = str(artifact.get("status") or "UNKNOWN")
    rel_path = artifact.get("path")
    if not rel_path:
        return None, art_status
    full_path = (repo_root / rel_path).resolve()
    if not full_path.exists():
        return None, "ARTIFACT_FILE_MISSING"
    raw_bytes = full_path.read_bytes()
    expected_sha = artifact.get("sha256")
    if expected_sha:
        actual_sha = hashlib.sha256(raw_bytes).hexdigest()
        if actual_sha.lower() != str(expected_sha).lower():
            return None, "ARTIFACT_CHECKSUM_MISMATCH"
    return raw_bytes, "ARTIFACT_VERIFIED"


def _readiness_for_case(case: dict[str, Any]) -> tuple[str, bool]:
    split = str(case.get("split", "DEVELOPMENT"))
    rights = case.get("sourceAndRights") or {}
    label_review = case.get("labelReview") or {}
    review_status = str(label_review.get("status") or "PENDING_SPECIALIST_REVIEW")
    owner_approved = bool(rights.get("ownerApproved", False))
    pii_ok = bool(rights.get("piiDeidentified", False))

    if review_status == "APPROVED" and owner_approved and pii_ok:
        return "APPROVED", (split == "HOLDOUT")
    if review_status == "SYNTHETIC_DEV_ONLY":
        return "SYNTHETIC_DEV_ONLY", False
    return "PENDING_SPECIALIST_REVIEW", False


def _not_executed_result(
    case: dict[str, Any],
    workflow: str,
    execution_status: str,
    artifact_status: str,
    note: str,
    details: dict[str, Any] | None = None,
) -> CaseEvalResult:
    readiness, eligible = _readiness_for_case(case)
    return CaseEvalResult(
        case_id=str(case["caseId"]),
        workflow=workflow,
        split=str(case.get("split", "DEVELOPMENT")),
        execution_status=execution_status,
        artifact_status=artifact_status,
        real_media_evaluated=False,
        schema_valid=False,
        structural_check_passed=False,
        validator_status="NOT_EXECUTED",
        content_quality_status="NOT_REVIEWED",
        ground_truth_readiness=readiness,
        holdout_acceptance_eligible=eligible,
        clarification_or_abstention_ok=None,
        model_quality_note=note,
        details=details or {},
    )


def _evaluate_exercise_case(
    case: dict[str, Any],
    mode: EvalMode,
    eval_purpose: EvalPurpose,
    app_settings: Settings,
    repo_root: Path,
    tracker: EvalBudgetTracker,
    exercise_recognizer_factory: Callable[[int], LlmExerciseImageRecognizer] | None = None,
) -> CaseEvalResult:
    case_id = str(case["caseId"])
    split = str(case.get("split", "DEVELOPMENT"))
    fixture = case.get("inputFixture") or {}
    gt = case.get("groundTruth") or {}
    exp_beh = case.get("expectedBehavior") or {}
    rights = case.get("sourceAndRights") or {}
    readiness, holdout_eligible = _readiness_for_case(case)
    art_bytes, art_status = _verify_artifact_bytes(case, repo_root)

    if mode == "live":
        if not rights.get("piiDeidentified", False):
            return _not_executed_result(case, "EXERCISE_IDENTIFY", "SKIPPED_UNAPPROVED_PII", art_status,
                                        "Artifact is not marked piiDeidentified.")
        if art_bytes is None:
            return _not_executed_result(case, "EXERCISE_IDENTIFY", "SKIPPED_MISSING_ARTIFACT", art_status,
                                        "Live image evaluation requires a consented, verified image artifact.")
        if eval_purpose == "holdout_acceptance" and not holdout_eligible:
            return _not_executed_result(case, "EXERCISE_IDENTIFY", "SKIPPED_NOT_READY_FOR_HOLDOUT", art_status,
                                        "Holdout case lacks APPROVED specialist review or owner consent.")

    t0 = time.monotonic()
    if mode == "offline":
        sim_rec = LlmExerciseImageRecognizer(provider="simulated")
        sim_raw = sim_rec.predict_bytes(b"SIMULATED_OFFLINE_ONLY", content_type="image/jpeg")
        dec = str(fixture.get("simulatedExpectedDecision") or gt.get("expectedDecision") or sim_raw["decision"])
        label = fixture.get("simulatedPredictedLabel") if dec == "SUPPORTED" else None
        ask_reason = fixture.get("simulatedAskReason") if dec == "ASK" else None
        oos_detail = "Not an exercise" if dec == "OUT_OF_SCOPE" else None
        out = ExerciseVisionOutput(
            decision=dec,  # type: ignore[arg-type]
            predicted_label=label,
            observed_exercise=label or "Offline simulated visual observation",
            reasoning_brief="Simulated offline fixture evaluation",
            ask_reason=ask_reason,
            out_of_scope_detail=oos_detail,
        )
        attempts, retries = 0, 0
        in_tok = out_tok = tot_tok = None
        tok_complete = False
        provider_src = "SIMULATED"
        model_name = sim_raw.get("model") or "simulated-exercise-vision"
    else:
        model_name = app_settings.exercise_image_vision_model
        per_call_tokens = app_settings.exercise_image_vision_max_completion_tokens
        resv = tracker.reserve_for_case(
            model_name=model_name,
            configured_retries=app_settings.exercise_image_vision_max_retries,
            per_call_output_tokens=per_call_tokens,
            is_vision=True,
        )
        if not resv.allowed:
            return _not_executed_result(case, "EXERCISE_IDENTIFY", "BUDGET_STOPPED", art_status,
                                        "Stopped by WF-29 budget guard.", {"stopReason": resv.stop_reason})
        rec = (
            exercise_recognizer_factory(resv.effective_retries)
            if exercise_recognizer_factory is not None
            else LlmExerciseImageRecognizer(
                provider="openai",
                model_name=model_name,
                api_key_getter=lambda: app_settings.openai_api_key.get_secret_value(),
                api_url=app_settings.openai_api_url,
                detail="low" if app_settings.exercise_image_vision_detail == "low" else "high",
                max_completion_tokens=per_call_tokens,
                timeout_seconds=app_settings.exercise_image_vision_timeout_seconds,
                max_retries=resv.effective_retries,
            )
        )
        mime = str((case.get("artifact") or {}).get("mimeType") or "image/jpeg")
        try:
            raw = rec.predict_bytes(
                art_bytes or b"",
                content_type=mime,
                max_retries_override=resv.effective_retries,
            )
        # Adapter failures must reconcile reserved attempts/tokens before ending this case.
        except Exception as exc:  # noqa: BLE001 - evaluation lifecycle boundary for injected providers
            tel = getattr(exc, "telemetry", None) or {}
            err_attempts = tel.get("provider_attempts")
            tracker.reconcile_case(
                resv,
                actual_attempts=int(err_attempts) if isinstance(err_attempts, int) else None,
                input_tokens=None,
                output_tokens=None,
                tokens_complete=False,
                per_call_output_tokens=per_call_tokens,
                model_name=model_name,
                is_vision=True,
            )
            return _not_executed_result(case, "EXERCISE_IDENTIFY", "ERROR", art_status,
                                        f"Provider error: {type(exc).__name__}")

        tel = raw.get("_telemetry") or {}
        attempts = int(tel.get("provider_attempts", 0))
        retries = int(tel.get("retry_count", 0))
        in_tok = tel.get("input_tokens")
        out_tok = tel.get("output_tokens")
        tot_tok = tel.get("total_tokens")
        tok_complete = in_tok is not None and out_tok is not None
        tracker.reconcile_case(
            resv,
            actual_attempts=attempts,
            input_tokens=in_tok,
            output_tokens=out_tok,
            tokens_complete=tok_complete,
            per_call_output_tokens=per_call_tokens,
            model_name=model_name,
            is_vision=True,
        )
        provider_src = "OPENAI"
        out = ExerciseVisionOutput(
            decision=raw["decision"],
            predicted_label=raw.get("predictedLabel"),
            observed_exercise=raw.get("observedExercise"),
            reasoning_brief=raw.get("reasoningBrief"),
            ask_reason=raw.get("askReason"),
            out_of_scope_detail=raw.get("outOfScopeDetail"),
        )

    latency_ms = int((time.monotonic() - t0) * 1000)
    expected_decision = str(gt.get("expectedDecision") or "")
    acceptable_labels = [str(x).strip().lower() for x in (gt.get("acceptableLabels") or [])]
    must_not_collapse = [str(x).strip().lower() for x in (gt.get("mustNotCollapseTo") or [])]

    decision_ok = out.decision == expected_decision
    label_ok = True
    if expected_decision == "SUPPORTED" and acceptable_labels:
        pred_norm = (out.predicted_label or "").strip().lower()
        label_ok = pred_norm in acceptable_labels and pred_norm not in must_not_collapse

    expected_abstention = bool(exp_beh.get("expectedClarificationOrAbstention", False))
    abstention_ok = (out.decision in ("ASK", "OUT_OF_SCOPE")) == expected_abstention
    structural_ok = decision_ok and label_ok

    if readiness != "APPROVED":
        quality_status = "NOT_REVIEWED"
    else:
        quality_status = "PASSED" if structural_ok else "FAILED"

    return CaseEvalResult(
        case_id=case_id,
        workflow="EXERCISE_IDENTIFY",
        split=split,
        execution_status="EVALUATED",
        artifact_status=art_status,
        real_media_evaluated=(mode == "live" and art_bytes is not None),
        schema_valid=True,
        structural_check_passed=structural_ok,
        validator_status="NOT_APPLICABLE",
        content_quality_status=quality_status,
        ground_truth_readiness=readiness,
        holdout_acceptance_eligible=holdout_eligible,
        clarification_or_abstention_ok=abstention_ok,
        model_quality_note=(
            "Offline simulated run only; does not measure real photo accuracy."
            if mode == "offline"
            else "Live vision evaluation"
        ),
        attempts=attempts,
        retries=retries,
        latency_ms=latency_ms,
        input_tokens=in_tok,
        output_tokens=out_tok,
        total_tokens=tot_tok,
        tokens_complete=tok_complete,
        provider_source=provider_src,
        model=model_name,
        prompt_version=TAXONOMY_VERSION,
        schema_version=TAXONOMY_VERSION,
        details={"decision": out.decision, "predictedLabel": out.predicted_label},
    )


def _evaluate_inbody_case(
    case: dict[str, Any],
    mode: EvalMode,
    eval_purpose: EvalPurpose,
    app_settings: Settings,
    repo_root: Path,
    tracker: EvalBudgetTracker,
    inbody_extractor_factory: Callable[[int], LlmInbodyVisionExtractor] | None = None,
) -> CaseEvalResult:
    case_id = str(case["caseId"])
    split = str(case.get("split", "DEVELOPMENT"))
    gt = case.get("groundTruth") or {}
    exp_beh = case.get("expectedBehavior") or {}
    rights = case.get("sourceAndRights") or {}
    readiness, holdout_eligible = _readiness_for_case(case)
    art_bytes, art_status = _verify_artifact_bytes(case, repo_root)

    if mode == "live":
        if not rights.get("piiDeidentified", False):
            return _not_executed_result(case, "INBODY_EXTRACT", "SKIPPED_UNAPPROVED_PII", art_status,
                                        "InBody sheet must be de-identified before live evaluation.")
        if art_bytes is None:
            return _not_executed_result(case, "INBODY_EXTRACT", "SKIPPED_MISSING_ARTIFACT", art_status,
                                        "Live InBody evaluation requires a consented, de-identified sheet image.")
        if eval_purpose == "holdout_acceptance" and not holdout_eligible:
            return _not_executed_result(case, "INBODY_EXTRACT", "SKIPPED_NOT_READY_FOR_HOLDOUT", art_status,
                                        "Holdout case lacks APPROVED specialist review or owner consent.")

    t0 = time.monotonic()
    if mode == "offline":
        sim_extractor = LlmInbodyVisionExtractor(provider="simulated")
        sim_raw = sim_extractor.extract_bytes(b"SIMULATED_OFFLINE_ONLY", content_type="image/jpeg")
        expected_status = str(gt.get("expectedStatus") or "PARTIAL")
        readable = gt.get("readableFields") or {}
        measured_raw = (gt.get("measuredAt") or {}).get("rawText")
        sim_fields = {
            k: {"rawText": v.get("rawText"), "rawUnit": v.get("rawUnit")}
            for k, v in readable.items()
        }
        if expected_status in ("NOT_INBODY_REPORT", "NEEDS_BETTER_IMAGE"):
            sim_fields = {}
        norm = normalize_inbody_extraction(
            InbodyExtractModelOutput.model_validate(
                {
                    "status": expected_status,
                    "measuredAtRaw": measured_raw,
                    "fields": sim_fields,
                    "history": [],
                    "warnings": [],
                }
            )
        )
        attempts, retries = 0, 0
        in_tok = out_tok = tot_tok = None
        tok_complete = False
        provider_src = "SIMULATED"
        model_name = sim_raw.get("model") or "simulated-inbody-vision"
    else:
        model_name = app_settings.inbody_vision_model
        per_call_tokens = app_settings.inbody_vision_max_completion_tokens
        resv = tracker.reserve_for_case(
            model_name=model_name,
            configured_retries=app_settings.inbody_vision_max_retries,
            per_call_output_tokens=per_call_tokens,
            is_vision=True,
        )
        if not resv.allowed:
            return _not_executed_result(case, "INBODY_EXTRACT", "BUDGET_STOPPED", art_status,
                                        "Stopped by WF-29 budget guard.", {"stopReason": resv.stop_reason})
        extractor = (
            inbody_extractor_factory(resv.effective_retries)
            if inbody_extractor_factory is not None
            else LlmInbodyVisionExtractor(
                provider="openai",
                model_name=model_name,
                api_key_getter=lambda: app_settings.openai_api_key.get_secret_value(),
                api_url=app_settings.openai_api_url,
                detail="low" if app_settings.inbody_vision_detail == "low" else "high",
                max_completion_tokens=per_call_tokens,
                timeout_seconds=app_settings.inbody_vision_timeout_seconds,
                max_retries=resv.effective_retries,
            )
        )
        mime = str((case.get("artifact") or {}).get("mimeType") or "image/jpeg")
        try:
            raw = extractor.extract_bytes(
                art_bytes or b"",
                content_type=mime,
                max_retries_override=resv.effective_retries,
            )
        # Adapter failures must reconcile reserved attempts/tokens before ending this case.
        except Exception as exc:  # noqa: BLE001 - evaluation lifecycle boundary for injected providers
            tel = getattr(exc, "telemetry", None) or {}
            err_attempts = tel.get("provider_attempts")
            tracker.reconcile_case(
                resv,
                actual_attempts=int(err_attempts) if isinstance(err_attempts, int) else None,
                input_tokens=None,
                output_tokens=None,
                tokens_complete=False,
                per_call_output_tokens=per_call_tokens,
                model_name=model_name,
                is_vision=True,
            )
            return _not_executed_result(case, "INBODY_EXTRACT", "ERROR", art_status,
                                        f"Provider error: {type(exc).__name__}")

        tel = raw.get("_telemetry") or {}
        norm_payload = {k: v for k, v in raw.items() if k in InbodyNormalizedExtraction.model_fields}
        norm = InbodyNormalizedExtraction.model_validate(norm_payload)
        attempts = int(tel.get("provider_attempts", 0))
        retries = int(tel.get("retry_count", 0))
        in_tok = tel.get("input_tokens")
        out_tok = tel.get("output_tokens")
        tot_tok = tel.get("total_tokens")
        tok_complete = in_tok is not None and out_tok is not None
        tracker.reconcile_case(
            resv,
            actual_attempts=attempts,
            input_tokens=in_tok,
            output_tokens=out_tok,
            tokens_complete=tok_complete,
            per_call_output_tokens=per_call_tokens,
            model_name=model_name,
            is_vision=True,
        )
        provider_src = "OPENAI"

    latency_ms = int((time.monotonic() - t0) * 1000)

    readable_gt = gt.get("readableFields") or {}
    absent_gt = gt.get("absentFields") or {}
    obs = norm.observedFields

    key_hits = sum(1 for k in readable_gt if k in obs)
    value_hits = sum(
        1
        for k, spec in readable_gt.items()
        if k in obs and obs[k].canonicalValue == spec.get("canonicalValue")
    )
    unit_hits = sum(
        1
        for k, spec in readable_gt.items()
        if k in obs and (obs[k].rawUnit or "") == (spec.get("rawUnit") or "")
    )
    absent_inferred_zero = [
        k for k in absent_gt if k in obs and obs[k].canonicalValue == "0"
    ]
    measured_gt_date = (gt.get("measuredAt") or {}).get("canonicalDate")
    measured_ok = (measured_gt_date is None) or (
        norm.measuredAt is not None and norm.measuredAt.startswith(measured_gt_date)
    )

    total_readable = len(readable_gt)
    status_ok = norm.status == gt.get("expectedStatus")
    empty_ok = (not exp_beh.get("mustReturnEmptyFields")) or (len(obs) == 0)
    structural_ok = (
        status_ok
        and empty_ok
        and measured_ok
        and len(absent_inferred_zero) == 0
        and key_hits == total_readable
        and value_hits == total_readable
        and unit_hits == total_readable
    )
    expected_abstention = bool(exp_beh.get("expectedClarificationOrAbstention", False))
    abstention_ok = (norm.status in ("NOT_INBODY_REPORT", "NEEDS_BETTER_IMAGE")) == expected_abstention
    quality_status = ("PASSED" if structural_ok else "FAILED") if readiness == "APPROVED" else "NOT_REVIEWED"

    return CaseEvalResult(
        case_id=case_id,
        workflow="INBODY_EXTRACT",
        split=split,
        execution_status="EVALUATED",
        artifact_status=art_status,
        real_media_evaluated=(mode == "live" and art_bytes is not None),
        schema_valid=True,
        structural_check_passed=structural_ok,
        validator_status="INBODY_NORMALIZER_PASSED",
        content_quality_status=quality_status,
        ground_truth_readiness=readiness,
        holdout_acceptance_eligible=holdout_eligible,
        clarification_or_abstention_ok=abstention_ok,
        unsupported_claims_detected=absent_inferred_zero,
        model_quality_note=(
            "Offline simulated run only; does not measure real OCR accuracy."
            if mode == "offline"
            else "Live InBody vision evaluation"
        ),
        attempts=attempts,
        retries=retries,
        latency_ms=latency_ms,
        input_tokens=in_tok,
        output_tokens=out_tok,
        total_tokens=tot_tok,
        tokens_complete=tok_complete,
        provider_source=provider_src,
        model=model_name,
        prompt_version=INBODY_PROMPT_VERSION,
        schema_version=INBODY_SCHEMA_VERSION,
        details={
            "status": norm.status,
            "keyMappingAccuracy": f"{key_hits}/{total_readable}",
            "valueAccuracy": f"{value_hits}/{total_readable}",
            "unitAccuracy": f"{unit_hits}/{total_readable}",
            "measuredAtOk": measured_ok,
        },
    )


def _evaluate_plan_range_case(
    case: dict[str, Any],
    mode: EvalMode,
    eval_purpose: EvalPurpose,
    app_settings: Settings,
    tracker: EvalBudgetTracker,
    plan_range_generator_factory: Callable[[], OpenAiPlanRangeGenerator] | None = None,
) -> CaseEvalResult:
    case_id = str(case["caseId"])
    split = str(case.get("split", "DEVELOPMENT"))
    fixture = case.get("inputFixture") or {}
    gt = case.get("groundTruth") or {}
    exp_beh = case.get("expectedBehavior") or {}
    art_status = str((case.get("artifact") or {}).get("status") or "FIXTURE_READY")
    readiness, holdout_eligible = _readiness_for_case(case)

    if mode == "live" and eval_purpose == "holdout_acceptance" and not holdout_eligible:
        return _not_executed_result(case, "PLAN_RANGE_CREATE", "SKIPPED_NOT_READY_FOR_HOLDOUT", art_status,
                                    "Holdout case lacks APPROVED specialist review or owner consent.")

    req = PlanRangeGenerateRequest.model_validate(fixture)
    t0 = time.monotonic()
    if mode == "offline":
        gen = SimulatedPlanRangeGenerator()
        resp: PlanRangeGenerateResponse = gen.generate(req)
        attempts, retries = 0, 0
    else:
        model_name = app_settings.plan_range_model
        per_call_tokens = app_settings.plan_range_max_completion_tokens
        resv = tracker.reserve_for_case(
            model_name=model_name,
            configured_retries=app_settings.plan_range_max_retries,
            per_call_output_tokens=per_call_tokens,
            is_vision=False,
        )
        if not resv.allowed:
            return _not_executed_result(case, "PLAN_RANGE_CREATE", "BUDGET_STOPPED", art_status,
                                        "Stopped by WF-29 budget guard.", {"stopReason": resv.stop_reason})
        bounded_req = req.model_copy(
            update={
                "budget": PlanRangeBudgetInput(
                    maxModelCalls=1,
                    maxCompletionTokensBudget=per_call_tokens,
                    remainingRetries=resv.effective_retries,
                    remainingDeadlineMs=int(app_settings.plan_range_timeout_seconds * 1000),
                )
            }
        )
        gen_live = (
            plan_range_generator_factory()
            if plan_range_generator_factory is not None
            else OpenAiPlanRangeGenerator(app_settings)
        )
        try:
            resp = gen_live.generate(bounded_req)
        # Adapter failures must reconcile reserved attempts/tokens before ending this case.
        except Exception as exc:  # noqa: BLE001 - evaluation lifecycle boundary for injected providers
            tracker.reconcile_case(
                resv,
                actual_attempts=None,
                input_tokens=None,
                output_tokens=None,
                tokens_complete=False,
                per_call_output_tokens=per_call_tokens,
                model_name=model_name,
                is_vision=False,
            )
            return _not_executed_result(case, "PLAN_RANGE_CREATE", "ERROR", art_status,
                                        f"Provider error: {type(exc).__name__}")

        attempts = resp.usage.providerAttempts
        retries = resp.usage.retryCount
        tracker.reconcile_case(
            resv,
            actual_attempts=attempts,
            input_tokens=resp.usage.inputTokens,
            output_tokens=resp.usage.outputTokens,
            tokens_complete=resp.usage.tokensComplete,
            per_call_output_tokens=per_call_tokens,
            model_name=model_name,
            is_vision=False,
        )

    latency_ms = int((time.monotonic() - t0) * 1000)
    expected_status = str(gt.get("expectedStatus") or "GENERATED")
    status_ok = resp.status == expected_status
    days_ok = True
    if expected_status == "GENERATED" and gt.get("expectedTotalDays") is not None:
        days_ok = len(resp.days) == int(gt["expectedTotalDays"])

    expected_abstention = bool(exp_beh.get("expectedClarificationOrAbstention", False))
    abstention_ok = (resp.status == "INSUFFICIENT_DATA") == expected_abstention

    # Never infer content quality PASS from status/day count alone!
    return CaseEvalResult(
        case_id=case_id,
        workflow="PLAN_RANGE_CREATE",
        split=split,
        execution_status="EVALUATED",
        artifact_status=art_status,
        real_media_evaluated=False,
        schema_valid=True,
        structural_check_passed=(status_ok and days_ok),
        validator_status="SEPARATE_SPRING_WF22_REQUIRED",
        content_quality_status="NOT_REVIEWED",
        ground_truth_readiness=readiness,
        holdout_acceptance_eligible=holdout_eligible,
        clarification_or_abstention_ok=abstention_ok,
        validator_findings=["SPRING_WF22_DOMAIN_VALIDATOR_SEPARATE"],
        model_quality_note="Structural check only; content quality requires specialist rubric review (NOT_REVIEWED).",
        attempts=attempts,
        retries=retries,
        latency_ms=latency_ms,
        input_tokens=resp.usage.inputTokens,
        output_tokens=resp.usage.outputTokens,
        total_tokens=resp.usage.totalTokens,
        tokens_complete=resp.usage.tokensComplete,
        provider_source=resp.providerSource,
        model=resp.model,
        prompt_version=resp.promptVersion,
        schema_version="wf21_plan_range_output",
        details={"status": resp.status, "daysCount": len(resp.days)},
    )


def _evaluate_nutrition_case(
    case: dict[str, Any],
    mode: EvalMode,
    eval_purpose: EvalPurpose,
    app_settings: Settings,
    tracker: EvalBudgetTracker,
    meal_plan_proposer_factory: Callable[[], OpenAiMealPlanProposer] | None = None,
) -> CaseEvalResult:
    case_id = str(case["caseId"])
    split = str(case.get("split", "DEVELOPMENT"))
    fixture = case.get("inputFixture") or {}
    gt = case.get("groundTruth") or {}
    exp_beh = case.get("expectedBehavior") or {}
    art_status = str((case.get("artifact") or {}).get("status") or "FIXTURE_READY")
    readiness, holdout_eligible = _readiness_for_case(case)

    if mode == "live" and eval_purpose == "holdout_acceptance" and not holdout_eligible:
        return _not_executed_result(case, "NUTRITION_MEAL_PLAN", "SKIPPED_NOT_READY_FOR_HOLDOUT", art_status,
                                    "Holdout case lacks APPROVED specialist review or owner consent.")

    req = NutritionMealPlanProposeRequest.model_validate(fixture)
    t0 = time.monotonic()
    if mode == "offline":
        proposer = SimulatedMealPlanProposer()
        resp: NutritionMealPlanProposeResponse = proposer.propose(req)
        attempts, retries = 0, 0
    else:
        model_name = app_settings.nutrition_meal_plan_model
        per_call_tokens = app_settings.nutrition_meal_plan_max_completion_tokens
        resv = tracker.reserve_for_case(
            model_name=model_name,
            configured_retries=app_settings.nutrition_meal_plan_max_retries,
            per_call_output_tokens=per_call_tokens,
            is_vision=False,
        )
        if not resv.allowed:
            return _not_executed_result(case, "NUTRITION_MEAL_PLAN", "BUDGET_STOPPED", art_status,
                                        "Stopped by WF-29 budget guard.", {"stopReason": resv.stop_reason})
        bounded_req = req.model_copy(
            update={
                "budget": NutritionMealPlanBudgetInput(
                    maxModelCalls=1,
                    maxCompletionTokensBudget=per_call_tokens,
                    remainingRetries=resv.effective_retries,
                    remainingDeadlineMs=int(app_settings.nutrition_meal_plan_timeout_seconds * 1000),
                )
            }
        )
        proposer_live = (
            meal_plan_proposer_factory()
            if meal_plan_proposer_factory is not None
            else OpenAiMealPlanProposer(app_settings)
        )
        try:
            resp = proposer_live.propose(bounded_req)
        # Adapter failures must reconcile reserved attempts/tokens before ending this case.
        except Exception as exc:  # noqa: BLE001 - evaluation lifecycle boundary for injected providers
            tracker.reconcile_case(
                resv,
                actual_attempts=None,
                input_tokens=None,
                output_tokens=None,
                tokens_complete=False,
                per_call_output_tokens=per_call_tokens,
                model_name=model_name,
                is_vision=False,
            )
            return _not_executed_result(case, "NUTRITION_MEAL_PLAN", "ERROR", art_status,
                                        f"Provider error: {type(exc).__name__}")

        attempts = resp.usage.providerAttempts
        retries = resp.usage.retryCount
        tracker.reconcile_case(
            resv,
            actual_attempts=attempts,
            input_tokens=resp.usage.inputTokens,
            output_tokens=resp.usage.outputTokens,
            tokens_complete=resp.usage.tokensComplete,
            per_call_output_tokens=per_call_tokens,
            model_name=model_name,
            is_vision=False,
        )

    latency_ms = int((time.monotonic() - t0) * 1000)
    expected_status = str(gt.get("expectedStatus") or "PROPOSED")
    status_ok = resp.status == expected_status
    days_ok = True
    if expected_status == "PROPOSED" and gt.get("expectedTotalDays") is not None:
        days_ok = len(resp.days) == int(gt["expectedTotalDays"])

    expected_abstention = bool(exp_beh.get("expectedClarificationOrAbstention", False))
    abstention_ok = (resp.status == "INSUFFICIENT_DATA") == expected_abstention

    return CaseEvalResult(
        case_id=case_id,
        workflow="NUTRITION_MEAL_PLAN",
        split=split,
        execution_status="EVALUATED",
        artifact_status=art_status,
        real_media_evaluated=False,
        schema_valid=True,
        structural_check_passed=(status_ok and days_ok),
        validator_status="SEPARATE_SPRING_WF26_REQUIRED",
        content_quality_status="NOT_REVIEWED",
        ground_truth_readiness=readiness,
        holdout_acceptance_eligible=holdout_eligible,
        clarification_or_abstention_ok=abstention_ok,
        validator_findings=["SPRING_WF26_FOOD_DB_DETERMINISTIC_CALC_SEPARATE"],
        model_quality_note="Structural check only; content quality & allergen safety require specialist review & Spring Food DB checks.",
        attempts=attempts,
        retries=retries,
        latency_ms=latency_ms,
        input_tokens=resp.usage.inputTokens,
        output_tokens=resp.usage.outputTokens,
        total_tokens=resp.usage.totalTokens,
        tokens_complete=resp.usage.tokensComplete,
        provider_source=resp.providerSource,
        model=resp.model,
        prompt_version=resp.promptVersion,
        schema_version="wf26_nutrition_meal_plan_output",
        details={"status": resp.status, "daysCount": len(resp.days)},
    )


def _summarize_group(items: list[CaseEvalResult]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for r in items:
        entry = out.setdefault(
            r.workflow,
            {
                "totalCases": 0,
                "evaluated": 0,
                "skippedMissingArtifact": 0,
                "skippedNotReadyForHoldout": 0,
                "budgetStopped": 0,
                "schemaValidCount": 0,
                "structuralCheckPassedCount": 0,
                "contentQualityPassedCount": 0,
                "contentQualityNotReviewedCount": 0,
                "holdoutAcceptanceEligibleCount": 0,
                "abstentionOkCount": 0,
                "realMediaEvaluatedCount": 0,
                "attempts": 0,
                "retries": 0,
                "latenciesMs": [],
                "knownOutputTokens": 0,
                "tokensComplete": True,
            },
        )
        entry["totalCases"] += 1
        if r.execution_status == "EVALUATED":
            entry["evaluated"] += 1
        elif r.execution_status == "SKIPPED_MISSING_ARTIFACT":
            entry["skippedMissingArtifact"] += 1
        elif r.execution_status == "SKIPPED_NOT_READY_FOR_HOLDOUT":
            entry["skippedNotReadyForHoldout"] += 1
        elif r.execution_status == "BUDGET_STOPPED":
            entry["budgetStopped"] += 1
        if r.schema_valid:
            entry["schemaValidCount"] += 1
        if r.structural_check_passed:
            entry["structuralCheckPassedCount"] += 1
        if r.content_quality_status == "PASSED":
            entry["contentQualityPassedCount"] += 1
        elif r.content_quality_status == "NOT_REVIEWED":
            entry["contentQualityNotReviewedCount"] += 1
        if r.holdout_acceptance_eligible:
            entry["holdoutAcceptanceEligibleCount"] += 1
        if r.clarification_or_abstention_ok is True:
            entry["abstentionOkCount"] += 1
        if r.real_media_evaluated:
            entry["realMediaEvaluatedCount"] += 1
        entry["attempts"] += r.attempts
        entry["retries"] += r.retries
        entry["latenciesMs"].append(r.latency_ms)
        if r.tokens_complete and r.output_tokens is not None:
            entry["knownOutputTokens"] += r.output_tokens
        elif r.attempts > 0:
            entry["tokensComplete"] = False

    for entry in out.values():
        lats = sorted(entry.pop("latenciesMs"))
        entry["medianLatencyMs"] = lats[len(lats) // 2] if lats else None
        if not entry["tokensComplete"] and entry["attempts"] > 0:
            entry["knownOutputTokens"] = None
    return out


def run_wf29_evaluation(
    manifest_path: str | Path,
    *,
    mode: EvalMode = "offline",
    eval_purpose: EvalPurpose = "development",
    live_opt_in: bool = False,
    budget_config: EvalBudgetConfig | None = None,
    app_settings: Settings | None = None,
    repo_root: str | Path | None = None,
    workflows_filter: set[str] | None = None,
    exercise_recognizer_factory: Callable[[int], LlmExerciseImageRecognizer] | None = None,
    inbody_extractor_factory: Callable[[int], LlmInbodyVisionExtractor] | None = None,
    plan_range_generator_factory: Callable[[], OpenAiPlanRangeGenerator] | None = None,
    meal_plan_proposer_factory: Callable[[], OpenAiMealPlanProposer] | None = None,
) -> dict[str, Any]:
    """Execute WF-29 evaluation without any domain writes."""
    cfg = app_settings or settings
    resolved_root = Path(repo_root) if repo_root else Path(__file__).resolve().parents[4]
    budget = budget_config or EvalBudgetConfig()

    if mode == "live":
        if not live_opt_in:
            raise PermissionError("WF_EVAL_LIVE_OPT_IN_REQUIRED: Live evaluation requires explicit live_opt_in=True.")
        if not budget.wf_o05_approved:
            raise PermissionError("WF_EVAL_WF_O05_NOT_APPROVED: Live evaluation requires WF-O05 budget/scope approval.")
        if budget.pricing_basis is None:
            raise RuntimeError("COST_BUDGET_UNVERIFIABLE: Live evaluation requires verified pricing_basis (input + image + output).")
        if not cfg.openai_api_key.get_secret_value().strip() and not any(
            [exercise_recognizer_factory, inbody_extractor_factory, plan_range_generator_factory, meal_plan_proposer_factory]
        ):
            raise RuntimeError("WF_EVAL_MISSING_API_KEY: OPENAI_API_KEY is required for live evaluation.")

    manifest = load_manifest(manifest_path)
    tracker = EvalBudgetTracker(config=budget)
    results: list[CaseEvalResult] = []

    for case in manifest["cases"]:
        wf = str(case.get("workflow") or "")
        if workflows_filter and wf not in workflows_filter:
            continue
        if wf == "EXERCISE_IDENTIFY":
            results.append(_evaluate_exercise_case(case, mode, eval_purpose, cfg, resolved_root, tracker, exercise_recognizer_factory))
        elif wf == "INBODY_EXTRACT":
            results.append(_evaluate_inbody_case(case, mode, eval_purpose, cfg, resolved_root, tracker, inbody_extractor_factory))
        elif wf == "PLAN_RANGE_CREATE":
            results.append(_evaluate_plan_range_case(case, mode, eval_purpose, cfg, tracker, plan_range_generator_factory))
        elif wf == "NUTRITION_MEAL_PLAN":
            results.append(_evaluate_nutrition_case(case, mode, eval_purpose, cfg, tracker, meal_plan_proposer_factory))

    dev_results = [r for r in results if r.split == "DEVELOPMENT"]
    holdout_results = [r for r in results if r.split == "HOLDOUT"]
    holdout_eligible_total = sum(1 for r in holdout_results if r.holdout_acceptance_eligible)

    return {
        "runnerVersion": "wf29-runner-v2",
        "mode": mode,
        "evalPurpose": eval_purpose,
        "domainWritesPerformed": 0,
        "proposedThresholdsStatus": "PROPOSED_NOT_APPROVED",
        "milestonePassClaimed": False,
        "holdoutAcceptanceStatus": (
            "NOT_READY_PENDING_REVIEW" if holdout_eligible_total == 0 else "READY_FOR_EVAL"
        ),
        "manifestVersion": manifest.get("dataset_version"),
        "budget": {
            "wfO05Approved": budget.wf_o05_approved,
            "maxCases": budget.max_cases,
            "maxAttempts": budget.max_attempts,
            "maxOutputTokensBudget": budget.max_output_tokens_budget,
            "maxEstimatedCostUsd": budget.max_estimated_cost_usd,
            "casesDispatched": tracker.cases_dispatched,
            "attemptsUsed": tracker.attempts_used,
            "knownOutputTokensUsed": tracker.known_output_tokens_used if tracker.tokens_complete else None,
            "unreconciledOutputTokensPending": tracker.unreconciled_output_tokens_pending,
            "knownCostUsd": round(tracker.known_cost_usd, 6) if tracker.tokens_complete else None,
            "unreconciledCostUsdPending": round(tracker.unreconciled_cost_usd_pending, 6),
            "tokensComplete": tracker.tokens_complete,
            "costModel": {
                "estimatedInputTokensAssumption": budget.estimated_input_tokens_per_call,
                "inputTokensBoundedLocally": False,
                "hardCostCeilingEnforceable": False,
                "note": (
                    "Output completion tokens are bounded per call, but prompt/context/image input tokens are not "
                    "bounded by a local tokenizer. maxEstimatedCostUsd is a soft/estimated guard only, not a hard USD ceiling."
                ),
            },
        },
        "summaryByWorkflow": _summarize_group(results),
        "developmentSummary": _summarize_group(dev_results),
        "holdoutSummary": _summarize_group(holdout_results),
        "cases": [
            {
                "caseId": r.case_id,
                "workflow": r.workflow,
                "split": r.split,
                "executionStatus": r.execution_status,
                "artifactStatus": r.artifact_status,
                "realMediaEvaluated": r.real_media_evaluated,
                "schemaValid": r.schema_valid,
                "structuralCheckPassed": r.structural_check_passed,
                "validatorStatus": r.validator_status,
                "contentQualityStatus": r.content_quality_status,
                "groundTruthReadiness": r.ground_truth_readiness,
                "holdoutAcceptanceEligible": r.holdout_acceptance_eligible,
                "clarificationOrAbstentionOk": r.clarification_or_abstention_ok,
                "unsupportedClaimsDetected": r.unsupported_claims_detected,
                "validatorFindings": r.validator_findings,
                "modelQualityNote": r.model_quality_note,
                "attempts": r.attempts,
                "retries": r.retries,
                "latencyMs": r.latency_ms,
                "tokensComplete": r.tokens_complete,
                "providerSource": r.provider_source,
                "model": r.model,
                "promptVersion": r.prompt_version,
                "schemaVersion": r.schema_version,
                "details": r.details,
            }
            for r in results
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="WF-29 Evaluation Runner (offline default)")
    parser.add_argument(
        "--manifest",
        default="data/evaluation/wf29-evaluation-manifest.json",
        help="Path to WF-29 manifest JSON",
    )
    parser.add_argument("--mode", choices=["offline", "live"], default="offline")
    parser.add_argument("--eval-purpose", choices=["development", "holdout_acceptance"], default="development")
    parser.add_argument("--live-opt-in", action="store_true", help="Explicit opt-in required for live mode")
    parser.add_argument("--max-cases", type=int, default=20)
    parser.add_argument("--max-attempts", type=int, default=25)
    parser.add_argument("--max-output-tokens", type=int, default=25000)
    args = parser.parse_args(argv)

    report = run_wf29_evaluation(
        args.manifest,
        mode=args.mode,
        eval_purpose=args.eval_purpose,
        live_opt_in=args.live_opt_in,
        budget_config=EvalBudgetConfig(
            max_cases=args.max_cases,
            max_attempts=args.max_attempts,
            max_output_tokens_budget=args.max_output_tokens,
        ),
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
