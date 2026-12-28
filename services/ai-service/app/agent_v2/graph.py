"""One side-effect-free decision per authenticated Spring snapshot."""

import os
from typing import NotRequired, TypedDict

from app.agent_v2 import working_v22

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, Send, interrupt

from app.agent_v2.contracts import Action, PlanDecision, PlanEvent, TaskStatus
from app.agent_v2.questions import question

# Bound replays at a single draft revision. A newer draft invalidates all prior events.
MAX_EVENTS_PER_REVISION = 128


class EventConflict(Exception):
    """Outdated revision, superseded event, or conflicting retry."""


class PlanState(TypedDict):
    # Only the latest Spring snapshot and this revision's replay keys are needed
    # to continue a plan. A fresh edit can invalidate either result independently.
    working: NotRequired[dict]
    event: dict
    seen: list[str]
    tasks: dict[str, TaskStatus]
    workout_blocked: bool
    meals_blocked: bool
    action: Action | None


def decompose(state: PlanState):
    event = state["event"]

    def status(task: str, ready: bool) -> TaskStatus:
        if event["scope"] not in ("BOTH", task):
            return "SKIPPED"
        if ready:
            return "READY"
        if event["cancelled"]:
            return "CANCELLED"
        if event["failedTask"] in (task, "BOTH"):
            return "FAILED"
        return "PENDING"

    tasks = {
        "workout": status("WORKOUT", event["workoutReady"]),
        "meals": status("MEALS", event["mealsReady"]),
    }
    return {"tasks": tasks, "action": None, "workout_blocked": False, "meals_blocked": False}


def route_tasks(state: PlanState):
    statuses = state["tasks"].values()
    if state["event"]["cancelled"] or "FAILED" in statuses or "PENDING" not in statuses:
        return "evaluate"
    return "shared_inputs"


def record_action(state, action, tasks=None):
    result = {"action": action}
    if tasks is not None:
        result["tasks"] = tasks
    if working_v22.enabled():
        result["working"] = working_v22.handoff(state, action, tasks or state["tasks"])
    return result


def evaluate(state: PlanState):
    if state["event"]["cancelled"]:
        return record_action(state, "CANCELLED")
    if "FAILED" in state["tasks"].values():
        return record_action(state, "RETRY")
    return record_action(state, "COMPLETE")


def shared_inputs(state: PlanState):
    event, tasks = state["event"], state["tasks"]
    if event["durationDays"] is None:
        action = "ASK_DURATION"
    elif tasks["workout"] == "PENDING" and event["reason"] == "INFEASIBLE_SCHEDULE":
        action = "ASK_SCHEDULE"
    elif tasks["meals"] == "PENDING" and not event["goalKnown"]:
        action = "ASK_GOAL"
    else:
        return {"action": None}
    blocked = {k: "BLOCKED" if v == "PENDING" else v for k, v in tasks.items()}
    return record_action(state, action, blocked)


def route_inputs(state: PlanState):
    if state["action"]:
        return "await_update"
    return ["workout", "meals"]


def route_pending(state: PlanState):
    if state["action"]:
        return "await_update"
    # Only pending branches receive readiness checks. No user text or identifiers.
    return [
        Send(
            task,
            {
                "tasks": state["tasks"],
                "event": {
                    "missing": state["event"]["missing"],
                    "allergyKnown": state["event"]["allergyKnown"],
                },
            },
        )
        for task, status in state["tasks"].items()
        if status == "PENDING"
    ]


def workout(state: PlanState):
    pending = state["tasks"]["workout"] == "PENDING"
    return {"workout_blocked": pending and bool(state["event"]["missing"])}


def meals(state: PlanState):
    pending = state["tasks"]["meals"] == "PENDING"
    return {"meals_blocked": pending and not state["event"]["allergyKnown"]}


