from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class NutritionRequestedPeriodInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    startDate: str = Field(min_length=10, max_length=10)
    endExclusive: str = Field(min_length=10, max_length=10)
    inclusiveEndDate: str = Field(min_length=10, max_length=10)
    totalDays: int = Field(ge=1, le=90)


class FoodCandidatePortionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=100)
    gramsPerServing: float | None = None
    gramsPerMl: float | None = None


class FoodCandidateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    catalogKey: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    portions: list[FoodCandidatePortionInput] = Field(default_factory=list, max_length=20)


class NutritionMealPlanBudgetInput(BaseModel):
    """Per-operation limits passed from Spring. maxCompletionTokensBudget caps output completion tokens only."""

    model_config = ConfigDict(extra="forbid")

    maxModelCalls: int = Field(default=1, ge=0, le=5)
    maxCompletionTokensBudget: int = Field(default=2500, ge=0, le=16000)
    remainingRetries: int = Field(default=1, ge=0, le=3)
    remainingDeadlineMs: int = Field(default=25000, ge=0, le=120000)


class NutritionMealPlanProposeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    requestedPeriod: NutritionRequestedPeriodInput
    modelContext: dict[str, Any]
    foodCandidates: list[FoodCandidateInput] = Field(default_factory=list, max_length=100)
    budget: NutritionMealPlanBudgetInput = Field(default_factory=NutritionMealPlanBudgetInput)


class ProposedMealItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sequenceNumber: int = Field(ge=1, le=20)
    catalogKey: str | None = Field(default=None, max_length=40)
    foodNameQuery: str = Field(min_length=1, max_length=200)
    quantity: float = Field(gt=0, le=10000)
    aiKcalPer100g: int | None = Field(default=None, ge=0, le=900, strict=True)
    basis: Literal["GRAM", "SERVING", "MILLILITRE"] = "GRAM"
    portionLabel: str | None = Field(default=None, max_length=100)
    preparationState: Literal["RAW", "COOKED", "UNSPECIFIED"] = "UNSPECIFIED"
    notes: str | None = Field(default=None, max_length=300)


class ProposedMeal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mealSlot: Literal["BREAKFAST", "LUNCH", "DINNER", "SNACK"]
    title: str = Field(min_length=1, max_length=120)
    items: list[ProposedMealItem] = Field(default_factory=list, max_length=15)


class ProposedMealDay(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(min_length=10, max_length=10)
    dayType: Literal["TRAINING_DAY", "REST_DAY", "DEFAULT"] = "DEFAULT"
    meals: list[ProposedMeal] = Field(default_factory=list, max_length=8)
    notes: str | None = Field(default=None, max_length=300)


class OpenAiMealPlanRawOutput(BaseModel):
    """Strict model payload contract; rejects extra authority/unknown keys or LLM-fabricated target changes."""

    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1)
    days: list[ProposedMealDay]
    suggestions: list[str] = Field(default_factory=list)
    usedData: list[str] = Field(default_factory=list)
    missingData: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class NutritionMealPlanUsageMetrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    modelCalls: int = Field(default=0, ge=0)
    providerAttempts: int = Field(default=0, ge=0)
    retryCount: int = Field(default=0, ge=0)
    inputTokens: int | None = Field(default=None, ge=0)
    outputTokens: int | None = Field(default=None, ge=0)
    totalTokens: int | None = Field(default=None, ge=0)
    tokensComplete: bool = False


class NutritionMealPlanProposeResponse(BaseModel):
    reviewCode: str | None = Field(default=None, exclude_if=lambda v: v is None)
    model_config = ConfigDict(extra="forbid")

    status: Literal["PROPOSED", "INSUFFICIENT_DATA", "PROVIDER_ERROR"]
    providerSource: Literal["SIMULATED", "OPENAI"]
    model: str | None = None
    promptVersion: str = "wf26-meal-plan-v1"
    days: list[ProposedMealDay] = Field(default_factory=list)
    summary: str = Field(min_length=1)
    suggestions: list[str] = Field(default_factory=list)
    usedData: list[str] = Field(default_factory=list)
    missingData: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    errorCode: str | None = None
    errorMessage: str | None = None
    usage: NutritionMealPlanUsageMetrics = Field(default_factory=NutritionMealPlanUsageMetrics)
