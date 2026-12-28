from __future__ import annotations

import hashlib
import inspect
import json
import logging
from typing import Any, Literal
from uuid import UUID

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.agent.prompts import wrap_untrusted_data
from app.agent.schemas import (
    AgentRunBinding,
    ProposedActionDraft,
    ToolObservation,
    format_chunk_citation_key,
)
from app.core.config import settings
from app.rag.pipeline import RetrievalPipeline
from app.rag.retriever import RetrievedChunkDto
from app.services.exercise_image_limiter import (
    ExerciseImageInferenceLimiter,
    ExerciseImageLimiterClosedError,
    ExerciseImageQueueFullError,
    ExerciseImageQueueTimeoutError,
    get_shared_image_limiter,
)
from app.services.exercise_image_vision import (
    TAXONOMY_VERSION,
    ExerciseImageVisionError,
    create_exercise_image_vision_recognizer_from_settings,
    is_valid_exercise_label,
)

logger = logging.getLogger(__name__)
MAX_OBSERVATION_DATA_CHARS = 12000


def _bound_observation_data(data: dict[str, Any]) -> dict[str, Any]:
    """Keep backend domain observation payloads within bounded size before passing to the model."""
    serialized = json.dumps(data, ensure_ascii=False)
    if len(serialized) <= MAX_OBSERVATION_DATA_CHARS:
        return data
    bounded: dict[str, Any] = {}
    for k, v in data.items():
        if isinstance(v, list):
            bounded[k] = v[:5]
        elif isinstance(v, str) and len(v) > 300:
            bounded[k] = v[:300]
        else:
            bounded[k] = v
    bounded["_truncated"] = True
    if len(json.dumps(bounded, ensure_ascii=False)) <= MAX_OBSERVATION_DATA_CHARS:
        return bounded
    return {"_truncated": True, "summaryKeys": list(data.keys())[:20]}


class SearchKnowledgeArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=500)
    limit: int = Field(default=5, ge=1, le=10)


class GetCurrentPlanArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class GetProgressSummaryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    windowDays: int = Field(default=14, ge=1, le=90)


class GetAvailabilityArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    days: int = Field(default=7, ge=1, le=30)


class PrepareWorkoutAdjustmentArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scope: Literal["ONE_MATERIALIZED_OCCURRENCE", "TEMPLATE_OR_FUTURE_OCCURRENCES"] = (
        "TEMPLATE_OR_FUTURE_OCCURRENCES"
    )
    targetPlanId: str | None = Field(default=None, max_length=64)
    planVersionNumber: int | None = Field(default=None, ge=1)
    exercisePrescriptionId: str | None = Field(default=None, max_length=64)
    plannedWorkoutId: str | None = Field(default=None, max_length=64)
    plannedSessionExerciseId: str | None = Field(default=None, max_length=64)
    reason: str = Field(min_length=3, max_length=500)
    requestedChange: str = Field(min_length=3, max_length=500)


class PrepareRescheduleArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    occurrenceId: str = Field(min_length=1, max_length=64)
    reason: str = Field(min_length=3, max_length=500)


class RecognizeExerciseImageArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mediaId: UUID | None = None


TOOL_ARG_MODELS: dict[str, type[BaseModel]] = {
    "search_knowledge": SearchKnowledgeArgs,
    "get_current_plan": GetCurrentPlanArgs,
    "get_progress_summary": GetProgressSummaryArgs,
    "get_availability": GetAvailabilityArgs,
    "prepare_workout_adjustment": PrepareWorkoutAdjustmentArgs,
    "prepare_reschedule": PrepareRescheduleArgs,
    "recognize_exercise_image": RecognizeExerciseImageArgs,
}

READ_TOOLS: frozenset[str] = frozenset({
    "search_knowledge",
    "get_current_plan",
    "get_progress_summary",
    "get_availability",
})

