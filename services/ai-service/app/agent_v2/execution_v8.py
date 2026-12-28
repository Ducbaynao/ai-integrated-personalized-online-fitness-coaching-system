"""Bounded planner contract. Worker names never become executable code or URLs."""

import re
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.agent_v2.draft import fold
from app.agent_v2.edit_graph import Usage

Worker = Literal["WORKOUT", "MEALS"]
INSTRUCTION = """
For CREATE, ADD or CONTINUE give a plan with one step per requested task.
Each step has worker, dependsOn and quote (literal span of current text supporting this task).
For a continuation you may inherit the active scope with quote="".
Only MEALS may depend on WORKOUT. Use that edge when workout must finish first.
For independent requests use empty dependencies. No duplicate or invented tasks.
For all other intents plan=[]. If the requested order is unsupported, ASK.
"""


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    worker: Worker
    dependsOn: list[Worker]
    quote: str


@dataclass
class Trace(Usage):
    mode: str = "LOCAL"
    failures: list[str] = field(default_factory=list)
    model: str = "NONE"


class PlanError(ValueError):
    pass


def check(q, args):
    if args.intent not in {"CREATE", "ADD", "CONTINUE"}:
        if args.plan:
            raise PlanError("UNEXPECTED_WORK")
        return "ROUTE"
    workers = {step.worker for step in args.plan}
    if len(workers) != len(args.plan) or len(set(args.tasks)) != len(args.tasks):
        raise PlanError("DUPLICATE_WORKER")
    if workers != set(args.tasks) or (not workers and args.intent != "CONTINUE"):
        raise PlanError("TASK_MISMATCH")
    if args.intent == "CONTINUE" and q.scope and q.scope != "BOTH" and workers - {q.scope}:
        raise PlanError("SCOPE_CHANGE")
    serial = False
    for step in args.plan:
        if step.dependsOn:
            if step.worker != "MEALS" or step.dependsOn != ["WORKOUT"] or "WORKOUT" not in workers:
                raise PlanError("BAD_DEPENDENCY")
            serial = True
        if not step.quote and args.intent == "CONTINUE" and q.scope in {"BOTH", step.worker}:
            continue
        if not step.quote.strip() or len(step.quote) > 240 or step.quote not in q.message:
            raise PlanError("QUOTE_MISMATCH")
    if args.intent == "CREATE" and q.context == "EMPTY":
        requirements = extract(q.message)
        if requirements.workers and requirements.workers != workers:
            raise PlanError("MISSING_WORKER" if workers < requirements.workers else "WRONG_WORKER")
        if requirements.days and args.durationDays and requirements.days != args.durationDays:
            raise PlanError("DURATION_MISMATCH")
    if len(workers) == 2:
        return "SERIAL" if serial else "INDEPENDENT"
    return next(iter(workers), "INHERIT")


@dataclass(frozen=True)
class Requirements:
    """Independent, high-specificity subset. Unknown fields remain unbound."""

    workers: frozenset[str]
    days: int | None


def extract(message):
    text = fold(message).strip(" .!?")
    duration = re.search(r"\b(?:trong |cho )?(\d{1,2}) (ngay|tuan)$", text)
    days = None
    if duration and not re.search(r"\b(moi|tuan|buoi|nghi|sau|truoc)\b", text[: duration.start()]):
        days = int(duration[1]) * (7 if duration[2] == "tuan" else 1)
        text = text[: duration.start()].strip()
    text = re.sub(r"^(?:tao|lap|len|soan|xep) (?:(?:cho|giup) (?:toi|minh|em) )?", "", text)
    domains = {"lich tap": "WORKOUT", "giao an": "WORKOUT", "thuc don": "MEALS", "lich an": "MEALS"}
    parts = re.split(r" (?:va|voi|cung) ", text.removeprefix("ca "))
    if not all(part in domains for part in parts):
        return Requirements(frozenset(), None)
    return Requirements(frozenset(domains[part] for part in parts), days)


def pre_dispatch(state):
    """Validate the effective decision after V7 has reconciled calendar and pending context."""
    request, decision, trace = state["query"], state["decision"], state["usage"]
    if request.context != "EMPTY" or decision.action not in {"CREATE", "CONTINUE", "ADD"}:
        return {}
    contract = extract(request.message)
    scope = {"WORKOUT", "MEALS"} if decision.scope == "BOTH" else {decision.scope}
    mismatch = contract.workers and scope != contract.workers
    if not mismatch and (contract.days is None or decision.durationDays == contract.days):
        return {}
    from app.agent_v2.contracts_v6 import DialogueDecision

    trace.mode = "REJECTED"
    trace.failures.append("SCOPE_CHANGE" if mismatch else "DURATION_MISMATCH")
    return {
        "decision": DialogueDecision(
            action="ASK",
            reply="Bạn xác nhận giúp mình cần lịch tập, thực đơn hay cả hai và trong bao nhiêu ngày?",
        )
    }
