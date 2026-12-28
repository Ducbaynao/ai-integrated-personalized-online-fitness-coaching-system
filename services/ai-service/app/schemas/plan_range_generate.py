from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class RequestedPeriodInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    startDate: str = Field(min_length=10, max_length=10)
    endExclusive: str = Field(min_length=10, max_length=10)
    inclusiveEndDate: str = Field(min_length=10, max_length=10)
    totalDays: int = Field(ge=1, le=90)


class PlanRangeCandidateItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidateKey: str = Field(min_length=1, max_length=40)
    exerciseName: str = Field(min_length=1, max_length=160)
    variationName: str | None = Field(default=None, max_length=160)
    difficulty: str | None = Field(default=None, max_length=40)
    requiredEquipment: list[str] = Field(default_factory=list)
    muscleGroups: list[str] = Field(default_factory=list)
    movementPattern: str | None = Field(default=None, max_length=80)


class ImageExerciseConstraint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    displayName: str = Field(min_length=1, max_length=160)
    source: Literal["CATALOG", "CUSTOM"]
    candidateKey: str | None = Field(default=None, max_length=40)
    required: bool = True


class PlanRangeBudgetInput(BaseModel):
    """Per-operation limits passed from Spring. maxCompletionTokensBudget caps output completion tokens only (not input+output)."""

    model_config = ConfigDict(extra="forbid")

    maxModelCalls: int = Field(default=1, ge=0, le=5)
    maxCompletionTokensBudget: int = Field(default=2500, ge=0, le=16000)
    remainingRetries: int = Field(default=1, ge=0, le=3)
    remainingDeadlineMs: int = Field(default=25000, ge=0, le=120000)


class PlanRangeGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    requestedPeriod: RequestedPeriodInput
    modelContext: dict[str, Any]
    candidates: list[PlanRangeCandidateItem] = Field(default_factory=list, max_length=40)
    imageConstraints: list[ImageExerciseConstraint] = Field(default_factory=list, max_length=10)
    budget: PlanRangeBudgetInput = Field(default_factory=PlanRangeBudgetInput)


class GeneratedExerciseItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sequenceNumber: int = Field(ge=1, le=30)
    candidateKey: str | None = Field(default=None, max_length=40)
    customDisplayName: str | None = Field(default=None, max_length=160)
    sets: int = Field(ge=1, le=20)
    kind: Literal["REPS", "DURATION"] = "REPS"
    count: int = Field(ge=1, le=3600)
    restSeconds: int = Field(default=60, ge=0, le=600)
    time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    load: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=300)


class GeneratedPlanDay(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(min_length=10, max_length=10)
    isRestDay: bool
    focus: str | None = Field(default=None, max_length=160)
    estimatedDurationMinutes: int | None = Field(default=None, ge=10, le=240)
    notes: str | None = Field(default=None, max_length=400)
    exercises: list[GeneratedExerciseItem] = Field(default_factory=list, max_length=20)


class OpenAiPlanRangeRawOutput(BaseModel):
    """Strict model payload contract; rejects extra authority/unknown keys."""

    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1)
    days: list[GeneratedPlanDay]
    reasoning: list[str] = Field(default_factory=list)
    usedData: list[str] = Field(default_factory=list)
    missingData: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class PlanRangeUsageMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    modelCalls: int = Field(default=0, ge=0)
    providerAttempts: int = Field(default=0, ge=0)
    retryCount: int = Field(default=0, ge=0)
    inputTokens: int | None = Field(default=None, ge=0)
    outputTokens: int | None = Field(default=None, ge=0)
    totalTokens: int | None = Field(default=None, ge=0)
    tokensComplete: bool = True


class PlanRangeGenerateResponse(BaseModel):
    reviewCode: str | None = Field(default=None, exclude_if=lambda v: v is None)
    model_config = ConfigDict(extra="forbid")

    status: Literal["GENERATED", "INSUFFICIENT_DATA", "PROVIDER_ERROR"]
    providerSource: Literal["SIMULATED", "OPENAI"]
    model: str | None = None
    promptVersion: str = "wf21-plan-range-v1"
    days: list[GeneratedPlanDay] = Field(default_factory=list)
    summary: str = Field(min_length=1)
    reasoning: list[str] = Field(default_factory=list)
    usedData: list[str] = Field(default_factory=list)
    missingData: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    errorCode: str | None = None
    errorMessage: str | None = None
    usage: PlanRangeUsageMetrics = Field(default_factory=PlanRangeUsageMetrics)