IMAGE_TOOLS: frozenset[str] = frozenset({
    "recognize_exercise_image",
})

PROPOSAL_TOOLS: frozenset[str] = frozenset({
    "prepare_workout_adjustment",
    "prepare_reschedule",
})

TOOL_OPENAI_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_knowledge",
            "description": (
                "Tìm kiếm tài liệu kiến thức thể hình ACTIVE được phép cho câu hỏi kỹ thuật/nguyên tắc tập. "
                "Nên dùng thuật ngữ chuẩn hóa về nhóm đối tượng và chủ đề (ví dụ người trưởng thành, aerobic, tăng cường cơ, cân nặng, ít vận động) "
                "và có thể chọn limit từ 5 đến 10 khi cần lấy đủ bảng khuyến nghị hoặc tinh chỉnh lượt tìm thứ hai."
            ),
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Truy vấn tìm kiếm chuẩn hóa theo nhóm đối tượng/chủ đề (tránh chỉ giữ một con số hẹp như tuổi đơn lẻ nếu là hướng dẫn chung).",
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Số lượng đoạn tài liệu mục tiêu (mặc định và tối thiểu theo policy hệ thống là 5, tối đa 10; dùng 8-10 nếu lượt đầu chỉ ra phần mở đầu/giới hạn).",
                    },
                },
                "required": ["query", "limit"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_current_plan",
            "description": (
                "Đọc lịch Cá nhân hóa tháng hiện tại, bài tập và bữa ăn hôm nay, tên mẫu trong kho riêng. "
                "Mẫu chưa chắc đã được áp dụng. NOT_FOUND không chứng minh lịch tương lai trống. Nếu "
                "muốn kiểm tra lịch N ngày tới phải gọi get_availability."
            ),
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {},
                "required": [],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_progress_summary",
            "description": (
                "Đọc tóm tắt tiến độ LỊCH SỬ (chỉ cửa sổ quá khứ từ fromDate đến toDate kết thúc tại hôm nay) từ check-in theo ngày. Chưa check-in không có nghĩa là đã nghỉ tập. "
                "Tool này KHÔNG chứa lịch tập tương lai; muốn biết lịch tập N ngày tới bắt buộc phải gọi get_availability."
            ),
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "windowDays": {"type": "integer"},
                },
                "required": ["windowDays"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_availability",
            "description": (
                "Đọc lịch tập ĐÃ LÊN LỊCH TRONG TƯƠNG LAI (`days` ngày tới tính từ thời điểm hiện tại) cùng `scheduledCount`. "
                "Bắt buộc gọi tool này khi trả lời câu hỏi về số buổi/lịch tập sắp tới trong N ngày tới."
            ),
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "days": {"type": "integer"},
                },
                "required": ["days"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "prepare_workout_adjustment",
            "description": "Chuẩn bị bản nháp đề xuất điều chỉnh giáo án (F03) chờ người có thẩm quyền xác nhận. Không tự áp dụng.",
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "scope": {
                        "type": "string",
                        "enum": ["ONE_MATERIALIZED_OCCURRENCE", "TEMPLATE_OR_FUTURE_OCCURRENCES"],
                    },
                    "targetPlanId": {"type": ["string", "null"]},
                    "planVersionNumber": {"type": ["integer", "null"]},
                    "exercisePrescriptionId": {"type": ["string", "null"]},
                    "plannedWorkoutId": {"type": ["string", "null"]},
                    "plannedSessionExerciseId": {"type": ["string", "null"]},
                    "reason": {"type": "string"},
                    "requestedChange": {"type": "string"},
                },
                "required": [
                    "scope",
                    "targetPlanId",
                    "planVersionNumber",
                    "exercisePrescriptionId",
                    "plannedWorkoutId",
                    "plannedSessionExerciseId",
                    "reason",
                    "requestedChange",
                ],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "prepare_reschedule",
            "description": "Chuẩn bị bản nháp đề xuất xếp lại một buổi tập đã lên lịch (F05) chờ người có thẩm quyền xác nhận. Không tự áp dụng.",
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "occurrenceId": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["occurrenceId", "reason"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "recognize_exercise_image",
            "description": (
                "Nhận diện top 3 tên bài tập ứng viên từ ảnh đã gắn với lượt chạy hiện tại qua adapter EfficientNet-B0 nội bộ. "
                "Trả điểm uncalibrated_softmax và giới hạn; không tự xác nhận rep, kỹ thuật, unknown hoặc catalog exerciseId."
            ),
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "mediaId": {
                        "type": ["string", "null"],
                        "description": "Để null để dùng ảnh đã gắn với lượt chạy; nếu truyền phải khớp chính xác mediaId đã gắn.",
                    },
                },
                "required": ["mediaId"],
                "additionalProperties": False,
            },
        },
    },
]


