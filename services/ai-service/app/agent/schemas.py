from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.f01_schemas import CitationDto


def format_chunk_citation_key(document_code: str, version: str, section_index: int) -> str:
    """Canonical chunk citation key shared by ToolGateway observations and BoundedAgentRunner."""
    return f"{document_code}@{version}#{int(section_index)}"


class TimeContext(BaseModel):
    """Server-authoritative time snapshot supplied by Spring Boot."""

    model_config = ConfigDict(extra="forbid")

    serverNow: datetime
    timezone: str = Field(min_length=1, max_length=64)
    localToday: date
    weekStartsOn: Literal[
        "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"
    ] = "MONDAY"
    frozenAt: datetime

    @field_validator("timezone")
    @classmethod
    def _validate_timezone(cls, value: str) -> str:
        trimmed = value.strip()
        try:
            ZoneInfo(trimmed)
        except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
            raise ValueError(f"Invalid IANA timezone: {value}") from exc
        return trimmed

    @model_validator(mode="after")
    def _validate_consistency(self) -> TimeContext:
        if self.serverNow.tzinfo is None or self.frozenAt.tzinfo is None:
            raise ValueError("serverNow and frozenAt must be timezone-aware ISO-8601 datetimes")
        if self.frozenAt > self.serverNow:
            raise ValueError("frozenAt cannot be after serverNow")
        expected_local_today = self.frozenAt.astimezone(ZoneInfo(self.timezone)).date()
        if self.localToday != expected_local_today:
            raise ValueError(
                f"localToday ({self.localToday}) does not match frozenAt in timezone {self.timezone} ({expected_local_today})"
            )
        return self


class ResolvedPeriodClarificationOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    optionId: str
    label: str
    startDate: date | None = None
    endExclusive: date | None = None
    inclusiveEndDate: date | None = None
    totalDays: int = Field(ge=0)
    containsPastDates: bool = False