def supervise(state: PlanState):
    """Join independent readiness checks. Only Spring can authorize tool execution."""
    tasks = state["tasks"].copy()
    if state["workout_blocked"]:
        tasks["workout"] = "BLOCKED"
    if state["meals_blocked"]:
        tasks["meals"] = "BLOCKED"
    if state["workout_blocked"]:
        action = "ASK_WORKOUT"
    elif tasks["workout"] == "PENDING":
        tasks["workout"] = "RUNNING"
        if state["event"]["parallelReady"] and tasks["meals"] == "PENDING":
            tasks["meals"] = "RUNNING"
            action = "GENERATE_BOTH"
        else:
            action = "GENERATE_WORKOUT"
    elif state["meals_blocked"]:
        action = "ASK_ALLERGY"
    else:
        tasks["meals"] = "RUNNING"
        action = "GENERATE_MEALS"
    return record_action(state, action, tasks)


def await_update(state: PlanState):
    # A text answer, UI edit or generation result always carries fresh Spring facts.
    event = interrupt(state["action"])
    seen = state["seen"] if event["revision"] == state["event"]["revision"] else []
    return {"event": event, "seen": [*seen, event["eventId"]]}


def build_graph(saver: BaseCheckpointSaver):
    graph = StateGraph(PlanState)
    for node in (decompose, shared_inputs, workout, meals, supervise, evaluate, await_update):
        graph.add_node(node)
    graph.add_edge(START, "decompose")
    graph.add_conditional_edges("decompose", route_tasks, ["evaluate", "shared_inputs"])
    if os.getenv("AI_AGENT_V14_ENABLED", "").lower() == "true":
        graph.add_conditional_edges(
            "shared_inputs", route_pending, ["workout", "meals", "await_update"]
        )
        for branch in ("workout", "meals"):
            graph.add_edge(branch, "supervise")
    else:
        graph.add_conditional_edges(
            "shared_inputs", route_inputs, ["workout", "meals", "await_update"]
        )
        graph.add_edge(["workout", "meals"], "supervise")
    graph.add_edge("supervise", "await_update")
    graph.add_conditional_edges(
        "evaluate",
        lambda state: "await_update" if state["action"] == "RETRY" else END,
        ["await_update", END],
    )
    graph.add_edge("await_update", "decompose")
    return graph.compile(checkpointer=saver)


def decision(state: PlanState) -> PlanDecision:
    action = state["action"]
    event, tasks = state["event"], state["tasks"]
    dispatch = [k.upper() for k,v in tasks.items() if v == "RUNNING"]
    ready = [k.upper() for k,v in tasks.items() if v == "READY"]
    if working_v22.enabled() and state.get("working"):
        memo = state["working"]
        # Never authorize a worker from a stale checkpoint.
        if (("actions" in memo and memo["actions"][-1:] != [action])
                or memo.get("dispatch") != dispatch or memo.get("ready") != ready or not memo.get("steps")
                or memo.get("key") != [event["revision"], event["scope"]]
                or memo["steps"][-1]["action"] != action or memo["steps"][-1]["tasks"] != tasks):
            raise EventConflict
    return PlanDecision(
        action=action,
        question=question(action, event),
        tasks=tasks,
        revision=event["revision"],
        eventId=event["eventId"],
        dispatch=dispatch,
        preserved=ready,
    )


def advance(saver: BaseCheckpointSaver, request: PlanEvent) -> PlanDecision:
    """Caller holds an exclusive lock for this thread through the final checkpoint."""
    config = {"configurable": {"thread_id": request.threadId}}
    graph = build_graph(saver)
    snapshot = graph.get_state(config)
    event = request.model_dump(exclude={"threadId"})
    previous = snapshot.values
    seen = []
    if previous:
        # Backfill optional fields for threads created before parallel dispatch.
        prior = PlanEvent.model_validate({"threadId": request.threadId, **previous["event"]})
        revision = prior.revision
        if request.revision < revision:
            raise EventConflict
        if request.revision == revision:
            if prior == request:
                return decision(previous)
            seen = previous["seen"]
            if request.eventId in seen or len(seen) >= MAX_EVENTS_PER_REVISION:
                raise EventConflict
        if prior.cancelled:
            # A delayed result must not reopen a cancelled plan cycle.
            raise EventConflict

    if snapshot.interrupts:
        update = Command(resume=event)
    else:
        update = {"event": event, "seen": [*seen, request.eventId]}
    state = graph.invoke(update, config=config, durability="exit")
    return decision(state)