class ToolGateway:
    """Strict allowlist + schema + server-bound authorization gateway for agent tools."""

    def __init__(
        self,
        retrieval_pipeline: RetrievalPipeline | None = None,
        backend_base_url: str | None = None,
        internal_key: str | None = None,
        image_recognizer: Any | None = None,
        http_transport: httpx.AsyncBaseTransport | None = None,
        inference_limiter: ExerciseImageInferenceLimiter | None = None,
    ):
        self.retrieval_pipeline = retrieval_pipeline or RetrievalPipeline()
        self.backend_base_url = (backend_base_url or settings.backend_base_url).rstrip("/")
        self.internal_key = internal_key or settings.internal_service_key
        self.image_recognizer = image_recognizer
        self._http_transport = http_transport
        self.inference_limiter = inference_limiter

    def is_tool_allowed(self, tool_name: str, binding: AgentRunBinding) -> bool:
        if tool_name not in TOOL_ARG_MODELS:
            return False
        if tool_name == "recognize_exercise_image":
            return (
                bool(settings.ai_exercise_image_enabled)
                and binding.attachedMediaId is not None
                and tool_name in binding.allowedActions
            )
        if binding.allowedActions:
            return tool_name in binding.allowedActions
        return tool_name in READ_TOOLS

    @staticmethod
    def canonical_call_key(tool_name: str, args: dict[str, Any]) -> str:
        if tool_name == "recognize_exercise_image":
            # Prevent repeated inference calls on the bound image regardless of mediaId=null vs explicit UUID.
            return "recognize_exercise_image:bound_media"
        return f"{tool_name}:{json.dumps(args, sort_keys=True, ensure_ascii=False)}"

    async def execute(
        self,
        tool_name: str,
        raw_args: dict[str, Any],
        binding: AgentRunBinding,
        vision_budget: dict[str, Any] | None = None,
    ) -> tuple[ToolObservation, list[RetrievedChunkDto], ProposedActionDraft | None]:
        if not self.is_tool_allowed(tool_name, binding):
            return (
                ToolObservation(
                    toolName=tool_name,
                    status="DENIED",
                    summary=f"Tool '{tool_name}' is not allowed for this run.",
                ),
                [],
                None,
            )

        arg_model = TOOL_ARG_MODELS[tool_name]
        try:
            parsed_args = arg_model.model_validate(raw_args)
        except ValidationError as exc:
            return (
                ToolObservation(
                    toolName=tool_name,
                    status="ERROR",
                    summary=f"Invalid tool arguments: {exc.errors()[0].get('msg', 'validation error')}",
                ),
                [],
                None,
            )

        if tool_name == "search_knowledge":
            assert isinstance(parsed_args, SearchKnowledgeArgs)
            return await self._exec_search_knowledge(parsed_args, binding), [], None

        if tool_name == "recognize_exercise_image":
            assert isinstance(parsed_args, RecognizeExerciseImageArgs)
            return await self._exec_recognize_exercise_image(parsed_args, binding, vision_budget=vision_budget), [], None

        path_map: dict[str, str] = {
            "get_current_plan": "/internal/v1/agent/tools/current-plan",
            "get_progress_summary": "/internal/v1/agent/tools/progress-summary",
            "get_availability": "/internal/v1/agent/tools/availability",
            "prepare_workout_adjustment": "/internal/v1/agent/tools/prepare-workout-adjustment",
            "prepare_reschedule": "/internal/v1/agent/tools/prepare-reschedule",
        }
        return await self._exec_backend_tool(tool_name, path_map[tool_name], parsed_args.model_dump(), binding)

    async def _exec_search_knowledge(
        self,
        args: SearchKnowledgeArgs,
        binding: AgentRunBinding,
    ) -> ToolObservation:
        if not binding.allowedSourceIds:
            return ToolObservation(
                toolName="search_knowledge",
                status="DENIED",
                summary="No allowed knowledge sources bound to this run.",
            )

        authorization = await self._authorize_search(binding)
        if authorization.status != "OK":
            return authorization

        min_top_k = max(1, min(settings.rag_search_min_top_k, 10))
        effective_limit = max(args.limit, min_top_k)

        res = await self.retrieval_pipeline.run(
            query=args.query,
            allowed_source_ids=binding.allowedSourceIds,
            limit=effective_limit,
            run_id=str(binding.runId),
            correlation_id=str(binding.correlationId),
        )
        if not res.server_responded:
            return ToolObservation(
                toolName="search_knowledge",
                status="ERROR",
                summary="Knowledge retrieval backend unavailable.",
            )
        if not res.chunks:
            return ToolObservation(
                toolName="search_knowledge",
                status="NOT_FOUND",
                summary="No ACTIVE verified knowledge chunks matched the query.",
                data={
                    "requestedLimit": args.limit,
                    "effectiveLimit": effective_limit,
                    "returnedCount": 0,
                    "candidateCount": res.candidate_count,
                },
            )

        refs = [format_chunk_citation_key(c.documentCode, c.version, c.sectionIndex) for c in res.chunks]
        chunks_payload = [
            {
                "chunkId": c.chunkId,
                "documentCode": c.documentCode,
                "version": c.version,
                "sourceId": c.sourceId,
                "sourcePath": c.sourcePath,
                "heading": c.heading,
                "sectionIndex": c.sectionIndex,
                "content": wrap_untrusted_data("KNOWLEDGE_CHUNK", c.content),
                "rawContent": c.content,
                "similarityScore": c.similarityScore,
            }
            for c in res.chunks
        ]
        return ToolObservation(
            toolName="search_knowledge",
            status="OK",
            summary=f"Retrieved {len(res.chunks)} verified chunks.",
            data={
                "chunks": chunks_payload,
                "requestedLimit": args.limit,
                "effectiveLimit": effective_limit,
                "returnedCount": len(res.chunks),
                "candidateCount": res.candidate_count,
                "rerankApplied": res.rerank_applied,
                "mmrApplied": res.mmr_applied,
                "degraded": res.degraded,
            },
            sourceRefs=refs,
        )

    async def _authorize_search(self, binding: AgentRunBinding) -> ToolObservation:
        observation, _, _ = await self._exec_backend_tool(
            "search_knowledge", "/internal/v1/agent/tools/knowledge-access", {}, binding,
        )
        return observation

    async def _exec_backend_tool(
        self,
        tool_name: str,
        path: str,
        arguments: dict[str, Any],
        binding: AgentRunBinding,
    ) -> tuple[ToolObservation, list[RetrievedChunkDto], ProposedActionDraft | None]:
        url = f"{self.backend_base_url}{path}"
        headers = {
            "X-Internal-Service-Key": self.internal_key,
            "Content-Type": "application/json",
            "X-Run-ID": str(binding.runId),
            "X-Correlation-ID": str(binding.correlationId),
        }
        payload = {
            "runId": str(binding.runId),
            "actorId": str(binding.actorId),
            "actorRole": binding.actorRole,
            "subjectId": str(binding.subjectId) if binding.subjectId else None,
            "arguments": arguments,
        }
        try:
            async with httpx.AsyncClient(timeout=5.0, trust_env=False) as client:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code == 403:
                    return (
                        ToolObservation(
                            toolName=tool_name,
                            status="DENIED",
                            summary="Backend denied access for current actor/subject/scope.",
                        ),
                        [],
                        None,
                    )
                if resp.status_code == 404:
                    return (
                        ToolObservation(
                            toolName=tool_name,
                            status="NOT_FOUND",
                            summary="Requested domain resource not found.",
                        ),
                        [],
                        None,
                    )
                if resp.status_code != 200:
                    return (
                        ToolObservation(
                            toolName=tool_name,
                            status="ERROR",
                            summary=f"Backend tool returned HTTP {resp.status_code}.",
                        ),
                        [],
                        None,
                    )

                body = resp.json()
                status_val: Literal["OK", "DENIED", "NOT_FOUND", "UNKNOWN_DATA", "ERROR"] = body.get(
                    "status", "OK"
                )
                # A successful calendar read can still report no active plan. Preserve
                # library and meal information when the user has unscheduled content.
                data = body.get("data") or {}
                if (
                    tool_name == "get_current_plan"
                    and status_val == "OK"
                    and data.get("activePlan") is False
                    and data.get("scheduledCount") == 0
                    and not any(data.get(key) for key in ("libraryCount", "todayMeals", "todayExercises"))
                ):
                    status_val = "NOT_FOUND"
                draft_raw = body.get("proposalDraft")
                draft = ProposedActionDraft.model_validate(draft_raw) if draft_raw else None
                obs = ToolObservation(
                    toolName=tool_name,
                    status=status_val,
                    summary=str(body.get("summary", "Tool executed."))[:500],
                    data=_bound_observation_data(body.get("data", {}) or {}),
                    sourceRefs=list(body.get("sourceRefs", []) or [])[:20],
                )
                return obs, [], draft
        except (httpx.HTTPError, ValueError, OSError) as exc:
            logger.warning("Backend tool %s failed: %s", tool_name, type(exc).__name__)
            return (
                ToolObservation(
                    toolName=tool_name,
                    status="ERROR",
                    summary=f"Backend tool transport error: {type(exc).__name__}",
                ),
                [],
                None,
            )

    async def _exec_recognize_exercise_image(
        self,
        args: RecognizeExerciseImageArgs,
        binding: AgentRunBinding,
        *,
        vision_budget: dict[str, Any] | None = None,
    ) -> ToolObservation:
        if binding.attachedMediaId is None:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="DENIED",
                summary="No server-bound exercise image is attached to this run.",
            )
        if args.mediaId is not None and args.mediaId != binding.attachedMediaId:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="DENIED",
                summary="Provided mediaId does not match the server-bound attachedMediaId.",
            )
        recognizer = self.image_recognizer
        if recognizer is None:
            recognizer = create_exercise_image_vision_recognizer_from_settings(settings)
        if not getattr(recognizer, "is_loaded", False):
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="LLM Vision recognizer is not configured or unavailable; failing closed.",
                data={
                    "operationalFailure": True,
                    "failureKind": "VISION_RECOGNIZER_UNAVAILABLE",
                    "retryable": False,
                    "reasonCode": "PROVIDER_ERROR",
                },
            )

        image_bytes, content_type, fetch_error = await self._fetch_bound_image_bytes(binding)
        if fetch_error is not None:
            return fetch_error
        assert image_bytes is not None

        rem_seconds = vision_budget.get("remaining_seconds") if vision_budget else None
        if rem_seconds is not None and rem_seconds <= 0:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="Remaining operation deadline exhausted before Vision execution.",
                data={
                    "operationalFailure": True,
                    "failureKind": "TIMEOUT",
                    "retryable": False,
                    "reasonCode": "TIMEOUT",
                },
            )

        q_timeout = settings.exercise_image_queue_timeout_seconds
        inf_timeout = settings.exercise_image_inference_timeout_seconds
        if rem_seconds is not None:
            q_timeout = min(q_timeout, max(0.05, float(rem_seconds)))
            inf_timeout = min(inf_timeout, max(0.05, float(rem_seconds)))

        predict_kwargs: dict[str, Any] = {"content_type": content_type or "image/jpeg"}
        try:
            sig = inspect.signature(recognizer.predict_bytes)
            if vision_budget:
                if "max_retries_override" in sig.parameters and vision_budget.get("remaining_retries") is not None:
                    predict_kwargs["max_retries_override"] = int(vision_budget["remaining_retries"])
                if "remaining_seconds" in sig.parameters and rem_seconds is not None:
                    predict_kwargs["remaining_seconds"] = float(rem_seconds)
                if "max_completion_tokens_override" in sig.parameters and vision_budget.get("max_completion_tokens") is not None:
                    predict_kwargs["max_completion_tokens_override"] = int(vision_budget["max_completion_tokens"])
        except (TypeError, ValueError):
            pass

        limiter = self.inference_limiter or get_shared_image_limiter()
        try:
            # Concurrency slots stay held until the worker thread finishes predict_bytes;
            # caller timeout or cancellation does not release a still-running worker's slot.
            result = await limiter.run(
                lambda b: recognizer.predict_bytes(b, **predict_kwargs),
                image_bytes,
                queue_timeout=q_timeout,
                inference_timeout=inf_timeout,
            )
        except ExerciseImageQueueFullError:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="Exercise image recognition queue is full; please retry shortly.",
                data={
                    "operationalFailure": True,
                    "failureKind": "QUEUE_FULL",
                    "retryable": True,
                    "reasonCode": "PROVIDER_ERROR",
                },
            )
        except ExerciseImageQueueTimeoutError:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="Exercise image recognition queue is busy; timed out waiting for execution slot.",
                data={
                    "operationalFailure": True,
                    "failureKind": "QUEUE_TIMEOUT",
                    "retryable": True,
                    "reasonCode": "TIMEOUT",
                },
            )
        except ExerciseImageLimiterClosedError:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="Exercise image recognition service is shutting down.",
                data={
                    "operationalFailure": True,
                    "failureKind": "LIMITER_CLOSED",
                    "retryable": False,
                    "reasonCode": "PROVIDER_ERROR",
                },
            )
        except TimeoutError:
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="LLM Vision exercise image recognition timed out.",
                data={
                    "operationalFailure": True,
                    "failureKind": "INFERENCE_TIMEOUT",
                    "retryable": True,
                    "reasonCode": "TIMEOUT",
                },
            )
        except ExerciseImageVisionError as exc:
            reason_code = "TIMEOUT" if exc.code == "TIMEOUT" else "PROVIDER_ERROR"
            err_data: dict[str, Any] = {
                "operationalFailure": True,
                "failureKind": exc.code,
                "retryable": bool(exc.retryable),
                "reasonCode": reason_code,
            }
            if exc.telemetry is not None:
                err_data["_telemetry"] = exc.telemetry
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary=f"LLM Vision recognizer failed ({exc.code}).",
                data=err_data,
            )
        except (RuntimeError, ValueError, TypeError, OSError) as exc:
            logger.warning("Exercise image recognition error: %s", type(exc).__name__)
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary=f"Exercise image recognition failed ({type(exc).__name__}).",
                data={
                    "operationalFailure": True,
                    "failureKind": type(exc).__name__,
                    "retryable": False,
                    "reasonCode": "PROVIDER_ERROR",
                },
            )

        decision = result.get("decision") if isinstance(result, dict) else None
        predicted_label = result.get("predictedLabel") if isinstance(result, dict) else None
        valid_supported = decision == "SUPPORTED" and is_valid_exercise_label(predicted_label)
        valid_non_supported = decision in ("OUT_OF_SCOPE", "ASK") and predicted_label is None
        if not isinstance(result, dict) or not (valid_supported or valid_non_supported):
            return ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary="LLM Vision recognizer returned an invalid classification payload.",
                data={
                    "operationalFailure": True,
                    "failureKind": "INVALID_PREDICTION_PAYLOAD",
                    "retryable": False,
                    "reasonCode": "PROVIDER_ERROR",
                },
            )

        limitations = [
            "open_vocabulary_visual_recognition_not_catalog_verification",
            "no_rep_count_form_assessment_or_workout_completion_inferred",
            "no_active_catalog_exercise_id_auto_assigned",
        ]
        summary_label = f"{decision}:{predicted_label}" if predicted_label else str(decision)
        vision_telemetry = result.pop("_telemetry", None) if isinstance(result, dict) else None
        provider_name = str(result.get("provider", "openai_vision"))
        result_source = "SIMULATED" if provider_name.strip().lower() == "simulated" else "PROVIDER"
        obs_data: dict[str, Any] = {
            "mediaId": str(binding.attachedMediaId),
            "decision": decision,
            "predictedLabel": predicted_label,
            "observedExercise": result.get("observedExercise", ""),
            "reasoningBrief": result.get("reasoningBrief", ""),
            "outOfScopeDetail": result.get("outOfScopeDetail"),
            "askReason": result.get("askReason"),
            "recognitionScope": "OPEN_VOCABULARY",
            "provider": provider_name,
            "model": result.get("model", settings.exercise_image_vision_model),
            "taxonomyVersion": result.get("taxonomyVersion", TAXONOMY_VERSION),
            "promptVersion": result.get("promptVersion", result.get("taxonomyVersion", TAXONOMY_VERSION)),
            "schemaVersion": result.get("schemaVersion", "exercise_image_vision_classification_v2"),
            "resultSource": result_source,
            "imageSha256": result.get("imageSha256", ""),
            "catalogMapped": False,
            "limitations": limitations,
        }
        if isinstance(vision_telemetry, dict):
            obs_data["_telemetry"] = vision_telemetry
        return ToolObservation(
            toolName="recognize_exercise_image",
            status="OK",
            summary=f"LLM Vision classified exercise image as {summary_label} (model={result.get('model', '')}).",
            data=obs_data,
            sourceRefs=[f"exercise_image:{binding.attachedMediaId}"],
        )

    async def _fetch_bound_image_bytes(
        self,
        binding: AgentRunBinding,
    ) -> tuple[bytes | None, str | None, ToolObservation | None]:
        url = f"{self.backend_base_url}/internal/v1/agent/tools/exercise-image-bytes"
        headers = {
            "X-Internal-Service-Key": self.internal_key,
            "Content-Type": "application/json",
            "X-Run-ID": str(binding.runId),
            "X-Correlation-ID": str(binding.correlationId),
        }
        payload = {
            "runId": str(binding.runId),
            "actorId": str(binding.actorId),
            "actorRole": binding.actorRole,
            "subjectId": str(binding.subjectId) if binding.subjectId else None,
            "arguments": {"mediaId": str(binding.attachedMediaId)},
        }
        max_bytes = max(1, settings.exercise_image_max_bytes)
        try:
            async with (
                httpx.AsyncClient(timeout=5.0, transport=self._http_transport, trust_env=False) as client,
                client.stream("POST", url, headers=headers, json=payload) as resp,
            ):
                    if resp.status_code == 403:
                        err_body = (await resp.aread()).decode("utf-8", errors="replace")[:300]
                        logger.warning("Backend image endpoint HTTP 403: %s", err_body)
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="DENIED",
                            summary="Backend denied access to bound exercise image.",
                        )
                    if resp.status_code == 404:
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="NOT_FOUND",
                            summary="Bound exercise image was not found.",
                        )
                    if resp.status_code != 200:
                        err_body = (await resp.aread()).decode("utf-8", errors="replace")[:300]
                        logger.warning("Backend image endpoint HTTP %s: %s", resp.status_code, err_body)
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="ERROR",
                            summary=f"Backend image endpoint returned HTTP {resp.status_code}.",
                            data={
                                "operationalFailure": True,
                                "failureKind": f"BACKEND_HTTP_{resp.status_code}",
                                "retryable": resp.status_code >= 500 or resp.status_code == 429,
                                "reasonCode": "PROVIDER_ERROR",
                            },
                        )

                    content_type = (resp.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
                    if content_type not in ("image/jpeg", "image/png"):
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="ERROR",
                            summary=f"Unsupported image content-type from backend: {content_type!r}.",
                            data={
                                "operationalFailure": True,
                                "failureKind": "IMAGE_PAYLOAD_INVALID",
                                "retryable": False,
                                "reasonCode": "PROVIDER_ERROR",
                            },
                        )

                    expected_sha = (resp.headers.get("x-media-sha256") or "").strip().lower()
                    if len(expected_sha) != 64:
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="ERROR",
                            summary="Backend response is missing valid X-Media-Sha256 header.",
                            data={
                                "operationalFailure": True,
                                "failureKind": "IMAGE_PAYLOAD_INVALID",
                                "retryable": False,
                                "reasonCode": "PROVIDER_ERROR",
                            },
                        )

                    chunks = bytearray()
                    async for chunk in resp.aiter_bytes():
                        if len(chunks) + len(chunk) > max_bytes:
                            return None, None, ToolObservation(
                                toolName="recognize_exercise_image",
                                status="ERROR",
                                summary="Image response exceeded maximum allowed byte limit.",
                                data={
                                    "operationalFailure": True,
                                    "failureKind": "IMAGE_PAYLOAD_INVALID",
                                    "retryable": False,
                                    "reasonCode": "PROVIDER_ERROR",
                                },
                            )
                        chunks.extend(chunk)

                    image_bytes = bytes(chunks)
                    if not image_bytes:
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="ERROR",
                            summary="Backend returned empty image payload.",
                            data={
                                "operationalFailure": True,
                                "failureKind": "IMAGE_PAYLOAD_INVALID",
                                "retryable": False,
                                "reasonCode": "PROVIDER_ERROR",
                            },
                        )
                    actual_sha = hashlib.sha256(image_bytes).hexdigest()
                    if actual_sha != expected_sha:
                        return None, None, ToolObservation(
                            toolName="recognize_exercise_image",
                            status="ERROR",
                            summary="Image payload SHA-256 verification failed.",
                            data={
                                "operationalFailure": True,
                                "failureKind": "IMAGE_PAYLOAD_INVALID",
                                "retryable": False,
                                "reasonCode": "PROVIDER_ERROR",
                            },
                        )
                    return image_bytes, content_type, None
        except (httpx.HTTPError, ValueError, OSError) as exc:
            logger.warning("Backend image fetch failed: %s", type(exc).__name__)
            is_timeout = isinstance(exc, httpx.TimeoutException)
            return None, None, ToolObservation(
                toolName="recognize_exercise_image",
                status="ERROR",
                summary=f"Backend image transport error: {type(exc).__name__}",
                data={
                    "operationalFailure": True,
                    "failureKind": "IMAGE_FETCH_TIMEOUT" if is_timeout else type(exc).__name__,
                    "retryable": is_timeout or isinstance(exc, httpx.TransportError),
                    "reasonCode": "TIMEOUT" if is_timeout else "PROVIDER_ERROR",
                },
            )