class ResolvedPeriod(BaseModel):
    """Deterministic date/period resolution supplied by Spring Boot (WF-06)."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["RESOLVED", "NEEDS_CLARIFICATION", "INVALID", "NO_DATE_EXPRESSION"]
    startDate: date | None = None
    endExclusive: date | None = None
    inclusiveEndDate: date | None = None
    totalDays: int | None = Field(default=None, ge=1)
    containsPastDates: bool = False
    rawExpression: str | None = None
    resolutionRule: str = Field(min_length=1)
    clarificationReason: str | None = None
    clarificationOptions: list[ResolvedPeriodClarificationOption] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_resolved_consistency(self) -> ResolvedPeriod:
        if self.status == "RESOLVED":
            if self.startDate is None or self.endExclusive is None or self.inclusiveEndDate is None or self.totalDays is None:
                raise ValueError("RESOLVED period requires startDate, endExclusive, inclusiveEndDate, and totalDays")
            if self.endExclusive <= self.startDate:
                raise ValueError("endExclusive must be after startDate")
            if self.inclusiveEndDate != self.endExclusive - timedelta(days=1):
                raise ValueError("inclusiveEndDate must equal endExclusive - 1 day")
            if self.totalDays != (self.endExclusive - self.startDate).days:
                raise ValueError("totalDays must match (endExclusive - startDate).days")
        return self


class RecognitionContextRef(BaseModel):
    """Structured exercise recognition summary passed from Spring to FastAPI for multi-turn context."""

    model_config = ConfigDict(extra="forbid")

    recognitionId: UUID
    mediaId: UUID | None = None
    decision: Literal["SUPPORTED", "ASK", "OUT_OF_SCOPE"]
    predictedLabel: str | None = None
    observedExercise: str | None = None


class AgentRunBinding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    runId: UUID
    correlationId: UUID
    actorId: UUID
    actorRole: Literal["STUDENT", "TRAINER", "ADMIN"]
    subjectId: UUID | None = None
    coachingMode: Literal["SELF_DIRECTED", "HUMAN_COACH"] | None = None
    allowedActions: list[str] = Field(default_factory=list)
    allowedSourceIds: list[str] = Field(default_factory=list)
    attachedMediaId: UUID | None = None
    timeContext: TimeContext | None = None
    resolvedPeriod: ResolvedPeriod | None = None
    recentRecognitions: list[RecognitionContextRef] = Field(default_factory=list, max_length=10)


class ConversationMessageDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AgentTurnRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    binding: AgentRunBinding
    message: str = Field(min_length=1, max_length=2000)
    language: str = "vi"
    conversationHistory: list[ConversationMessageDto] = Field(default_factory=list, max_length=20)
    maxModelTurns: int = Field(default=5, ge=1, le=8)
    maxToolCalls: int = Field(default=8, ge=1, le=12)
    maxSearchCalls: int = Field(default=2, ge=1, le=4)
    deadlineSeconds: float = Field(default=45.0, ge=1.0, le=90.0)
    remainingModelCalls: int | None = Field(default=None, ge=0, le=16)
    remainingVisionCalls: int | None = Field(default=None, ge=0, le=8)
    remainingRetries: int | None = Field(default=None, ge=0, le=5)
    remainingDeadlineMs: int | None = Field(default=None, ge=0, le=90000)
    maxCompletionTokensBudget: int | None = Field(default=None, ge=1, le=4096)


class ToolCallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    toolName: str = Field(min_length=1, max_length=64)
    arguments: dict[str, Any] = Field(default_factory=dict)


class ToolObservation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    toolName: str
    status: Literal["OK", "DENIED", "NOT_FOUND", "UNKNOWN_DATA", "ERROR", "REJECTED_REPEAT"]
    summary: str
    data: dict[str, Any] = Field(default_factory=dict)
    sourceRefs: list[str] = Field(default_factory=list)


class AgentStepTrace(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step: int
    action: Literal["MODEL_DECISION", "TOOL_CALL", "CLARIFICATION", "FINAL_ANSWER", "STOPPED"]
    toolName: str | None = None
    status: str
    durationMs: int = 0
    sourceRefs: list[str] = Field(default_factory=list)


class ProposedActionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposalType: Literal["F03_WORKOUT_ADJUSTMENT", "F05_WORKOUT_RESCHEDULE"]
    recommendationId: UUID | None = None
    status: str = "PENDING"
    summary: str
    payload: dict[str, Any] = Field(default_factory=dict)


class AgentUsageMetrics(BaseModel):
    """Per-turn bounded usage and attempt summary (WF-09). Missing token/cost values remain None."""

    model_config = ConfigDict(extra="forbid")

    modelCalls: int = Field(default=0, ge=0)
    visionCalls: int = Field(default=0, ge=0)
    toolCalls: int = Field(default=0, ge=0)
    cacheHits: int = Field(default=0, ge=0)
    providerAttempts: int = Field(default=0, ge=0)
    visionAttempts: int = Field(default=0, ge=0)
    retryCount: int = Field(default=0, ge=0)
    inputTokens: int | None = Field(default=None, ge=0)
    outputTokens: int | None = Field(default=None, ge=0)
    totalTokens: int | None = Field(default=None, ge=0)
    tokensComplete: bool = Field(default=False)
    latencyMs: int = Field(default=0, ge=0)
    estimatedCostUsd: float | None = Field(default=None, ge=0.0)


class ExerciseRecognitionOutput(BaseModel):
    """Structured exercise image recognition result returned to Spring for WF-10 persistence."""

    model_config = ConfigDict(extra="forbid")

    mediaId: UUID
    decision: Literal["SUPPORTED", "ASK", "OUT_OF_SCOPE"]
    predictedLabel: str | None = None
    observedExercise: str
    reasoningBrief: str = ""
    askReason: str | None = None
    outOfScopeDetail: str | None = None
    provider: str
    model: str
    promptVersion: str
    schemaVersion: str
    imageSha256: str = ""
    resultSource: Literal["PROVIDER", "SIMULATED"] = "PROVIDER"
    limitations: list[str] = Field(default_factory=list)


class AgentTurnResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    runId: UUID
    correlationId: UUID
    runStatus: Literal["SUCCEEDED", "FAILED", "REJECTED_BY_VALIDATOR", "CANCELLED"]
    resultType: Literal["INFORMATION", "CLARIFICATION_REQUIRED", "PROPOSAL_DRAFT", "INSUFFICIENT_DATA", "BLOCKED"]
    reasonCode: str = "NONE"
    answerBasis: Literal[
        "KNOWLEDGE_CITATIONS",
        "DOMAIN_DATA_OBSERVED",
        "EXERCISE_IMAGE_OBSERVED",
        "DATA_UNAVAILABLE_NOTICE",
        "NONE",
    ] = "NONE"
    answer: str = ""
    clarificationQuestion: str | None = None
    citations: list[CitationDto] = Field(default_factory=list)
    # Runner-owned IDs of chunks exposed as observations, never generated by the model.
    evidenceChunkIds: list[str] = Field(default_factory=list, max_length=40)
    limitations: list[str] = Field(default_factory=list)
    missingData: list[str] = Field(default_factory=list)
    proposalDraft: ProposedActionDraft | None = None
    recognition: ExerciseRecognitionOutput | None = None
    stopReason: str
    promptVersion: str
    model: str
    provider: str
    steps: list[AgentStepTrace] = Field(default_factory=list)
    usage: AgentUsageMetrics | None = None
