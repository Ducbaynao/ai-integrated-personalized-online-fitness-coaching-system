from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Digest = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Preference = Literal["preferredDaysPerWeek", "preferredSessionMinutes", "equipment", "limitations"]
Task = Literal["WORKOUT", "MEALS"]
Scope = Literal["WORKOUT", "MEALS", "BOTH"]
TaskStatus = Literal["SKIPPED", "PENDING", "READY", "BLOCKED", "RUNNING", "FAILED", "CANCELLED"]
Action = Literal[
    "ASK_DURATION",
    "ASK_SCHEDULE",
    "ASK_GOAL",
    "ASK_WORKOUT",
    "ASK_ALLERGY",
    "GENERATE_WORKOUT",
    "GENERATE_MEALS",
    "GENERATE_BOTH",
    "COMPLETE",
    "RETRY",
    "CANCELLED",
]


class PlanEvent(BaseModel):
    """Only opaque digests and allow-listed Spring signals may reach a checkpoint."""

    model_config = ConfigDict(extra="forbid", strict=True)

    threadId: Digest
    eventId: Digest
    source: Literal["CHAT", "UI"]
    scope: Scope
    durationDays: int | None = Field(ge=1, le=90)
    missing: list[Preference] = Field(max_length=3)
    goalKnown: bool
    allergyKnown: bool
    workoutReady: bool
    mealsReady: bool
    revision: int = Field(ge=0)
    failedTask: Scope | None = None
    cancelled: bool = False
    reason: Literal["INFEASIBLE_SCHEDULE"] | None = None
    availableDays: int | None = Field(default=None, ge=0, le=7)
    parallelReady: bool = False

    @model_validator(mode="after")
    def consistent_result(self) -> Self:
        if self.failedTask:
            if self.scope != "BOTH" and self.failedTask != self.scope:
                raise ValueError("Failed task outside scope")
            if (self.workoutReady and self.failedTask != "MEALS") or (
                self.mealsReady and self.failedTask != "WORKOUT"
            ):
                raise ValueError("A task cannot be both validated and failed")
        return self


class Tasks(BaseModel):
    workout: TaskStatus
    meals: TaskStatus


class PlanDecision(BaseModel):
    """Spring checks the event and revision before dispatching the listed tools."""

    action: Action
    question: str | None
    tasks: Tasks
    eventId: Digest
    revision: int
    dispatch: list[Task]
    preserved: list[Task]
