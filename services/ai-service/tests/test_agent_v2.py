"""Offline LangGraph tests. V1 CI may omit the optional graph dependencies."""

import hashlib
import os
import secrets
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.agent_v2.contracts import PlanEvent
from app.core.config import settings

pytest.importorskip("langgraph")
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.postgres import PostgresSaver

from app.agent_v2.graph import EventConflict, advance, build_graph
from app.api.routes.internal_agent_v2 import connect, router


def digest(n):
    return hashlib.sha256(str(n).encode()).hexdigest()


def event(n=1, **overrides):
    return PlanEvent.model_validate(
        {
            "threadId": digest("thread"),
            "eventId": digest(n),
            "source": "CHAT",
            "scope": "BOTH",
            "durationDays": 7,
            "missing": [],
            "goalKnown": True,
            "allergyKnown": True,
            "workoutReady": False,
            "mealsReady": False,
            "revision": 0,
            **overrides,
        }
    )


def test_combined_request_resumes_from_chat_ui_and_spring_results():
    saver = InMemorySaver()
    config = {"configurable": {"thread_id": event().threadId}}
    first = advance(saver, event(durationDays=None, goalKnown=False))
    assert first.action == "ASK_DURATION"
    assert build_graph(saver).get_state(config).interrupts
    missing = ["preferredSessionMinutes", "equipment"]
    goal = advance(saver, event(2, goalKnown=False, missing=missing))
    assert goal.action == "ASK_GOAL"
    assert "cả lịch tập và thực đơn" in goal.question
    assert goal.tasks.workout == goal.tasks.meals == "BLOCKED"
    prefs = advance(saver, event(3, missing=missing))
    assert prefs.action == "ASK_WORKOUT"
    assert "phút" in prefs.question and "dụng cụ" in prefs.question
    assert "tuần" not in prefs.question
    generate = advance(saver, event(4, source="UI", revision=1, allergyKnown=False))
    assert generate.action == "GENERATE_WORKOUT"
    assert generate.tasks.workout == "RUNNING"
    allergy = advance(saver, event(5, revision=2, workoutReady=True, allergyKnown=False))
    assert allergy.action == "ASK_ALLERGY"
    assert "Lịch tập đã sẵn sàng" in allergy.question
    assert allergy.tasks.workout == "READY"
    meals = advance(saver, event(6, revision=3, workoutReady=True))
    assert meals.action == "GENERATE_MEALS"
    assert meals.tasks.workout == "READY"
    done = advance(saver, event(7, revision=4, workoutReady=True, mealsReady=True))
    assert done.action == "COMPLETE"
    assert not build_graph(saver).get_state(config).next
    edit = advance(saver, event(8, source="UI", revision=5, mealsReady=True))
    assert edit.action == "GENERATE_WORKOUT"


def test_replay_and_thread_isolation():
    saver = InMemorySaver()
    request = event(revision=3)
    config = {"configurable": {"thread_id": request.threadId}}
    original = advance(saver, request)
    checkpoint = saver.get_tuple(config).config
    assert advance(saver, request) == original
    assert saver.get_tuple(config).config == checkpoint
    with pytest.raises(EventConflict):
        advance(saver, event(revision=3, workoutReady=True))
    with pytest.raises(EventConflict):
        advance(saver, event(2, revision=2))
    assert advance(saver, event(threadId=digest("other"), cancelled=True)).action == "CANCELLED"
    assert advance(saver, event(2, revision=3, workoutReady=True)).action == "GENERATE_MEALS"
    with pytest.raises(EventConflict):
        advance(saver, request)


def test_failed_meal_generation_waits_for_retry_and_preserves_ready_workout():
    saver = InMemorySaver()
    failed = advance(saver, event(workoutReady=True, failedTask="MEALS"))
    assert failed.action == "RETRY"
    assert failed.tasks.workout == "READY" and failed.tasks.meals == "FAILED"
    assert advance(saver, event(2, workoutReady=True)).action == "GENERATE_MEALS"
    cancelled = advance(saver, event(3, cancelled=True, workoutReady=True))
    assert cancelled.action == "CANCELLED"
    assert cancelled.tasks.workout == "READY" and cancelled.tasks.meals == "CANCELLED"


