from __future__ import annotations

import asyncio
import json
from datetime import UTC, date, datetime
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.agent.loop import BoundedAgentRunner
from app.agent.model_adapter import OpenAiAgentModelAdapter
from app.agent.prompts import format_server_time_context
from app.agent.schemas import AgentRunBinding, AgentTurnRequest, ResolvedPeriod, TimeContext
from app.core.config import settings
from app.main import app


def _binding(*, time_context: TimeContext | None = None) -> AgentRunBinding:
    return AgentRunBinding(
        runId=uuid4(),
        correlationId=uuid4(),
        actorId=uuid4(),
        actorRole="STUDENT",
        subjectId=uuid4(),
        coachingMode="SELF_DIRECTED",
        allowedActions=["search_knowledge"],
        allowedSourceIds=["WHO_2020"],
        timeContext=time_context,
    )


def test_time_context_two_timezones_at_same_instant() -> None:
    instant = datetime(2026, 12, 7, 18, 0, 0, tzinfo=UTC)
    hcm = TimeContext(
        serverNow=instant,
        timezone="Asia/Ho_Chi_Minh",
        localToday=date(2026, 12, 8),
        weekStartsOn="MONDAY",
        frozenAt=instant,
    )
    nyc = TimeContext(
        serverNow=instant,
        timezone="America/New_York",
        localToday=date(2026, 12, 7),
        weekStartsOn="SUNDAY",
        frozenAt=instant,
    )
    assert hcm.localToday == date(2026, 12, 8)
    assert nyc.localToday == date(2026, 12, 7)


def test_time_context_rejects_invalid_timezone_and_inconsistent_fields() -> None:
    instant = datetime(2026, 12, 7, 16, 30, 0, tzinfo=UTC)

    with pytest.raises(ValidationError):
        TimeContext(
            serverNow=instant,
            timezone="Mars/Olympus",
            localToday=date(2026, 12, 7),
            frozenAt=instant,
        )

    with pytest.raises(ValidationError):
        TimeContext(
            serverNow=instant,
            timezone="Asia/Ho_Chi_Minh",
            localToday=date(2026, 12, 8),  # 16:30 UTC is 23:30 UTC+7 -> still 2026-12-07
            frozenAt=instant,
        )

    with pytest.raises(ValidationError):
        TimeContext(
            # Intentionally invalid: TimeContext must reject a naive instant.
            serverNow=datetime(2026, 12, 7, 16, 30, 0),
            timezone="Asia/Ho_Chi_Minh",
            localToday=date(2026, 12, 7),
            frozenAt=instant,
        )

    with pytest.raises(ValidationError):
        TimeContext(
            serverNow=instant,
            timezone="Asia/Ho_Chi_Minh",
            localToday=date(2026, 12, 7),
            frozenAt=datetime(2026, 12, 7, 16, 35, 0, tzinfo=UTC),
        )


def test_legacy_binding_without_time_context_still_runs() -> None:
    runner = BoundedAgentRunner()
    res = asyncio.run(runner.run(AgentTurnRequest(binding=_binding(), message="WHO 2020 adults")))
    assert res.runStatus in ("SUCCEEDED", "REJECTED_BY_VALIDATOR", "FAILED")
    assert "NOT_PROVIDED" in format_server_time_context(None)


def test_openai_adapter_injects_server_time_context(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "openai_api_key", settings.openai_api_key.__class__("test-key"))
    captured_messages: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_messages.extend(body["messages"])
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps({
                                "resultType": "INSUFFICIENT_DATA",
                                "answerBasis": "NONE",
                                "answer": "Chưa có dữ liệu.",
                                "clarificationQuestion": None,
                                "citedChunkKeys": [],
                                "limitations": [],
                                "missingData": [],
                            })
                        }
                    }
                ]
            },
        )

    instant = datetime(2026, 12, 7, 16, 30, 0, tzinfo=UTC)
    tc = TimeContext(
        serverNow=instant,
        timezone="Asia/Ho_Chi_Minh",
        localToday=date(2026, 12, 7),
        weekStartsOn="MONDAY",
        frozenAt=instant,
    )
    adapter = OpenAiAgentModelAdapter(transport=httpx.MockTransport(handler))
    req = AgentTurnRequest(binding=_binding(time_context=tc), message="Hôm nay là ngày nào?")
    asyncio.run(adapter.decide_next(req, [], 1))

    sys_msg = captured_messages[0]["content"]
    assert "SERVER_TIME_CONTEXT (AUTHORITATIVE): localToday=2026-12-07" in sys_msg
    assert "timezone=Asia/Ho_Chi_Minh" in sys_msg


