"""Read-only plan patch proposals. Dates are supplied in Spring's student timezone."""

import datetime as dt
import os
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Slot = Literal["BREAKFAST", "LUNCH", "DINNER", "SNACK"]
Kind = Literal["ADD_TO_SESSION","CANCEL_SESSION","SKIP_WORKOUT", "SKIP_MEALS", "MOVE_WORKOUT", "MOVE_MEAL", "SCALE_PORTION", "MOVE_WORKOUT_DAY", "SWAP_WORKOUT_DAY", "ADD_SESSION", "ADD_EXERCISE", "REMOVE_EXERCISE", "UPDATE_EXERCISE"]


class EditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    message: str = Field(min_length=1, max_length=600)
    today: dt.date
    startDate: dt.date
    endExclusive: dt.date
    referenceDate: dt.date | None = None
    # Spring supplies actual session dates from the authorized draft. Never forward the
    # calendar to the language model, even when a different edit in this turn is uncertain.
    workoutDates: list[dt.date] = Field(default_factory=list, max_length=90, exclude=True)

    @field_validator("workoutDates", mode="before")
    @classmethod
    def session_dates(cls, values):
        if os.getenv("AI_AGENT_V6_ENABLED", "").strip().lower() != "true":
            raise ValueError("Session ordinals require V6")
        if not isinstance(values, list) or len(values) > 90:
            raise ValueError("Expected list of session dates")
        return [cls.iso_date(v) for v in values]

    @field_validator("today", "startDate", "endExclusive", "referenceDate", mode="before")
    @classmethod
    def iso_date(cls, value):
        if isinstance(value, str):
            parsed = dt.date.fromisoformat(value)
            if parsed.isoformat() != value:
                raise ValueError("Expected YYYY-MM-DD")
            return parsed
        return value

    @model_validator(mode="after")
    def valid_range(self) -> Self:
        if not 1 <= (self.endExclusive - self.startDate).days <= 90:
            raise ValueError("Invalid plan range")
        if len(set(self.workoutDates)) != len(self.workoutDates) or any(
            not self.startDate <= d < self.endExclusive for d in self.workoutDates
        ):
            raise ValueError("Invalid session dates")
        return self


class EditOperation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)
    kind: Kind
    date: dt.date
    time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    slot: Slot | None = None
    ingredient: str | None = Field(default=None, min_length=1, max_length=60)
    destination: dt.date | None = Field(default=None, exclude_if=lambda v: v is None)
    exercise: str | None = Field(default=None, min_length=2, max_length=60, exclude_if=lambda v: v is None)
    amount: int | None = Field(default=None, ge=1, le=60, exclude_if=lambda v: v is None)
    unit: Literal["REPS","DURATION"] | None = Field(default=None, exclude_if=lambda v: v is None)
    sets: int | None = Field(default=None, ge=1, le=5, exclude_if=lambda v: v is None)
    percent: int | None = Field(default=None, ge=-99, le=99)

    @model_validator(mode="after")
    def fields_for_kind(self) -> Self:
        if (self.destination is not None) != (self.kind in {"MOVE_WORKOUT_DAY","SWAP_WORKOUT_DAY"}):
            raise ValueError("Invalid day edit")
        exercise = self.kind.endswith("_EXERCISE") or self.kind in {"ADD_SESSION","ADD_TO_SESSION"}
        import os
        v28 = os.getenv("AI_AGENT_V28_ENABLED") == "true"
        dose = self.sets is not None or self.amount is not None
        if ((self.exercise is not None) != exercise or (self.amount is None) != (self.unit is None)
                or self.amount is not None and (not v28 or self.unit == "REPS" and self.amount > 20)
                or self.kind == "UPDATE_EXERCISE" and not dose
                or dose and self.kind != "UPDATE_EXERCISE" and (not v28 or self.kind not in {"ADD_SESSION","ADD_TO_SESSION","ADD_EXERCISE"})):
            raise ValueError("Invalid exercise change")
        if self.kind in {"CANCEL_SESSION","ADD_TO_SESSION"} and os.getenv("AI_AGENT_V35_ENABLED")!="true":
            raise ValueError("Session editing disabled")
        move = self.kind in {"ADD_TO_SESSION","CANCEL_SESSION","MOVE_MEAL","MOVE_WORKOUT"} or self.kind == "ADD_SESSION"
        scale = self.kind == "SCALE_PORTION"
        if (
            (self.time is not None) != move
            or (self.slot is not None) != (self.kind == "MOVE_MEAL" or scale)
            or (self.ingredient is not None) != scale
            or (self.percent is not None) != scale
            or self.percent == 0
        ):
            raise ValueError("Inconsistent edit fields")
        return self


class Swap(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    kind: Literal["REPLACE_FOOD", "REPLACE_EXERCISE"]
    date: dt.date
    source: str = Field(min_length=2, max_length=80)
    replacement: str = Field(min_length=2, max_length=80)
    slot: Slot | None = None
    quantity: int | None = Field(default=None, ge=1, le=9999)
    basis: Literal["GRAM", "MILLILITRE"] | None = None


class EditDecision(BaseModel):
    swap: Swap | None = Field(default=None, exclude_if=lambda v: v is None)
    action: Literal["PATCH", "ASK", "PASS"]
    operations: list[EditOperation] = Field(default_factory=list, max_length=8)
    question: str | None = None


class ShiftClaim(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    kind: Literal["MOVE_WORKOUT", "MOVE_MEAL"]
    dateQuote: str
    targetQuote: str
    timeQuote: str


class ShiftExtraction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    decision: Literal["PATCH", "ASK", "PASS"]
    operations: list[ShiftClaim]
