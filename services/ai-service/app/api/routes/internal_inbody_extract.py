from __future__ import annotations

import asyncio
import threading
import time
from typing import Any
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.agent.schemas import AgentUsageMetrics
from app.core.config import settings
from app.core.security import verify_internal_service_key
from app.services.exercise_image_limiter import (
    ExerciseImageInferenceLimiter,
    ExerciseImageLimiterClosedError,
    ExerciseImageQueueFullError,
    ExerciseImageQueueTimeoutError,
)
from app.services.inbody_vision import (
    INBODY_PROMPT_VERSION,
    INBODY_SCHEMA_VERSION,
    InbodyVisionError,
    LlmInbodyVisionExtractor,
    create_inbody_vision_extractor_from_settings,
)

router = APIRouter(
    prefix="/internal/v1/workflows/inbody",
    tags=["internal-inbody-extract"],
    dependencies=[Depends(verify_internal_service_key)],
)


class InbodyExtractHttpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    runId: UUID
    correlationId: UUID
    actorId: UUID
    subjectId: UUID
    mediaId: UUID
    remainingModelCalls: int | None = Field(default=None, ge=0, le=16)
    remainingVisionCalls: int | None = Field(default=None, ge=0, le=8)
    remainingRetries: int | None = Field(default=None, ge=0, le=5)
    remainingDeadlineMs: int | None = Field(default=None, ge=0, le=90000)
    maxCompletionTokensBudget: int | None = Field(default=None, ge=1, le=4096)


class InbodyExtractHttpResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str
    measuredAtRaw: str | None = None
    measuredAt: str | None = None
    rawModelOutput: dict[str, Any] | None = None
    normalized: dict[str, Any] | None = None
    provider: str = ""
    model: str = ""
    promptVersion: str = INBODY_PROMPT_VERSION
    schemaVersion: str = INBODY_SCHEMA_VERSION
    imageSha256: str = ""
    errorCode: str | None = None
    errorMessage: str | None = None
    usage: AgentUsageMetrics