def test_internal_agent_route_rejects_inconsistent_time_context() -> None:
    client = TestClient(app)
    payload = {
        "binding": {
            "runId": str(uuid4()),
            "correlationId": str(uuid4()),
            "actorId": str(uuid4()),
            "actorRole": "STUDENT",
            "allowedActions": ["search_knowledge"],
            "allowedSourceIds": ["WHO_2020"],
            "timeContext": {
                "serverNow": "2026-12-07T16:30:00Z",
                "timezone": "Asia/Ho_Chi_Minh",
                "localToday": "2026-12-08",
                "weekStartsOn": "MONDAY",
                "frozenAt": "2026-12-07T16:30:00Z",
            },
        },
        "message": "Lịch ngày mai",
    }
    resp = client.post(
        "/internal/v1/agent/turns",
        json=payload,
        headers={"X-Internal-Service-Key": settings.internal_service_key},
    )
    assert resp.status_code == 422


def test_resolved_period_validation_and_prompt_injection(monkeypatch: pytest.MonkeyPatch) -> None:
    rp = ResolvedPeriod(
        status="RESOLVED",
        startDate=date(2026, 12, 7),
        endExclusive=date(2026, 12, 17),
        inclusiveEndDate=date(2026, 12, 16),
        totalDays=10,
        containsPastDates=False,
        rawExpression="10 ngày từ 07/12/2026",
        resolutionRule="N_DAYS_FROM_EXPLICIT_DATE",
    )
    assert rp.totalDays == 10

    with pytest.raises(ValidationError):
        ResolvedPeriod(
            status="RESOLVED",
            startDate=date(2026, 12, 7),
            endExclusive=date(2026, 12, 17),
            inclusiveEndDate=date(2026, 12, 17),  # inconsistent
            totalDays=10,
            resolutionRule="N_DAYS_FROM_EXPLICIT_DATE",
        )

    monkeypatch.setattr(settings, "openai_api_key", settings.openai_api_key.__class__("test-key"))
    captured: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.extend(json.loads(request.content.decode("utf-8"))["messages"])
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps({
                                "resultType": "INSUFFICIENT_DATA",
                                "answerBasis": "NONE",
                                "answer": "Chưa có dữ liệu.",
                                "clarificationQuestion": None,
                                "citedChunkKeys": [],
                                "limitations": [],
                                "missingData": [],
                            })
                        }
                    }
                ]
            },
        )

    instant = datetime(2026, 12, 7, 16, 30, 0, tzinfo=UTC)
    tc = TimeContext(
        serverNow=instant,
        timezone="Asia/Ho_Chi_Minh",
        localToday=date(2026, 12, 7),
        weekStartsOn="MONDAY",
        frozenAt=instant,
    )
    binding = AgentRunBinding(
        runId=uuid4(),
        correlationId=uuid4(),
        actorId=uuid4(),
        actorRole="STUDENT",
        subjectId=uuid4(),
        allowedActions=["search_knowledge"],
        allowedSourceIds=["WHO_2020"],
        timeContext=tc,
        resolvedPeriod=rp,
    )
    adapter = OpenAiAgentModelAdapter(transport=httpx.MockTransport(handler))
    asyncio.run(adapter.decide_next(AgentTurnRequest(binding=binding, message="10 ngày từ 07/12/2026"), [], 1))
    assert "SERVER_RESOLVED_PERIOD (AUTHORITATIVE): startDate=2026-12-07, endExclusive=2026-12-17" in captured[0]["content"]
