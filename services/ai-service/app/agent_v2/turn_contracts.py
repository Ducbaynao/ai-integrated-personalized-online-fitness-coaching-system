"""V5 turn proposals carry no resource identifiers or executable commands."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.agent_v2.contracts import Scope, Task
from app.api.routes.internal_intent import PlanFact

Context = Literal["EMPTY", "PENDING", "WORKOUT", "MEALS", "BOTH", "MULTIPLE"]
Reason = Literal["OK", "SCOPE", "TARGET", "MEMORY", "COMPOUND", "UNAVAILABLE", "AMBIGUOUS"]
Action = Literal["CREATE", "CONTINUE", "ADD", "EDIT", "REMEMBER", "FORGET", "ASK", "PASS"]
FieldName = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_.-]{0,63}$")]


class TurnRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    message: str = Field(min_length=1, max_length=600)
    context: Context
    collecting: bool
    missing: list[FieldName] = Field(max_length=32)
    pendingScope: Scope | None
    canRemember: bool
    allowModel: bool


class Interpretation(BaseModel):
    """The model may propose draft routing, never memory or persistence."""

    model_config = ConfigDict(extra="forbid", strict=True)
    action: Literal["CREATE", "CONTINUE", "ADD", "EDIT", "ASK", "PASS"]
    scope: Scope | None
    evidence: str
    facts: list[PlanFact]


def ledger(scope: Scope | None) -> list[Task]:
    return [task for task in ("WORKOUT", "MEALS") if scope in (task, "BOTH")]


class TurnDecision(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: Action
    scope: Scope | None
    tasks: list[Task]
    facts: list[PlanFact]
    reason: Reason

    @model_validator(mode="after")
    def valid_decision(self) -> Self:
        if self.tasks != ledger(self.scope):
            raise ValueError("Inconsistent task ledger")
        if self.action in {"CREATE", "ADD", "REMEMBER", "FORGET"} and not self.scope:
            raise ValueError("Missing scope")
        if self.action in {"ASK", "PASS", "EDIT", "FORGET"} and self.facts:
            raise ValueError("Unexpected preferences")
        if self.action == "REMEMBER" and [f.field for f in self.facts] != ["sessions", "minutes"]:
            raise ValueError("Incomplete workout preferences")
        return self
