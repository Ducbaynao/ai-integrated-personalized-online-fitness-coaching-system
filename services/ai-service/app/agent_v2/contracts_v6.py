"""Closed wire schema for V6 dialogue. No user ids, write commands or model-authored text."""

import datetime as dt
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.agent_v2.contracts import Scope
from app.agent_v2.edit_contracts import EditOperation, Swap
from app.agent_v2.turn_contracts import Context, FieldName

DialogueAction = Literal[
    "CREATE",
    "CONTINUE",
    "ADD",
    "EDIT",
    "UNDO",
    "RETRY",
    "SHOW",
    "CANCEL_PENDING",
    "REMEMBER",
    "FORGET",
    "BLOCK",
    "INFO",
    "ASK",
    "KNOWLEDGE",
    "EXERCISE",
    "INBODY",
    "ACCEPT",
    "REJECT",
    "CANCEL",
    "RESCHEDULE",
]
Days = Annotated[int, Field(ge=1, le=90)]
Text = Annotated[str, Field(min_length=1, max_length=600)]
Code = Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_]{0,95}$")]
Fields = Annotated[list[FieldName], Field(max_length=32)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class DialogueRequest(Strict):
    message: str = Field(min_length=1, max_length=4000)
    today: dt.date
    context: Context
    collecting: bool
    missing: Fields
    pendingScope: Scope | None
    canRemember: bool
    allowModel: bool
    role: Literal["STUDENT", "TRAINER"]
    media: Literal["NONE", "INBODY", "EXERCISE"]
    durationDays: Days | None
    memory: dict | None = Field(default=None, max_length=22)
    currentFrequency: int | None = Field(default=None, ge=1, le=7)
    startDate: dt.date | None

    @field_validator("today", "startDate", mode="before")
    @classmethod
    def iso_date(cls, value):
        if isinstance(value, str):
            parsed = dt.date.fromisoformat(value)
            if parsed.isoformat() != value:
                raise ValueError("Expected YYYY-MM-DD")
            return parsed
        return value

    @property
    def active(self):
        return self.context in {"WORKOUT", "MEALS", "BOTH"}

    @property
    def scope(self) -> Scope | None:
        return self.pendingScope or (self.context if self.active else None)


class DialogueDecision(Strict):
    action: DialogueAction
    scope: Scope | None = None
    durationDays: Days | None = None
    startDate: dt.date | None = None
    slots: dict = Field(default_factory=dict)
    operations: list[EditOperation] | None = Field(
        default=None, min_length=1, max_length=8, exclude_if=lambda v: v is None
    )
    swap: Swap | None = Field(default=None, exclude_if=lambda v: v is None)
    reply: Text | None = None

    @model_validator(mode="after")
    def verify_output(self) -> Self:
        if (self.operations or self.swap) and (
            self.action != "EDIT" or self.operations and self.swap
        ):
            raise ValueError("Invalid patch action")
        if self.action in ("ASK", "INFO", "BLOCK") and not self.reply:
            raise ValueError("Missing reply")
        if self.action in ("CREATE", "ADD", "REMEMBER", "FORGET") and self.scope is None:
            raise ValueError("Missing scope")
        if self.action not in ("CREATE", "CONTINUE", "ADD") and (
            self.durationDays or self.startDate
        ):
            raise ValueError("Unexpected calendar")
        if self.action=="ASK" and set(self.slots)=={"exerciseTask"}:
            return self
        if self.slots and self.action not in (
            "CREATE",
            "CONTINUE",
            "ADD",
            "REMEMBER",
            "RESCHEDULE",
        ):
            raise ValueError("Unexpected draft preferences")
        return self


class RenderRequest(Strict):
    audit: dict | None = Field(default=None, max_length=20)
    action: Code
    scope: Scope | None
    result: Code
    reason: Code
    missing: Fields
    days: Days | None
    workoutReady: bool
    mealsReady: bool
    combined: bool
    detail: str | None = Field(max_length=2000)


class Rendered(Strict):
    reply: Text