def test_single_scope_ignores_irrelevant_inputs():
    saver = InMemorySaver()
    workout = advance(saver, event(scope="WORKOUT", goalKnown=False, allergyKnown=False))
    assert workout.action == "GENERATE_WORKOUT" and workout.tasks.meals == "SKIPPED"
    meals = advance(saver, event(2, scope="MEALS", missing=["equipment"]))
    assert meals.action == "GENERATE_MEALS" and meals.tasks.workout == "SKIPPED"
    allergy = advance(saver, event(3, scope="MEALS", allergyKnown=False))
    assert allergy.question == "Bạn có dị ứng thực phẩm nào không?"


@pytest.mark.parametrize(
    "bad",
    [
        {"text": "private"},
        {"threadId": "user_123"},
        {"eventId": "chat"},
        {"missing": ["private"]},
        {"durationDays": 91},
        {"goalKnown": "true"},
        {"revision": -1},
        {"parallelReady": 1},
        {"reason": "private"},
        {"availableDays": -1},
        {"availableDays": 8},
        {"scope": "WORKOUT", "failedTask": "MEALS"},
        {"workoutReady": True, "failedTask": "BOTH"},
        {"mealsReady": True, "failedTask": "MEALS"},
    ],
)
def test_checkpoint_input_is_restricted(bad):
    with pytest.raises(ValidationError):
        event(**bad)


@pytest.mark.parametrize(
    ("inputs", "expected", "preserved"),
    [
        ({"parallelReady": False}, "GENERATE_WORKOUT", []),
        ({}, "GENERATE_BOTH", []),
        ({"scope": "WORKOUT"}, "GENERATE_WORKOUT", []),
        ({"scope": "MEALS"}, "GENERATE_MEALS", []),
        ({"goalKnown": False}, "ASK_GOAL", []),
        ({"durationDays": None, "goalKnown": False}, "ASK_DURATION", []),
        ({"durationDays": None, "reason": "INFEASIBLE_SCHEDULE"}, "ASK_DURATION", []),
        ({"reason": "INFEASIBLE_SCHEDULE", "availableDays": 0}, "ASK_SCHEDULE", []),
        ({"reason": "INFEASIBLE_SCHEDULE", "availableDays": 2}, "ASK_SCHEDULE", []),
        ({"reason": "INFEASIBLE_SCHEDULE", "goalKnown": False}, "ASK_SCHEDULE", []),
        ({"missing": ["preferredDaysPerWeek", "preferredSessionMinutes"]}, "ASK_WORKOUT", []),
        ({"allergyKnown": False}, "GENERATE_WORKOUT", []),
        ({"workoutReady": True, "allergyKnown": False}, "ASK_ALLERGY", ["WORKOUT"]),
        ({"workoutReady": True, "missing": ["equipment"]}, "GENERATE_MEALS", ["WORKOUT"]),
        ({"workoutReady": True, "goalKnown": False}, "ASK_GOAL", ["WORKOUT"]),
        ({"mealsReady": True, "missing": ["equipment"]}, "ASK_WORKOUT", ["MEALS"]),
        ({"mealsReady": True, "reason": "INFEASIBLE_SCHEDULE"}, "ASK_SCHEDULE", ["MEALS"]),
        (
            {"mealsReady": True, "goalKnown": False, "allergyKnown": False},
            "GENERATE_WORKOUT",
            ["MEALS"],
        ),
        ({"mealsReady": True, "workoutReady": True}, "COMPLETE", ["WORKOUT", "MEALS"]),
        ({"cancelled": True, "durationDays": None}, "CANCELLED", []),
        ({"cancelled": True, "workoutReady": True}, "CANCELLED", ["WORKOUT"]),
        ({"failedTask": "BOTH"}, "RETRY", []),
        ({"failedTask": "WORKOUT", "mealsReady": True}, "RETRY", ["MEALS"]),
        ({"failedTask": "MEALS", "workoutReady": True}, "RETRY", ["WORKOUT"]),
    ],
)
def test_supervisor_scenarios(inputs, expected, preserved):
    request = event(**{"parallelReady": True, "revision": 3, **inputs})
    result = advance(InMemorySaver(), request)
    assert result.action == expected
    assert (result.revision, result.eventId) == (request.revision, request.eventId)
    assert result.preserved == preserved
    assert result.dispatch == {
        "GENERATE_WORKOUT": ["WORKOUT"],
        "GENERATE_MEALS": ["MEALS"],
        "GENERATE_BOTH": ["WORKOUT", "MEALS"],
    }.get(expected, [])
    assert not set(result.dispatch).intersection(result.preserved)
    assert bool(result.question) == (expected.startswith("ASK_") or expected == "RETRY")
    if expected == "ASK_SCHEDULE":
        assert "tuần" in result.question
        if request.availableDays:
            assert f"{request.availableDays} ngày" in result.question


