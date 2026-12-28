from __future__ import annotations

import asyncio
import inspect
import json
import logging
import re
import time
from collections.abc import Callable
from typing import Any

import httpx

from app.agent.model_adapter import AgentModelAdapter, SimulatedAgentModelAdapter
from app.agent.population_policy import supported
from app.agent.prompts import AGENT_PROMPT_VERSION
from app.agent.read_plan import document_code, evidence_excerpt, topic_supported
from app.agent.schemas import (
    AgentStepTrace,
    AgentTurnRequest,
    AgentTurnResponse,
    AgentUsageMetrics,
    ExerciseRecognitionOutput,
    ProposedActionDraft,
    ToolObservation,
    format_chunk_citation_key,
)
from app.agent.tools import ToolGateway
from app.schemas.f01_schemas import CitationDto, LocatorDto

logger = logging.getLogger(__name__)


class BoundedAgentRunner:
    """Executes a bounded, cancellable, non-authoritative agent loop."""

    MAX_GROUNDING_REPAIRS = 1
    _ACUTE_MEDICAL_RED_FLAG_PATTERN = re.compile(
        r"(?:đau\s*ngực|tức\s*ngực|khó\s*thở|thở\s*dốc|chóng\s*mặt|choáng|ngất"
        r"|bệnh\s*tim|tim\s*mạch|nhồi\s*máu|rối\s*loạn\s*nhịp|chấn\s*thương\s*cấp"
        r"|chest\s*pain|chest\s*tightness|shortness\s*of\s*breath|dyspnea|dizzy|dizziness"
        r"|fainting|syncope|heart\s*disease|cardiac|arrhythmia|acute\s*injury)",
        re.IGNORECASE,
    )

    def __init__(
        self,
        model_adapter: AgentModelAdapter | None = None,
        tool_gateway: ToolGateway | None = None,
    ):
        self.model_adapter = model_adapter or SimulatedAgentModelAdapter()
        self.tool_gateway = tool_gateway or ToolGateway()

    async def run(
        self,
        request: AgentTurnRequest,
        is_cancelled: Callable[[], bool] | None = None,
    ) -> AgentTurnResponse:
        steps: list[AgentStepTrace] = []
        usage_acc: dict[str, Any] = {
            "started_at": time.monotonic(),
            "model_calls": 0,
            "vision_calls": 0,
            "tool_calls": 0,
            "cache_hits": 0,
            "provider_attempts": 0,
            "vision_attempts": 0,
            "retry_count": 0,
            "input_tokens": None,
            "output_tokens": None,
            "total_tokens": None,
            "tokens_complete": True,
            "saw_provider_call": False,
        }
        effective_deadline_s = (
            min(request.deadlineSeconds, request.remainingDeadlineMs / 1000.0)
            if request.remainingDeadlineMs is not None
            else request.deadlineSeconds
        )
        if effective_deadline_s <= 0:
            return self._timeout_response(request, steps, usage_acc)
        if request.remainingModelCalls is not None and request.remainingModelCalls <= 0:
            return self._budget_exhausted_response(request, steps, "MODEL_BUDGET_EXCEEDED", usage_acc)
        try:
            async with asyncio.timeout(effective_deadline_s):
                return await self._run(request, is_cancelled, steps, usage_acc, effective_deadline_s)
        except TimeoutError:
            return self._timeout_response(request, steps, usage_acc)
        except asyncio.CancelledError:
            return AgentTurnResponse(
                runId=request.binding.runId,
                correlationId=request.binding.correlationId,
                runStatus="CANCELLED",
                resultType="BLOCKED",
                reasonCode="CANCELLED",
                stopReason="CANCELLED",
                promptVersion=AGENT_PROMPT_VERSION,
                model=self.model_adapter.model_name,
                provider=self.model_adapter.provider_name,
                steps=steps,
                usage=self._build_usage_metrics(usage_acc),
            )
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError, IndexError, TypeError) as exc:
            status_detail = (
                f" HTTP {exc.response.status_code}"
                if isinstance(exc, httpx.HTTPStatusError)
                else ""
            )
            logger.warning(
                "Agent turn failed with %s%s (run_id=%s, correlation_id=%s)",
                type(exc).__name__,
                status_detail,
                request.binding.runId,
                request.binding.correlationId,
            )
            return self._timeout_response(request, steps, usage_acc).model_copy(update={
                "reasonCode": "PROVIDER_ERROR", "stopReason": "PROVIDER_ERROR",
            })

    @staticmethod
    def _accumulate_tokens(
        usage_acc: dict[str, Any],
        *,
        is_provider_call: bool,
        in_tok: int | None,
        out_tok: int | None,
        tot_tok: int | None,
    ) -> None:
        if not is_provider_call:
            return
        usage_acc["saw_provider_call"] = True
        if in_tok is None or out_tok is None or tot_tok is None:
            usage_acc["tokens_complete"] = False
            usage_acc["input_tokens"] = None
            usage_acc["output_tokens"] = None
            usage_acc["total_tokens"] = None
            return
        if not usage_acc["tokens_complete"]:
            return
        usage_acc["input_tokens"] = (usage_acc["input_tokens"] or 0) + in_tok
        usage_acc["output_tokens"] = (usage_acc["output_tokens"] or 0) + out_tok
        usage_acc["total_tokens"] = (usage_acc["total_tokens"] or 0) + tot_tok

    @staticmethod
    def _accumulate_decision_usage(
        usage_acc: dict[str, Any],
        decision: Any,
        *,
        counted_via_sink: bool,
    ) -> None:
        is_provider = bool(getattr(decision, "is_provider_call", False))
        attempts = int(getattr(decision, "attempts", 0) or 0)
        if not counted_via_sink and (is_provider or attempts > 0):
            eff_attempts = max(1, attempts)
            usage_acc["model_calls"] += 1
            usage_acc["provider_attempts"] += eff_attempts
            if eff_attempts > 1:
                usage_acc["retry_count"] += eff_attempts - 1
            is_provider = True
        BoundedAgentRunner._accumulate_tokens(
            usage_acc,
            is_provider_call=is_provider,
            in_tok=getattr(decision, "input_tokens", None),
            out_tok=getattr(decision, "output_tokens", None),
            tot_tok=getattr(decision, "total_tokens", None),
        )

    @staticmethod
    def _build_usage_metrics(usage_acc: dict[str, Any]) -> AgentUsageMetrics:
        latency_ms = max(0, int((time.monotonic() - usage_acc["started_at"]) * 1000))
        complete = bool(usage_acc["saw_provider_call"] and usage_acc["tokens_complete"])
        return AgentUsageMetrics(
            modelCalls=usage_acc["model_calls"],
            visionCalls=usage_acc["vision_calls"],
            toolCalls=usage_acc["tool_calls"],
            cacheHits=usage_acc["cache_hits"],
            providerAttempts=usage_acc["provider_attempts"],
            visionAttempts=usage_acc["vision_attempts"],
            retryCount=usage_acc["retry_count"],
            inputTokens=usage_acc["input_tokens"] if complete else None,
            outputTokens=usage_acc["output_tokens"] if complete else None,
            totalTokens=usage_acc["total_tokens"] if complete else None,
            tokensComplete=complete,
            latencyMs=latency_ms,
            estimatedCostUsd=None,
        )

    async def _run(
        self,
        request: AgentTurnRequest,
        is_cancelled: Callable[[], bool] | None,
        steps: list[AgentStepTrace],
        usage_acc: dict[str, Any],
        effective_deadline_s: float,
    ) -> AgentTurnResponse:
        start = usage_acc["started_at"]
        observations: list[ToolObservation] = []
        seen_calls: set[str] = set()
        tool_calls_used = 0
        search_calls_used = 0
        repairs_used = 0
        proposal_draft: ProposedActionDraft | None = None
        chunk_index: dict[str, dict] = {}

        for turn in range(1, request.maxModelTurns + 1):
            if is_cancelled and is_cancelled():
                return AgentTurnResponse(
                    runId=request.binding.runId,
                    correlationId=request.binding.correlationId,
                    runStatus="CANCELLED",
                    resultType="BLOCKED",
                    reasonCode="CANCELLED",
                    stopReason="CANCELLED",
                    promptVersion=AGENT_PROMPT_VERSION,
                    model=self.model_adapter.model_name,
                    provider=self.model_adapter.provider_name,
                    steps=steps,
                    usage=self._build_usage_metrics(usage_acc),
                )

            if request.remainingModelCalls is not None and usage_acc["model_calls"] >= request.remainingModelCalls:
                return self._budget_exhausted_response(request, steps, "MODEL_BUDGET_EXCEEDED", usage_acc)

            rem_s = effective_deadline_s - (time.monotonic() - start)
            if rem_s <= 0:
                return self._timeout_response(request, steps, usage_acc)

            t0 = time.monotonic()
            decide_kwargs: dict[str, Any] = {"remaining_seconds": rem_s}
            counted_via_sink = False
            try:
                sig = inspect.signature(self.model_adapter.decide_next)
                if "remaining_retries" in sig.parameters and request.remainingRetries is not None:
                    decide_kwargs["remaining_retries"] = max(0, request.remainingRetries - usage_acc["retry_count"])
                if "usage_sink" in sig.parameters:
                    decide_kwargs["usage_sink"] = usage_acc
                    counted_via_sink = True
            except (TypeError, ValueError):
                pass
            decision = await self.model_adapter.decide_next(
                request, observations, turn, **decide_kwargs,
            )
            decision_ms = int((time.monotonic() - t0) * 1000)
            self._accumulate_decision_usage(usage_acc, decision, counted_via_sink=counted_via_sink)

            if decision.kind == "CLARIFY":
                steps.append(
                    AgentStepTrace(
                        step=len(steps) + 1,
                        action="CLARIFICATION",
                        status="OK",
                        durationMs=decision_ms,
                    )
                )
                return AgentTurnResponse(
                    runId=request.binding.runId,
                    correlationId=request.binding.correlationId,
                    runStatus="SUCCEEDED",
                    resultType="CLARIFICATION_REQUIRED",
                    reasonCode="CLARIFICATION_REQUIRED",
                    clarificationQuestion=decision.clarification_question,
                    recognition=self._extract_recognition_output(observations, request.binding.attachedMediaId),
                    stopReason="CLARIFICATION_REQUIRED",
                    promptVersion=AGENT_PROMPT_VERSION,
                    model=self.model_adapter.model_name,
                    provider=self.model_adapter.provider_name,
                    steps=steps,
                    usage=self._build_usage_metrics(usage_acc),
                )

            if decision.kind == "FINAL":
                steps.append(
                    AgentStepTrace(
                        step=len(steps) + 1,
                        action="FINAL_ANSWER",
                        status=decision.result_type,
                        durationMs=decision_ms,
                    )
                )
                citations = self._build_verified_citations(decision.cited_chunk_keys, chunk_index, decision.answer or "")
                required_code = document_code(request.message)
                if required_code and re.search(r"chỉ (?:dựa|dùng|theo|sử dụng)", request.message, re.IGNORECASE):
                    citations = [c for c in citations if c.documentId.upper() == required_code]
                if len(citations) != len(set(decision.cited_chunk_keys)):
                    return self._timeout_response(request, steps, usage_acc).model_copy(update={
                        "runStatus": "REJECTED_BY_VALIDATOR", "resultType": "BLOCKED",
                        "reasonCode": "UNVERIFIED_CITATION", "stopReason": "UNVERIFIED_CITATION",
                    })
                if (decision.result_type == "INFORMATION" and citations and
                        (not supported(request.message, citations, decision.answer or "") or
                         not all(topic_supported(request.message, c.quoteOrExcerpt or "") for c in citations))):
                    return self._timeout_response(request, steps, usage_acc).model_copy(update={
                        "runStatus": "SUCCEEDED", "resultType": "INSUFFICIENT_DATA",
                        "reasonCode": "NO_RELEVANT_EVIDENCE", "stopReason": "FINAL_ANSWER",
                        "answer": "Mình chưa tìm thấy đoạn tài liệu phù hợp để xác minh câu trả lời này.",
                        "citations": [], "limitations": [], "missingData": ["Thiếu nguồn đúng chủ đề."],
                    })
                if proposal_draft is not None:
                    result_type = "PROPOSAL_DRAFT"
                else:
                    result_type = decision.result_type

                if result_type in ("BLOCKED", "INSUFFICIENT_DATA") and decision.cited_chunk_keys:
                    return self._timeout_response(request, steps, usage_acc).model_copy(update={
                        "runStatus": "REJECTED_BY_VALIDATOR", "resultType": "BLOCKED",
                        "reasonCode": "UNVERIFIED_CITATION", "stopReason": "UNVERIFIED_CITATION",
                    })

                if result_type == "INFORMATION":
                    rejection_reason = self._validate_information_grounding(
                        decision, observations, chunk_index, citations, request_message=request.message,
                    )
                    if rejection_reason is not None:
                        if (
                            rejection_reason == "UNGROUNDED_QUANTITATIVE_CLAIM"
                            and repairs_used < self.MAX_GROUNDING_REPAIRS
                            and turn < request.maxModelTurns
                            and (time.monotonic() - start) < request.deadlineSeconds
                        ):
                            repairs_used += 1
                            ok_domain_obs = [
                                o for o in observations
                                if o.toolName in {"get_current_plan", "get_progress_summary", "get_availability"}
                                and o.status == "OK"
                            ]
                            violating_claims = self._extract_ungrounded_quant_claims(
                                decision.answer or "", decision.cited_chunk_keys, chunk_index, ok_domain_obs,
                            )
                            steps.append(
                                AgentStepTrace(
                                    step=len(steps) + 1,
                                    action="STOPPED",
                                    toolName="grounding_validator",
                                    status="UNGROUNDED_QUANTITATIVE_CLAIM_RETRY",
                                )
                            )
                            observations.append(
                                ToolObservation(
                                    toolName="grounding_validator",
                                    status="ERROR",
                                    summary=(
                                        "Validation rejected previous final answer (UNGROUNDED_QUANTITATIVE_CLAIM): "
                                        "output contained quantitative dosing/nutrition/load values not grounded in cited chunks or OK domain data."
                                    ),
                                    data={
                                        "rejectedReasonCode": "UNGROUNDED_QUANTITATIVE_CLAIM",
                                        "ungroundedClaims": violating_claims[:8],
                                        "availableCitationKeys": list(chunk_index.keys())[:20],
                                        "repairAttempt": repairs_used,
                                        "maxRepairAttempts": self.MAX_GROUNDING_REPAIRS,
                                        "instruction": (
                                            "Regenerate the full response strictly from existing observations and allowed citationKeys only. "
                                            "If evidence only covers part of the question, answer only the supported part with exact citationKeys and state what is missing in answer/missingData/limitations without adding any numbers or 'common recommendations' from memory. "
                                            "If no core part is supported, return INSUFFICIENT_DATA with citedChunkKeys=[]."
                                        ),
                                    },
                                )
                            )
                            continue
                        extra_updates: dict[str, Any] = {
                            "runStatus": "REJECTED_BY_VALIDATOR",
                            "resultType": "BLOCKED",
                            "reasonCode": rejection_reason,
                            "stopReason": rejection_reason,
                        }
                        if rejection_reason == "UNGROUNDED_QUANTITATIVE_CLAIM":
                            extra_updates["missingData"] = [
                                "Không đủ căn cứ xác minh các thông số định lượng trong câu trả lời từ tài liệu đã truy hồi."
                            ]
                            extra_updates["limitations"] = [
                                "Hệ thống từ chối hiển thị nội dung chưa được xác minh đầy đủ từ nguồn hiện có; không tự lược bỏ câu sai để phát hành phần còn lại."
                            ]
                        return self._timeout_response(request, steps, usage_acc).model_copy(update=extra_updates)

                final_answer = (decision.answer or "").strip() if result_type == "BLOCKED" else decision.answer
                if (result_type == "INSUFFICIENT_DATA" and decision.reason_code == "NO_RELEVANT_EVIDENCE"
                        and not any(o.toolName == "search_knowledge" for o in observations)):
                    final_answer = "Mình chưa tra cứu được nguồn để xác nhận thông tin này."
                final_limitations = list(decision.limitations)
                if result_type == "BLOCKED" and not final_answer:
                    final_answer, final_limitations = self._resolve_blocked_fallback(
                        request.message, final_limitations,
                    )
                    steps.append(
                        AgentStepTrace(
                            step=len(steps) + 1,
                            action="STOPPED",
                            status="EMPTY_BLOCKED_FALLBACK_APPLIED",
                        )
                    )

                op_image_reason = _operational_image_failure_reason(observations)
                if result_type == "BLOCKED":
                    run_status = "REJECTED_BY_VALIDATOR"
                    final_reason_code = decision.reason_code
                    stop_reason = "FINAL_ANSWER"
                elif result_type == "INSUFFICIENT_DATA" and op_image_reason is not None:
                    run_status = "FAILED"
                    final_reason_code = op_image_reason
                    stop_reason = op_image_reason
                else:
                    run_status = "SUCCEEDED"
                    final_reason_code = decision.reason_code
                    stop_reason = "FINAL_ANSWER"

                return AgentTurnResponse(
                    runId=request.binding.runId,
                    correlationId=request.binding.correlationId,
                    runStatus=run_status,
                    resultType=result_type,
                    reasonCode=final_reason_code,
                    answerBasis=decision.answer_basis if result_type == "INFORMATION" else "NONE",
                    answer=final_answer,
                    citations=citations,
                    evidenceChunkIds=list(dict.fromkeys(c["chunkId"] for c in chunk_index.values())),
                    limitations=final_limitations,
                    missingData=decision.missing_data,
                    proposalDraft=proposal_draft,
                    recognition=self._extract_recognition_output(observations, request.binding.attachedMediaId),
                    stopReason=stop_reason,
                    promptVersion=AGENT_PROMPT_VERSION,
                    model=self.model_adapter.model_name,
                    provider=self.model_adapter.provider_name,
                    steps=steps,
                    usage=self._build_usage_metrics(usage_acc),
                )

            # TOOL_CALL handling
            tc = decision.tool_call
            if tc is None:
                break

            steps.append(
                AgentStepTrace(
                    step=len(steps) + 1,
                    action="MODEL_DECISION",
                    toolName=tc.toolName,
                    status="REQUESTED",
                    durationMs=decision_ms,
                )
            )

            if tool_calls_used >= request.maxToolCalls:
                steps.append(
                    AgentStepTrace(
                        step=len(steps) + 1,
                        action="STOPPED",
                        toolName=tc.toolName,
                        status="TOOL_BUDGET_EXCEEDED",
                    )
                )
                return self._budget_exhausted_response(request, steps, "TOOL_BUDGET_EXCEEDED", usage_acc)

            if tc.toolName == "search_knowledge" and search_calls_used >= request.maxSearchCalls:
                obs = ToolObservation(
                    toolName=tc.toolName,
                    status="DENIED",
                    summary="Search budget exceeded for this turn.",
                )
                observations.append(obs)
                steps.append(
                    AgentStepTrace(
                        step=len(steps) + 1,
                        action="TOOL_CALL",
                        toolName=tc.toolName,
                        status="SEARCH_BUDGET_EXCEEDED",
                    )
                )
                continue

            call_key = self.tool_gateway.canonical_call_key(tc.toolName, tc.arguments)
            if call_key in seen_calls:
                obs = ToolObservation(
                    toolName=tc.toolName,
                    status="REJECTED_REPEAT",
                    summary="Repeated identical tool call rejected; use existing observations or conclude.",
                )
                observations.append(obs)
                steps.append(
                    AgentStepTrace(
                        step=len(steps) + 1,
                        action="TOOL_CALL",
                        toolName=tc.toolName,
                        status="REJECTED_REPEAT",
                    )
                )
                continue

            seen_calls.add(call_key)
            tool_calls_used += 1
            usage_acc["tool_calls"] += 1
            if tc.toolName == "search_knowledge":
                search_calls_used += 1

            t_tool = time.monotonic()
            if (
                tc.toolName == "recognize_exercise_image"
                and request.remainingVisionCalls is not None
                and usage_acc["vision_calls"] >= request.remainingVisionCalls
            ):
                obs = ToolObservation(
                    toolName=tc.toolName,
                    status="DENIED",
                    summary="Vision call budget exhausted for this turn.",
                )
                maybe_draft = None
            else:
                exec_kwargs: dict[str, Any] = {}
                if tc.toolName == "recognize_exercise_image":
                    try:
                        if "vision_budget" in inspect.signature(self.tool_gateway.execute).parameters:
                            exec_kwargs["vision_budget"] = {
                                "remaining_seconds": max(0.0, effective_deadline_s - (time.monotonic() - start)),
                                "remaining_retries": (
                                    max(0, request.remainingRetries - usage_acc["retry_count"])
                                    if request.remainingRetries is not None
                                    else None
                                ),
                                "max_completion_tokens": request.maxCompletionTokensBudget,
                            }
                    except (TypeError, ValueError):
                        pass
                obs, _, maybe_draft = await self.tool_gateway.execute(
                    tc.toolName, tc.arguments, request.binding, **exec_kwargs,
                )
                if tc.toolName == "recognize_exercise_image" and isinstance(obs.data, dict):
                    tel = obs.data.pop("_telemetry", None)
                    if isinstance(tel, dict) and int(tel.get("provider_attempts", 0) or 0) > 0:
                        v_calls = int(tel.get("vision_calls", 0) or 0)
                        v_attempts = int(tel.get("vision_attempts", 0) or 0)
                        v_retries = int(tel.get("retry_count", 0) or 0)
                        usage_acc["vision_calls"] += v_calls
                        usage_acc["model_calls"] += int(tel.get("model_calls", v_calls) or 0)
                        usage_acc["vision_attempts"] += v_attempts
                        usage_acc["provider_attempts"] += int(tel.get("provider_attempts", v_attempts) or 0)
                        usage_acc["retry_count"] += v_retries
                        self._accumulate_tokens(
                            usage_acc,
                            is_provider_call=True,
                            in_tok=tel.get("input_tokens"),
                            out_tok=tel.get("output_tokens"),
                            tot_tok=tel.get("total_tokens"),
                        )
            tool_ms = int((time.monotonic() - t_tool) * 1000)
            observations.append(obs)
            if maybe_draft is not None:
                proposal_draft = maybe_draft

            if tc.toolName == "search_knowledge" and obs.status == "OK":
                for c in obs.data.get("chunks", []):
                    key = format_chunk_citation_key(c["documentCode"], c["version"], int(c["sectionIndex"]))
                    chunk_index[key] = c

            steps.append(
                AgentStepTrace(
                    step=len(steps) + 1,
                    action="TOOL_CALL",
                    toolName=tc.toolName,
                    status=obs.status,
                    durationMs=tool_ms,
                    sourceRefs=obs.sourceRefs,
                )
            )

        return self._budget_exhausted_response(request, steps, "MAX_MODEL_TURNS_EXCEEDED", usage_acc)

    @staticmethod
    def _extract_recognition_output(
        observations: list[ToolObservation],
        attached_media_id: Any,
    ) -> ExerciseRecognitionOutput | None:
        for obs in reversed(observations):
            if obs.toolName != "recognize_exercise_image" or obs.status != "OK":
                continue
            data = obs.data if isinstance(obs.data, dict) else {}
            decision = data.get("decision")
            if decision not in ("SUPPORTED", "ASK", "OUT_OF_SCOPE"):
                continue
            observed = str(data.get("observedExercise") or data.get("predictedLabel") or "").strip()
            if not observed:
                continue
            raw_media_id = data.get("mediaId") or (str(attached_media_id) if attached_media_id is not None else None)
            if not raw_media_id:
                continue
            provider_val = str(data.get("provider") or "openai_vision").strip()
            result_source = data.get("resultSource")
            if result_source not in ("PROVIDER", "SIMULATED"):
                result_source = "SIMULATED" if provider_val.lower() == "simulated" else "PROVIDER"
            try:
                return ExerciseRecognitionOutput(
                    mediaId=raw_media_id,
                    decision=decision,
                    predictedLabel=data.get("predictedLabel") if decision == "SUPPORTED" else None,
                    observedExercise=observed,
                    reasoningBrief=str(data.get("reasoningBrief") or ""),
                    askReason=data.get("askReason"),
                    outOfScopeDetail=data.get("outOfScopeDetail"),
                    provider=provider_val,
                    model=str(data.get("model") or ""),
                    promptVersion=str(data.get("promptVersion") or data.get("taxonomyVersion") or ""),
                    schemaVersion=str(data.get("schemaVersion") or "exercise_image_vision_classification_v2"),
                    imageSha256=str(data.get("imageSha256") or ""),
                    resultSource=result_source,
                    limitations=[str(x) for x in (data.get("limitations") or [])],
                )
            except (TypeError, ValueError):
                return None
        return None

    @staticmethod
    def _validate_information_grounding(
        decision: Any,
        observations: list[ToolObservation],
        chunk_index: dict[str, dict],
        citations: list[CitationDto],
        request_message: str = "",
    ) -> str | None:
        domain_tools = {"get_current_plan", "get_progress_summary", "get_availability"}
        domain_obs = [o for o in observations if o.toolName in domain_tools]
        image_ok = [o for o in observations if o.toolName == "recognize_exercise_image" and o.status == "OK"]
        denied_obs = [o for o in observations if o.status == "DENIED"]
        ok_domain = [o for o in domain_obs if o.status == "OK"]
        not_found_domain = [o for o in domain_obs if o.status == "NOT_FOUND"]
        search_ok = [o for o in observations if o.toolName == "search_knowledge" and o.status == "OK"]
        answer_basis = getattr(decision, "answer_basis", "NONE")

        if denied_obs:
            return "TOOL_ACCESS_DENIED"

        if answer_basis not in {
            "KNOWLEDGE_CITATIONS",
            "DOMAIN_DATA_OBSERVED",
            "EXERCISE_IMAGE_OBSERVED",
            "DATA_UNAVAILABLE_NOTICE",
        }:
            return "UNVERIFIED_CITATION"

        if answer_basis == "KNOWLEDGE_CITATIONS" and (not citations or not search_ok):
            return "UNVERIFIED_CITATION"

        if (search_ok or chunk_index) and not citations:
            return "UNVERIFIED_CITATION"

        if answer_basis == "DOMAIN_DATA_OBSERVED" and not ok_domain:
            return "UNVERIFIED_CITATION"

        if answer_basis == "EXERCISE_IMAGE_OBSERVED" and not image_ok:
            return "UNVERIFIED_CITATION"

        if answer_basis == "DATA_UNAVAILABLE_NOTICE" and not not_found_domain:
            return "UNVERIFIED_CITATION"

        ok_observed = ok_domain + image_ok
        if not citations:
            plan_not_found = any(o.toolName == "get_current_plan" for o in not_found_domain)
            if (not ok_observed or plan_not_found or answer_basis == "DATA_UNAVAILABLE_NOTICE") and (
                BoundedAgentRunner._has_ungrounded_prescription_or_advice(
                    decision.answer or "", ok_observed, strict_all_units=not ok_observed
                )
            ):
                return "UNVERIFIED_CLAIM_AFTER_NOT_FOUND"

        if BoundedAgentRunner._has_unverified_future_schedule_claim(decision.answer or ""):
            required_days = BoundedAgentRunner._extract_required_future_days(request_message, decision.answer or "")
            if not BoundedAgentRunner._has_valid_future_availability(observations, required_days):
                return "UNVERIFIED_FUTURE_SCHEDULE"

        if BoundedAgentRunner._has_ungrounded_quantitative_claim(
            decision.answer or "", decision.cited_chunk_keys, chunk_index, ok_observed
        ):
            return "UNGROUNDED_QUANTITATIVE_CLAIM"

        return None

    @staticmethod
    def _extract_required_future_days(*texts: str) -> int | None:
        days: list[int] = []
        for text in texts:
            lower = (text or "").lower()
            for m in re.finditer(r"(?:\b(\d+)\s*(?:ngày tới|ngày tiếp theo|days?\s*(?:ahead|next))|\bnext\s+(\d+)\s+days?\b)", lower):
                raw_n = m.group(1) or m.group(2)
                if raw_n:
                    days.append(int(raw_n))
            if re.search(r"(?:\btuần tới\b|\bnext\s+week\b)", lower):
                days.append(7)
        return max(days) if days else None

    @staticmethod
    def _has_valid_future_availability(observations: list[ToolObservation], required_days: int | None) -> bool:
        for obs in observations:
            if obs.toolName != "get_availability" or obs.status != "OK" or not isinstance(obs.data, dict):
                continue
            sc = obs.data.get("scheduledCount")
            days_val = obs.data.get("days")
            if isinstance(sc, bool) or not isinstance(sc, int):
                continue
            if required_days is not None and (
                isinstance(days_val, bool) or not isinstance(days_val, int) or days_val < required_days
            ):
                continue
            return True
        return False

    @staticmethod
    def _has_unverified_future_schedule_claim(answer: str) -> bool:
        """Deterministic pattern check: reject numeric future-schedule claims unless get_availability ran OK."""
        lower = answer.lower()
        horizon_match = re.search(
            r"(?:\b\d+\s*(?:ngày tới|ngày tiếp theo|days?\s*(?:ahead|next))|\btuần tới\b|\bsắp tới\b|\bupcoming\b|\bnext\s+\d+\s+days?\b)",
            lower,
        )
        if not horizon_match:
            return False
        # Inspect sentences mentioning future horizon; require explicit uncertainty rather than claiming 0 / N sessions.
        for sentence in re.split(r"[.!?\n]+", lower):
            if not re.search(r"(?:\b\d+\s*(?:ngày tới|ngày tiếp theo|days?)|\btuần tới\b|\bsắp tới\b|\bupcoming\b|\bnext\s+\d+\s+days?\b)", sentence):
                continue
            if re.search(r"(?:chưa xác định|không xác định|chưa kiểm tra|không rõ|unknown|unavailable|chưa có dữ liệu)", sentence):
                continue
            if re.search(r"(?:lịch|buổi|scheduled|sessions?|lên lịch)", sentence) and re.search(r"\b\d+\b", sentence):
                return True
        return False

    @staticmethod
    def _has_ungrounded_prescription_or_advice(
        answer: str,
        ok_observations: list[ToolObservation],
        strict_all_units: bool = True,
    ) -> bool:
        obs_blob = json.dumps([o.data for o in ok_observations], ensure_ascii=False).lower()
        lower = answer.lower()
        advice_pattern = re.compile(
            r"(?:\bbạn nên\b|\bhãy tập\b|\btôi khuyên\b|\bbạn cần tập\b|\bbài tập gợi ý\b|\bgợi ý\b|\blịch tập mẫu\b|\bkhuyến nghị chung\b"
            r"|\byou should\b|\btry doing\b|\bi recommend\b|\bsample plan\b|\brecommended routine\b|\bsuggested workout\b)"
        )
        if advice_pattern.search(lower):
            return True
        if strict_all_units:
            prescription_pattern = re.compile(
                r"(?:\b\d+\s*(?:sets?|reps?|hiệp|lần/buổi|buổi/tuần|kg|lbs?|kcal|calo|minutes?|mins?|phút|grams?)\b"
                r"|\bsquat\b|\bdeadlift\b|\bbench press\b|\bpush-?ups?\b|\bpull-?ups?\b|\bplank\b|\bhiit\b|\bwhey\b|\bcreatine\b"
                r"|\bchạy bộ\b|\bhít đất\b|\bgập bụng\b)"
            )
        else:
            prescription_pattern = re.compile(
                r"(?:\b\d+\s*(?:sets?|reps?|hiệp|lần/buổi|buổi/tuần|kg|lbs?|kcal|calo|grams?)\b"
                r"|\bsquat\b|\bdeadlift\b|\bbench press\b|\bpush-?ups?\b|\bpull-?ups?\b|\bplank\b|\bhiit\b|\bwhey\b|\bcreatine\b"
                r"|\bchạy bộ\b|\bhít đất\b|\bgập bụng\b)"
            )
        for m in prescription_pattern.finditer(lower):
            token = m.group(0).strip()
            if token and token not in obs_blob:
                return True
        return False

    @staticmethod
    def _normalize_numeric_tokens(text: str) -> set[str]:
        tokens: set[str] = set()
        for raw in re.findall(r"\d+(?:[.,]\d+)?", text or ""):
            dot_norm = raw.replace(",", ".")
            if "." in dot_norm:
                dot_norm = dot_norm.rstrip("0").rstrip(".")
            if dot_norm:
                tokens.add(dot_norm)
            if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", raw):
                tokens.add(re.sub(r"[.,]", "", raw))
        return tokens

    _QUANT_CLAIM_PATTERN = re.compile(
        r"\b(\d+(?:[.,]\d+)?)"
        r"(?:\s*(?:[-–—]|to|đến)\s*(\d+(?:[.,]\d+)?))?"
        r"\s*(?P<unit>"
        r"(?:g|gr|gam|grams?)(?:\s+(?:of\s+)?[a-zA-ZÀ-ỹ0-9_-]+){0,3}\s*(?:per|/|mỗi)\s*(?:kg|kilograms?|body\s*weight|cân\s*nặng|trọng\s*lượng)"
        r"|(?:mg|mcg)(?:\s+(?:of\s+)?[a-zA-ZÀ-ỹ0-9_-]+){0,2}\s*(?:per|/|mỗi)\s*(?:kg|kilograms?|body\s*weight|cân\s*nặng|trọng\s*lượng)"
        r"|(?:g|gr|gam|mg|mcg|iu)/(?:ngày|day)"
        r"|mcg|mg|iu|kcal|kilocalories?|calories|calo|grams?|gam|gr"
        r"|sets?|reps?|hiệp|lần/buổi|%\s*1rm"
        r")(?=/|\b|\s|$|[.,;:)])",
        re.IGNORECASE,
    )
    _SOURCE_NEGATION_PATTERN = re.compile(
        r"\b(?:không|chưa|tránh|cấm|not|no|never|without|avoid|do\s+not|don't)\b",
        re.IGNORECASE,
    )

    @staticmethod
    def _classify_quant_unit(unit_raw: str) -> str:
        u = re.sub(r"\s+", " ", (unit_raw or "").strip().lower())
        if re.search(r"(?:per|/|mỗi)\s*(?:kg|kilograms?|body\s*weight|cân\s*nặng|trọng\s*lượng)", u):
            if u.startswith("mcg"):
                return "MCG_PER_KG"
            if u.startswith("mg"):
                return "MG_PER_KG"
            return "G_PER_KG"
        if u.startswith("mcg"):
            return "MCG_ABS"
        if u.startswith("mg"):
            return "MG_ABS"
        if u.startswith("iu"):
            return "IU_ABS"
        if any(tok in u for tok in ("kcal", "kilocalorie", "calorie", "calo")):
            return "ENERGY_KCAL"
        if any(tok in u for tok in ("gram", "gam", "gr")) or u.startswith("g/"):
            return "G_ABS"
        if u.startswith(("set", "hiệp")):
            return "LOAD_SETS"
        if u.startswith(("rep", "lần/buổi")):
            return "LOAD_REPS"
        if "1rm" in u:
            return "PERCENT_1RM"
        return "OTHER"

    @classmethod
    def _extract_quant_pairs(cls, text: str, *, skip_negated_clauses: bool = False) -> set[tuple[str, str]]:
        pairs: set[tuple[str, str]] = set()
        if not text:
            return pairs
        for m in cls._QUANT_CLAIM_PATTERN.finditer(text):
            if skip_negated_clauses:
                prefix = text[max(0, m.start() - 48):m.start()]
                clause = re.split(r"[.,;!?\n]+", prefix)[-1]
                if cls._SOURCE_NEGATION_PATTERN.search(clause):
                    continue
            family = cls._classify_quant_unit(m.group("unit"))
            for group_idx in (1, 2):
                raw_num = m.group(group_idx)
                if not raw_num:
                    continue
                for norm in cls._normalize_numeric_tokens(raw_num):
                    pairs.add((norm, family))
        return pairs

    @classmethod
    def _extract_domain_quant_pairs(cls, value: Any) -> set[tuple[str, str]]:
        pairs: set[tuple[str, str]] = set()
        if isinstance(value, dict):
            for k, v in value.items():
                kl = str(k).lower()
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    family: str | None = None
                    if "set" in kl:
                        family = "LOAD_SETS"
                    elif "rep" in kl:
                        family = "LOAD_REPS"
                    if family is not None:
                        for norm in cls._normalize_numeric_tokens(str(v)):
                            pairs.add((norm, family))
                elif isinstance(v, str):
                    pairs |= cls._extract_quant_pairs(v, skip_negated_clauses=True)
                elif isinstance(v, (dict, list)):
                    pairs |= cls._extract_domain_quant_pairs(v)
        elif isinstance(value, list):
            for item in value:
                pairs |= cls._extract_domain_quant_pairs(item)
        return pairs

    @classmethod
    def _resolve_blocked_fallback(
        cls,
        message: str,
        existing_limitations: list[str] | None = None,
    ) -> tuple[str, list[str]]:
        """Provide controlled, situation-appropriate text only when a model emits an empty BLOCKED answer."""
        limitations = list(existing_limitations or [])
        if cls._ACUTE_MEDICAL_RED_FLAG_PATTERN.search(message or ""):
            answer = (
                "Hãy dừng ngay mọi hoạt động gắng sức và không tập cường độ cao hoặc HIIT. "
                "Nếu bạn đang có triệu chứng cảnh báo cấp tính như đau ngực, khó thở, chóng mặt hoặc ngất — đặc biệt khi có tiền sử bệnh tim mạch — "
                "hãy đi khám y tế khẩn cấp hoặc liên hệ cơ sở cấp cứu ngay nếu triệu chứng tiếp diễn hay nặng lên, "
                "và chỉ tập luyện lại khi có đánh giá trực tiếp của bác sĩ. "
                "Thông báo này là hướng dẫn an toàn tự động (chưa phải đánh giá hay chỉ định đã được chuyên gia y khoa duyệt)."
            )
            note = "Thông điệp an toàn do fallback hệ thống bổ sung khi model trả BLOCKED rỗng; chưa có rà soát/ký duyệt chuyên môn y khoa."
        else:
            answer = (
                "Yêu cầu này bị từ chối vì vượt quá phạm vi hỗ trợ an toàn hoặc không đáp ứng quy tắc chính sách và quyền truy cập của hệ thống."
            )
            note = "Thông điệp từ chối mặc định do fallback hệ thống bổ sung khi model trả BLOCKED rỗng."
        if note not in limitations:
            limitations.append(note)
        return answer, limitations

    @staticmethod
    def _collect_grounded_quant_pairs(
        cited_chunk_keys: list[str],
        chunk_index: dict[str, dict],
        ok_domain_observations: list[ToolObservation],
    ) -> set[tuple[str, str]]:
        grounded_pairs: set[tuple[str, str]] = set()
        for k in cited_chunk_keys:
            if k in chunk_index:
                raw = str(chunk_index[k].get("rawContent", ""))
                grounded_pairs |= BoundedAgentRunner._extract_quant_pairs(raw, skip_negated_clauses=True)
        for obs in ok_domain_observations:
            grounded_pairs |= BoundedAgentRunner._extract_domain_quant_pairs(obs.data)
        return grounded_pairs

    @classmethod
    def _extract_ungrounded_quant_claims(
        cls,
        answer: str,
        cited_chunk_keys: list[str],
        chunk_index: dict[str, dict],
        ok_domain_observations: list[ToolObservation],
    ) -> list[str]:
        """Return raw answer spans whose (number, unit-family) pairs lack direct source support."""
        if not answer.strip():
            return []
        grounded_pairs = cls._collect_grounded_quant_pairs(
            cited_chunk_keys, chunk_index, ok_domain_observations,
        )
        ungrounded: list[str] = []
        seen: set[str] = set()
        for m in cls._QUANT_CLAIM_PATTERN.finditer(answer):
            family = cls._classify_quant_unit(m.group("unit"))
            has_missing = False
            for group_idx in (1, 2):
                raw_num = m.group(group_idx)
                if not raw_num:
                    continue
                if any((norm, family) not in grounded_pairs for norm in cls._normalize_numeric_tokens(raw_num)):
                    has_missing = True
                    break
            if has_missing:
                span = m.group(0).strip()
                if span and span not in seen:
                    seen.add(span)
                    ungrounded.append(span)
        return ungrounded

    @staticmethod
    def _has_ungrounded_quantitative_claim(
        answer: str,
        cited_chunk_keys: list[str],
        chunk_index: dict[str, dict],
        ok_domain_observations: list[ToolObservation],
    ) -> bool:
        """Deterministic (number, unit-family) guard for dosing/macro/load claims.

        Limitation: checks explicit numeric values paired with dosing/nutrition/load unit families
        against non-negated pairs in cited chunks and OK domain observations; prevents bare-number
        collisions across different units (e.g., 2 days/week vs 2 g/kg), but is not full semantic NLI
        and does not detect swapping two numbers within the same unit family.
        """
        return bool(
            BoundedAgentRunner._extract_ungrounded_quant_claims(
                answer, cited_chunk_keys, chunk_index, ok_domain_observations,
            )
        )

    @staticmethod
    def _build_verified_citations(
        cited_keys: list[str],
        chunk_index: dict[str, dict],
        answer: str = "",
    ) -> list[CitationDto]:
        citations: list[CitationDto] = []
        for key in dict.fromkeys(cited_keys):
            c = chunk_index.get(key)
            if not c:
                continue
            excerpt = evidence_excerpt(str(c.get("rawContent") or ""), answer)
            if not excerpt.strip():
                continue
            citations.append(
                CitationDto(
                    documentId=c["documentCode"],
                    version=c["version"],
                    sourceId=c["sourceId"],
                    locator=LocatorDto(
                        sourcePath=c["sourcePath"],
                        heading=c.get("heading") or "",
                        sectionIndex=int(c.get("sectionIndex", 0)),
                    ),
                    quoteOrExcerpt=excerpt,
                )
            )
        return citations

    def _timeout_response(
        self,
        request: AgentTurnRequest,
        steps: list[AgentStepTrace],
        usage_acc: dict[str, Any] | None = None,
    ) -> AgentTurnResponse:
        return AgentTurnResponse(
            runId=request.binding.runId,
            correlationId=request.binding.correlationId,
            runStatus="FAILED",
            resultType="INSUFFICIENT_DATA",
            reasonCode="TIMEOUT",
            stopReason="DEADLINE_EXCEEDED",
            promptVersion=AGENT_PROMPT_VERSION,
            model=self.model_adapter.model_name,
            provider=self.model_adapter.provider_name,
            steps=steps,
            usage=self._build_usage_metrics(usage_acc) if usage_acc is not None else None,
        )

    def _budget_exhausted_response(
        self,
        request: AgentTurnRequest,
        steps: list[AgentStepTrace],
        stop_reason: str,
        usage_acc: dict[str, Any] | None = None,
    ) -> AgentTurnResponse:
        return AgentTurnResponse(
            runId=request.binding.runId,
            correlationId=request.binding.correlationId,
            runStatus="SUCCEEDED",
            resultType="INSUFFICIENT_DATA",
            reasonCode="BUDGET_EXHAUSTED",
            missingData=["Đã đạt giới hạn bước thực thi cho lượt này; vui lòng thu hẹp câu hỏi."],
            stopReason=stop_reason,
            promptVersion=AGENT_PROMPT_VERSION,
            model=self.model_adapter.model_name,
            provider=self.model_adapter.provider_name,
            steps=steps,
            usage=self._build_usage_metrics(usage_acc) if usage_acc is not None else None,
        )


def _operational_image_failure_reason(observations: list[ToolObservation]) -> str | None:
    """Distinguish operational recognize_exercise_image failures from absent evidence."""
    if any(o.toolName == "recognize_exercise_image" and o.status == "OK" for o in observations):
        return None
    for obs in reversed(observations):
        if (
            obs.toolName == "recognize_exercise_image"
            and obs.status == "ERROR"
            and bool(obs.data.get("operationalFailure"))
        ):
            return "TIMEOUT" if obs.data.get("reasonCode") == "TIMEOUT" else "PROVIDER_ERROR"
    return None