async def _fetch_inbody_image_bytes(
    *,
    run_id: UUID,
    actor_id: UUID,
    subject_id: UUID,
    media_id: UUID,
    timeout_s: float,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[bytes, str, str]:
    url = f"{settings.backend_base_url.rstrip('/')}/internal/v1/agent/tools/inbody-image-bytes"
    payload = {
        "runId": str(run_id),
        "actorId": str(actor_id),
        "actorRole": "STUDENT",
        "subjectId": str(subject_id),
        "arguments": {"mediaId": str(media_id)},
    }
    headers = {
        "X-Internal-Service-Key": settings.internal_service_key,
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(
        # This is an authenticated service-to-service callback, not a provider call.
        # Inherited shell proxies must not intercept requests to the backend.
        trust_env=False,
        timeout=httpx.Timeout(
            connect=min(5.0, timeout_s),
            read=timeout_s,
            write=min(5.0, timeout_s),
            pool=min(5.0, timeout_s),
        ),
        transport=transport,
    ) as client:
        try:
            resp = await client.post(url, json=payload, headers=headers)
        except httpx.TimeoutException as exc:
            raise InbodyVisionError(
                "WF_PROVIDER_TIMEOUT",
                f"Backend internal media fetch timed out: {type(exc).__name__}",
            ) from exc
        except httpx.RequestError as exc:
            raise InbodyVisionError(
                "MEDIA_FETCH_FAILED",
                f"Backend internal media fetch failed: {type(exc).__name__}",
            ) from exc
        if resp.status_code != 200:
            raise InbodyVisionError(
                "MEDIA_FETCH_FAILED",
                f"Backend internal media fetch returned HTTP {resp.status_code}.",
            )
        content_type = resp.headers.get("content-type", "image/jpeg").split(";")[0].strip()
        sha_hdr = resp.headers.get("X-Media-Sha256", "")
        return resp.content, content_type, sha_hdr


def _build_usage(telemetry: dict[str, Any] | None, latency_ms: int) -> AgentUsageMetrics:
    t = telemetry or {}
    return AgentUsageMetrics(
        modelCalls=int(t.get("model_calls", 0)),
        visionCalls=int(t.get("vision_calls", 0)),
        toolCalls=0,
        cacheHits=0,
        providerAttempts=int(t.get("provider_attempts", 0)),
        visionAttempts=int(t.get("vision_attempts", 0)),
        retryCount=int(t.get("retry_count", 0)),
        inputTokens=t.get("input_tokens"),
        outputTokens=t.get("output_tokens"),
        totalTokens=t.get("total_tokens"),
        tokensComplete=bool(t.get("tokens_complete", False)),
        latencyMs=max(0, latency_ms),
        estimatedCostUsd=None,
    )


@router.post("/extract", response_model=InbodyExtractHttpResponse)
async def extract_inbody_report(
    http_request: Request,
    request: InbodyExtractHttpRequest,
) -> InbodyExtractHttpResponse:
    clock = getattr(http_request.app.state, "inbody_clock_fn", None) or time.monotonic
    t0 = clock()

    def _elapsed_ms() -> int:
        return max(0, int((clock() - t0) * 1000))

    enabled = getattr(http_request.app.state, "inbody_extract_enabled", settings.ai_inbody_extract_enabled)
    if not enabled:
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_FEATURE_DISABLED",
            errorMessage="InBody extraction is disabled.",
            usage=_build_usage(None, _elapsed_ms()),
        )

    if (request.remainingModelCalls is not None and request.remainingModelCalls <= 0) or (
        request.remainingVisionCalls is not None and request.remainingVisionCalls <= 0
    ):
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_BUDGET_EXCEEDED",
            errorMessage="Model/Vision call budget exhausted before InBody extraction.",
            usage=_build_usage(None, _elapsed_ms()),
        )

    deadline_s = (
        max(0.0, request.remainingDeadlineMs / 1000.0)
        if request.remainingDeadlineMs is not None
        else float(settings.inbody_vision_timeout_seconds)
    )
    deadline_monotonic = t0 + deadline_s
    if deadline_s <= 0.0:
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Remaining deadline exhausted before InBody extraction.",
            usage=_build_usage(None, _elapsed_ms()),
        )

    extractor: LlmInbodyVisionExtractor | None = getattr(
        http_request.app.state, "inbody_vision_extractor", None
    )
    if extractor is None:
        extractor = create_inbody_vision_extractor_from_settings(settings)

    limiter: ExerciseImageInferenceLimiter | None = getattr(
        http_request.app.state, "exercise_image_limiter", None
    )
    backend_transport = getattr(http_request.app.state, "inbody_backend_transport", None)

    try:
        image_bytes, content_type, sha_hdr = await _fetch_inbody_image_bytes(
            run_id=request.runId,
            actor_id=request.actorId,
            subject_id=request.subjectId,
            media_id=request.mediaId,
            timeout_s=min(10.0, deadline_s),
            transport=backend_transport,
        )
    except InbodyVisionError as exc:
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode=exc.code,
            errorMessage=exc.message,
            usage=_build_usage(exc.telemetry, _elapsed_ms()),
        )

    remaining_after_fetch = deadline_monotonic - clock()
    if remaining_after_fetch <= 0.0:
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="Remaining deadline exhausted during media fetch.",
            usage=_build_usage(None, _elapsed_ms()),
        )

    cancel_event = threading.Event()
    attempt_state: dict[str, Any] = {"attempts": 0, "lock": threading.Lock()}

    def _run_extract() -> dict[str, Any]:
        if cancel_event.is_set():
            raise InbodyVisionError(
                "CANCELLED",
                "InBody Vision operation was cancelled.",
                telemetry=None,
            )
        remaining_after_queue = deadline_monotonic - clock()
        if remaining_after_queue <= 0.0:
            raise InbodyVisionError(
                "WF_PROVIDER_TIMEOUT",
                "Remaining deadline exhausted before InBody Vision execution.",
                telemetry=None,
            )
        return extractor.extract_bytes(
            image_bytes,
            content_type=content_type,
            max_retries_override=request.remainingRetries,
            deadline_monotonic=deadline_monotonic,
            clock_fn=clock,
            cancel_event=cancel_event,
            attempt_state=attempt_state,
            max_completion_tokens_override=request.maxCompletionTokensBudget,
        )

    try:
        if limiter is not None:
            result = await limiter.run(
                _run_extract,
                queue_timeout=min(settings.exercise_image_queue_timeout_seconds, remaining_after_fetch),
                inference_timeout=remaining_after_fetch,
            )
        else:
            result = await asyncio.wait_for(
                asyncio.to_thread(_run_extract),
                timeout=remaining_after_fetch,
            )
    except asyncio.CancelledError:
        cancel_event.set()
        raise
    except ExerciseImageQueueTimeoutError as exc:
        cancel_event.set()
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage=str(exc),
            usage=_build_usage(None, _elapsed_ms()),
        )
    except (ExerciseImageQueueFullError, ExerciseImageLimiterClosedError) as exc:
        cancel_event.set()
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_BUDGET_EXCEEDED",
            errorMessage=str(exc),
            usage=_build_usage(None, _elapsed_ms()),
        )
    except TimeoutError:
        cancel_event.set()
        with attempt_state["lock"]:
            attempts_sent = int(attempt_state.get("attempts", 0))
        partial_telemetry = {
            "model_calls": 1 if attempts_sent > 0 else 0,
            "vision_calls": 1 if attempts_sent > 0 else 0,
            "provider_attempts": attempts_sent,
            "vision_attempts": attempts_sent,
            "retry_count": max(0, attempts_sent - 1),
            "input_tokens": None,
            "output_tokens": None,
            "total_tokens": None,
            "tokens_complete": False,
        }
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode="WF_PROVIDER_TIMEOUT",
            errorMessage="InBody Vision request timed out; any in-flight worker output will be discarded.",
            usage=_build_usage(partial_telemetry, _elapsed_ms()),
        )
    except InbodyVisionError as exc:
        cancel_event.set()
        mapped_code = "WF_PROVIDER_TIMEOUT" if exc.code == "TIMEOUT" else exc.code
        return InbodyExtractHttpResponse(
            status="OPERATIONAL_ERROR",
            errorCode=mapped_code,
            errorMessage=exc.message,
            usage=_build_usage(exc.telemetry, _elapsed_ms()),
        )

    norm = result.get("normalized") or {}
    raw_out = result.get("rawModelOutput") or {}
    return InbodyExtractHttpResponse(
        status=str(norm.get("status") or "OPERATIONAL_ERROR"),
        measuredAtRaw=raw_out.get("measuredAtRaw"),
        measuredAt=norm.get("measuredAt"),
        rawModelOutput=raw_out,
        normalized=norm,
        provider=str(result.get("provider", "")),
        model=str(result.get("model", "")),
        promptVersion=str(result.get("promptVersion", INBODY_PROMPT_VERSION)),
        schemaVersion=str(result.get("schemaVersion", INBODY_SCHEMA_VERSION)),
        imageSha256=sha_hdr or str(result.get("imageSha256", "")),
        usage=_build_usage(result.get("_telemetry"), _elapsed_ms()),
    )
