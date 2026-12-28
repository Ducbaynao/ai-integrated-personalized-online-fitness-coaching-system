"""Mounted only in an opted-in V2 process with the optional dependencies."""

import os
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Response
from langgraph.checkpoint.postgres import PostgresSaver
from langsmith import tracing_context
from psycopg import Connection, Error
from psycopg.rows import dict_row
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.agent_v2.contracts import PlanDecision, PlanEvent
from app.agent_v2.contracts_v6 import DialogueDecision, DialogueRequest, Rendered, RenderRequest
from app.agent_v2.dialogue_v6 import dialogue, render
from app.agent_v2.edit_contracts import EditDecision, EditRequest
from app.agent_v2.edit_graph import edit
from app.agent_v2.graph import EventConflict, advance
from app.agent_v2.turn_contracts import TurnDecision, TurnRequest
from app.agent_v2.turn_graph import route_turn
from app.core.security import verify_internal_service_key


class CheckpointSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AI_AGENT_V2_")
    checkpoint_dsn: SecretStr


def connect():
    dsn = CheckpointSettings().checkpoint_dsn.get_secret_value().strip()
    if not dsn:
        raise RuntimeError("Missing V2 checkpoint DSN")
    return Connection.connect(
        dsn,
        connect_timeout=5,
        autocommit=True,
        prepare_threshold=0,
        row_factory=dict_row,
        options="-c statement_timeout=10000 -c lock_timeout=3000",
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        with connect() as conn:
            # The saver bootstraps its own dedicated database. Concurrent index
            # migrations require autocommit. Closing the connection releases the lock.
            conn.execute("SELECT pg_advisory_lock(721504, 2)")
            PostgresSaver(conn).setup()
    except (Error, ValueError, RuntimeError):
        raise RuntimeError("V2 checkpoint database setup failed") from None
    yield


router = APIRouter(
    prefix="/internal/v2",
    tags=["internal-agent-v2"],
    dependencies=[Depends(verify_internal_service_key)],
    lifespan=lifespan,
)


@router.post("/plans/next")
def next_action(request: PlanEvent) -> PlanDecision:
    try:
        with connect() as conn, conn.transaction(), tracing_context(enabled=False):
            # Serialize read/validate/resume across workers. Spring alone dispatches
            # tools after this short transaction has committed.
            conn.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (request.threadId,)
            )
            return advance(PostgresSaver(conn), request)
    except EventConflict:
        raise HTTPException(409, "Stale or conflicting plan event") from None
    except (Error, ValueError):
        raise HTTPException(503, "V2 checkpoint unavailable") from None


@router.post("/plans/edit")
async def propose_edit(
    request: EditRequest, response: Response, x_edit_allow_model: bool = Header(default=True)
) -> EditDecision:
    if os.getenv("AI_AGENT_V4_ENABLED", "").strip().lower() != "true":
        raise HTTPException(404, "Plan editor disabled")
    decision, usage = await edit(request, allow_model=x_edit_allow_model)
    response.headers["X-Edit-Model-Calls"] = str(usage.calls)
    if usage.input_tokens is not None and usage.output_tokens is not None:
        response.headers["X-Edit-Input-Tokens"] = str(usage.input_tokens)
        response.headers["X-Edit-Output-Tokens"] = str(usage.output_tokens)
    return decision


@router.post("/plans/turn")
async def interpret_turn(request: TurnRequest, response: Response) -> TurnDecision:
    if not all(
        os.getenv(f"AI_AGENT_V{version}_ENABLED", "").strip().lower() == "true"
        for version in (2, 4, 5)
    ):
        raise HTTPException(404, "Turn interpreter disabled")
    decision, usage = await route_turn(request)
    response.headers["X-Edit-Model-Calls"] = str(usage.calls)
    if usage.input_tokens is not None and usage.output_tokens is not None:
        response.headers["X-Edit-Input-Tokens"] = str(usage.input_tokens)
        response.headers["X-Edit-Output-Tokens"] = str(usage.output_tokens)
    return decision


def _dialogue_enabled():
    if not all(
        os.getenv(f"AI_AGENT_V{version}_ENABLED", "").strip().lower() == "true"
        for version in (2, 4, 5, 6)
    ):
        raise HTTPException(404, "Dialogue disabled")


@router.post("/dialogue/turn", dependencies=[Depends(_dialogue_enabled)])
async def dialogue_turn(request: DialogueRequest, response: Response) -> DialogueDecision:
    if os.getenv("AI_AGENT_V7_ENABLED", "").strip().lower() == "true":
        from app.agent_v2 import dialogue_v7

        if os.getenv("AI_AGENT_V8_ENABLED", "").strip().lower() == "true":
            from app.agent_v2.execution_v8 import Trace
            from app.agent_v2.planner_v14 import PlannerTrace

            trace = (
                PlannerTrace()
                if os.getenv("AI_AGENT_V14_ENABLED", "").lower() == "true"
                else Trace()
            )
            if isinstance(trace, PlannerTrace):
                from app.agent_v2.quality_v16 import enabled
                # Spring negotiates the V14 wire contract independently of planner implementation.
                response.headers["X-Plan-Version"] = "14"
                if enabled(trace):
                    from app.agent_v2 import (
                        memory_v18,
                        planner_v17,
                        reflection_v20,
                        reliability_v19,
                    )
                    response.headers["X-Agent-Revision"] = "20" if reflection_v20.enabled(trace) else "19" if reliability_v19.enabled(trace) else "18" if memory_v18.enabled(trace) else "17" if planner_v17.enabled(trace) else "16"
            decision, usage = await dialogue_v7.dialogue(request, usage=trace)
            response.headers["X-Plan-Mode"] = trace.mode
            response.headers["X-Plan-Model"] = trace.model
            if trace.failures:
                response.headers["X-Plan-Rejection"] = trace.failures[0]
        else:
            decision, usage = await dialogue_v7.dialogue(request)
        response.headers["X-Agent-Version"] = "7"
    else:
        decision, usage = await dialogue(request)
    response.headers["X-Edit-Model-Calls"] = str(usage.calls)
    if usage.input_tokens is not None and usage.output_tokens is not None:
        response.headers["X-Edit-Input-Tokens"] = str(usage.input_tokens)
        response.headers["X-Edit-Output-Tokens"] = str(usage.output_tokens)
    return decision


@router.post("/dialogue/render", dependencies=[Depends(_dialogue_enabled)])
async def render_dialogue(request: RenderRequest) -> Rendered:
    if os.getenv("AI_AGENT_V7_ENABLED", "").strip().lower() == "true":
        from app.agent_v2 import dialogue_v7

        return await dialogue_v7.render(request)
    return await render(request)