@pytest.mark.parametrize("source", ["CHAT", "UI"])
@pytest.mark.parametrize("failed,kept", [("MEALS", "WORKOUT"), ("WORKOUT", "MEALS")])
def test_parallel_generation_partial_failure_retry_edit_cancel(source, failed, kept):
    saver = InMemorySaver()
    common = {"source": source, "parallelReady": True}
    scheduled = advance(saver, event(reason="INFEASIBLE_SCHEDULE", availableDays=3, **common))
    assert scheduled.action == "ASK_SCHEDULE"
    dispatch = advance(saver, event(2, revision=1, **common))
    assert dispatch.dispatch == ["WORKOUT", "MEALS"]
    assert dispatch.tasks.workout == dispatch.tasks.meals == "RUNNING"
    ready = {kept.lower() + "Ready": True}
    failure = event(3, revision=1, failedTask=failed, **ready, **common)
    retry = advance(saver, failure)
    assert retry.action == "RETRY"
    assert retry.preserved == [kept] and retry.dispatch == []
    assert advance(saver, failure) == retry
    retried = advance(saver, event(4, revision=2, **ready, **common))
    assert retried.dispatch == [failed] and retried.preserved == [kept]
    done = advance(saver, event(5, revision=2, workoutReady=True, mealsReady=True, **common))
    assert done.action == "COMPLETE"
    edit = advance(saver, event(6, revision=3, **{failed.lower() + "Ready": True}, **common))
    assert edit.dispatch == [kept] and edit.preserved == [failed]
    cancel = event(7, revision=3, cancelled=True, **common)
    assert advance(saver, cancel).action == "CANCELLED"
    assert advance(saver, cancel).action == "CANCELLED"
    with pytest.raises(EventConflict):
        advance(saver, event(8, revision=4, workoutReady=True, mealsReady=True, **common))


def test_route_authentication_and_contract():
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    path = "/internal/v2/plans/next"
    assert client.post(path, json=event().model_dump()).status_code == 401
    assert (
        client.post(
            path, headers={"X-Internal-Service-Key": "wrong"}, json=event().model_dump()
        ).status_code
        == 403
    )
    assert (
        client.post(
            path,
            headers={"X-Internal-Service-Key": settings.internal_service_key},
            json={**event().model_dump(), "rawMessage": "not allowed"},
        ).status_code
        == 422
    )


@pytest.mark.skipif(not os.getenv("V2_TEST_DSN"), reason="Opt in with an isolated checkpoint DB")
def test_postgres_restart_and_concurrent_retries(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V2_CHECKPOINT_DSN", os.environ["V2_TEST_DSN"])
    thread = secrets.token_hex(32)
    path = "/internal/v2/plans/next"
    headers = {"X-Internal-Service-Key": settings.internal_service_key}

    def start():
        app = FastAPI()
        app.include_router(router)
        return TestClient(app, headers=headers)

    with start() as client:
        payload = event(threadId=thread, goalKnown=False).model_dump()
        assert client.post(path, json=payload).json()["action"] == "ASK_GOAL"
    try:
        with start() as client:
            payload = event(2, threadId=thread, source="UI", revision=1).model_dump()
            with ThreadPoolExecutor(max_workers=3) as pool:
                responses = list(pool.map(lambda _: client.post(path, json=payload), range(3)))
            assert all(r.json()["action"] == "GENERATE_WORKOUT" for r in responses)
            assert client.post(path, json=event(threadId=thread).model_dump()).status_code == 409
        with connect() as conn:
            config = {"configurable": {"thread_id": thread}}
            assert len(list(PostgresSaver(conn).list(config))) == 2
    finally:
        with connect() as conn:
            PostgresSaver(conn).delete_thread(thread)
