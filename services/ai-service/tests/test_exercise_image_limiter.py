from __future__ import annotations

import asyncio
import hashlib
import threading
from uuid import UUID, uuid4

import httpx
import pytest
from pydantic import SecretStr

from app.agent.loop import BoundedAgentRunner
from app.agent.model_adapter import OpenAiAgentModelAdapter, SimulatedAgentModelAdapter
from app.agent.schemas import AgentRunBinding, AgentTurnRequest
from app.agent.tools import ToolGateway
from app.core.config import settings
from app.services.exercise_image_adapter import ExerciseImageAdapterError
from app.services.exercise_image_limiter import (
    ExerciseImageInferenceLimiter,
    ExerciseImageLimiterClosedError,
    ExerciseImageQueueFullError,
    ExerciseImageQueueTimeoutError,
    get_shared_image_limiter,
    shutdown_shared_image_limiter,
)


@pytest.fixture(autouse=True)
def _clean_shared_limiter():
    shutdown_shared_image_limiter(wait=True)
    yield
    shutdown_shared_image_limiter(wait=True)


def _binding(media_id: UUID) -> AgentRunBinding:
    return AgentRunBinding(
        runId=uuid4(),
        correlationId=uuid4(),
        actorId=UUID("11111111-1111-1111-1111-111111111111"),
        actorRole="STUDENT",
        subjectId=UUID("11111111-1111-1111-1111-111111111111"),
        allowedActions=["recognize_exercise_image"],
        allowedSourceIds=["WHO-PA-SB-2020"],
        attachedMediaId=media_id,
    )


def _ok_image_transport(image_bytes: bytes = b"pngbytes") -> httpx.MockTransport:
    sha = hashlib.sha256(image_bytes).hexdigest()

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"Content-Type": "image/png", "X-Media-Sha256": sha},
            content=image_bytes,
        )

    return httpx.MockTransport(handler)


class _ControlledFakeAdapter:
    """Thread-safe fake adapter with per-call enter/release events for deterministic testing."""

    is_loaded = True

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.active = 0
        self.max_active = 0
        self.started_count = 0
        self.completed_count = 0
        self.gates: list[tuple[threading.Event, threading.Event, Exception | None]] = []

    def enqueue_gate(self, *, error: Exception | None = None) -> tuple[threading.Event, threading.Event]:
        entered = threading.Event()
        release = threading.Event()
        with self._lock:
            self.gates.append((entered, release, error))
        return entered, release

    def predict_bytes(self, image_bytes: bytes, *, content_type: str = "image/jpeg") -> dict:
        entered: threading.Event | None = None
        release: threading.Event | None = None
        err: Exception | None = None
        with self._lock:
            idx = self.started_count
            self.started_count += 1
            self.active += 1
            self.max_active = max(self.max_active, self.active)
            if idx < len(self.gates):
                entered, release, err = self.gates[idx]
        try:
            if entered is not None:
                entered.set()
            if release is not None:
                assert release.wait(timeout=5.0), "test deadlock: gate release event was never set"
            if err is not None:
                raise err
            return {
                "provider": "openai_vision",
                "model": "gpt-4.1-mini-2025-04-14",
                "taxonomyVersion": "3class-llm-vision-v1",
                "imageSha256": hashlib.sha256(image_bytes).hexdigest(),
                "decision": "SUPPORTED",
                "predictedLabel": "plank",
                "observedExercise": "Prone forearm plank posture on mat.",
                "reasoningBrief": "Forearms on mat with straight body alignment.",
                "outOfScopeDetail": None,
                "askReason": None,
                "supportedClasses": ["plank", "push-up", "squat"],
            }
        finally:
            with self._lock:
                self.active -= 1
                self.completed_count += 1


@pytest.mark.anyio
async def test_slots_stay_held_after_timeout_and_cancel_across_tool_gateways(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "exercise_image_max_concurrency", 2)
    monkeypatch.setattr(settings, "exercise_image_max_queue_size", 1)
    monkeypatch.setattr(settings, "exercise_image_queue_timeout_seconds", 2.0)
    monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 0.04)

    adapter = _ControlledFakeAdapter()
    entered1, release1 = adapter.enqueue_gate()
    entered2, release2 = adapter.enqueue_gate()
    entered3, release3 = adapter.enqueue_gate()

    media_id = uuid4()
    binding = _binding(media_id)
    gw1 = ToolGateway(image_recognizer=adapter, http_transport=_ok_image_transport())
    gw2 = ToolGateway(image_recognizer=adapter, http_transport=_ok_image_transport())

    limiter = get_shared_image_limiter()
    assert limiter.max_concurrency == 2
    assert limiter.max_queue_size == 1

    try:
        # Request 1 times out on CPU inference while worker 1 keeps running
        req1 = asyncio.create_task(gw1.execute("recognize_exercise_image", {"mediaId": None}, binding))
        await asyncio.to_thread(entered1.wait, 2.0)

        # Request 2 is explicitly cancelled while worker 2 keeps running
        req2 = asyncio.create_task(gw2.execute("recognize_exercise_image", {"mediaId": None}, binding))
        await asyncio.to_thread(entered2.wait, 2.0)
        req2.cancel()

        obs1, _, _ = await req1
        assert obs1.status == "ERROR"
        assert "timed out" in obs1.summary

        with pytest.raises(asyncio.CancelledError):
            await req2

        # Both workers are still unfinished; slots MUST remain occupied
        assert adapter.started_count == 2
        assert adapter.active == 2
        assert limiter.active_workers == 2

        # Request 3 enters the single bounded queue slot (max_queue_size=1), does NOT start worker
        monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 2.0)
        req3 = asyncio.create_task(gw2.execute("recognize_exercise_image", {"mediaId": None}, binding))
        await asyncio.sleep(0)
        assert adapter.started_count == 2
        assert limiter.waiting_count == 1

        # Request 4 overflows bounded queue and is rejected immediately without waiting
        obs4, _, _ = await gw1.execute("recognize_exercise_image", {"mediaId": None}, binding)
        assert obs4.status == "ERROR"
        assert "queue is full" in obs4.summary
        assert adapter.started_count == 2
        assert adapter.max_active == 2

        # Releasing worker 1 frees one slot for queued req3
        release1.set()
        await asyncio.to_thread(entered3.wait, 2.0)
        assert adapter.started_count == 3
        assert adapter.max_active == 2

        # Release req3 and late-finishing worker 2
        release3.set()
        release2.set()
        obs3, _, _ = await req3
        assert obs3.status == "OK"
    finally:
        release1.set()
        release2.set()
        release3.set()

    # Wait briefly until worker 2's finally executes lease.release()
    for _ in range(50):
        if limiter.active_workers == 0:
            break
        await asyncio.sleep(0.01)

    assert limiter.active_workers == 0
    assert limiter.waiting_count == 0
    assert limiter.max_active_workers <= 2
    assert adapter.max_active <= 2


@pytest.mark.anyio
async def test_worker_exception_queue_cancel_submit_failure_and_double_release() -> None:
    limiter = ExerciseImageInferenceLimiter(max_concurrency=2, max_queue_size=2)
    adapter = _ControlledFakeAdapter()
    entered1, release1 = adapter.enqueue_gate(error=RuntimeError("boom-before-timeout"))
    entered2, release2 = adapter.enqueue_gate(error=ExerciseImageAdapterError("DECODE_ERROR", "bad"))

    try:
        # 1. Worker error before timeout releases slot cleanly
        release1.set()
        with pytest.raises(RuntimeError, match="boom-before-timeout"):
            await limiter.run(
                adapter.predict_bytes,
                b"img",
                queue_timeout=1.0,
                inference_timeout=1.0,
            )
        assert entered1.is_set()
        assert limiter.active_workers == 0

        # 2. Late worker error AFTER caller timeout holds slot until raise, then releases once
        req2 = asyncio.create_task(
            limiter.run(
                adapter.predict_bytes,
                b"img",
                queue_timeout=1.0,
                inference_timeout=0.04,
            )
        )
        await asyncio.to_thread(entered2.wait, 2.0)
        with pytest.raises(TimeoutError):
            await req2
        assert limiter.active_workers == 1

        release2.set()
        for _ in range(50):
            if limiter.active_workers == 0:
                break
            await asyncio.sleep(0.01)
        assert limiter.active_workers == 0

        # 3. Direct idempotency check: SlotLease.release() twice never corrupts _active_workers
        lease = await limiter._acquire_slot(queue_timeout=1.0)
        assert limiter.active_workers == 1
        lease.release()
        lease.release()
        assert limiter.active_workers == 0

        # 4. Cancellation while waiting in queue leaves queue clean and never leaks slots
        adapter_block = _ControlledFakeAdapter()
        e_a, r_a = adapter_block.enqueue_gate()
        e_b, r_b = adapter_block.enqueue_gate()
        t_a = asyncio.create_task(
            limiter.run(adapter_block.predict_bytes, b"a", queue_timeout=1.0, inference_timeout=2.0)
        )
        t_b = asyncio.create_task(
            limiter.run(adapter_block.predict_bytes, b"b", queue_timeout=1.0, inference_timeout=2.0)
        )
        await asyncio.to_thread(e_a.wait, 2.0)
        await asyncio.to_thread(e_b.wait, 2.0)

        t_wait = asyncio.create_task(
            limiter.run(adapter_block.predict_bytes, b"w", queue_timeout=1.0, inference_timeout=2.0)
        )
        await asyncio.sleep(0)
        assert limiter.waiting_count == 1
        t_wait.cancel()
        with pytest.raises(asyncio.CancelledError):
            await t_wait
        assert limiter.waiting_count == 0

        # Queue timeout while blocked
        with pytest.raises(ExerciseImageQueueTimeoutError):
            await limiter.run(
                adapter_block.predict_bytes,
                b"qto",
                queue_timeout=0.03,
                inference_timeout=2.0,
            )
        assert limiter.waiting_count == 0

        r_a.set()
        r_b.set()
        await asyncio.gather(t_a, t_b)
        assert limiter.active_workers == 0
        assert adapter_block.started_count == 2  # neither cancelled nor timed-out waiter ran
    finally:
        release1.set()
        release2.set()
        limiter.shutdown(wait=True)

    # 5. Executor submit failure cleans up acquired slot
    limiter2 = ExerciseImageInferenceLimiter(max_concurrency=1, max_queue_size=1)

    def _boom_submit(*_args, **_kwargs):
        raise RuntimeError("submit failed")

    limiter2._executor.submit = _boom_submit  # type: ignore[method-assign]
    with pytest.raises(ExerciseImageLimiterClosedError):
        await limiter2.run(lambda x: x, b"img", queue_timeout=1.0, inference_timeout=1.0)
    assert limiter2.active_workers == 0
    limiter2.shutdown(wait=True)


@pytest.mark.anyio
async def test_bounded_stress_never_exceeds_max_concurrency() -> None:
    limiter = ExerciseImageInferenceLimiter(max_concurrency=2, max_queue_size=20)
    adapter = _ControlledFakeAdapter()
    gates = [adapter.enqueue_gate() for _ in range(10)]
    results: list[str] = []

    async def _call(idx: int) -> None:
        try:
            await limiter.run(
                adapter.predict_bytes,
                f"img-{idx}".encode(),
                queue_timeout=5.0,
                inference_timeout=0.02 if idx % 3 == 0 else 5.0,
            )
            results.append("OK")
        except (TimeoutError, asyncio.CancelledError, ExerciseImageQueueFullError):
            results.append("ERR")

    try:
        tasks = [asyncio.create_task(_call(i)) for i in range(10)]
        for i, (entered, release) in enumerate(gates):
            if i % 3 == 0:
                await asyncio.sleep(0.03)
            else:
                await asyncio.to_thread(entered.wait, 2.0)
            release.set()
        await asyncio.gather(*tasks)
    finally:
        for _, release in gates:
            release.set()
        limiter.shutdown(wait=True)

    assert len(results) == 10
    assert adapter.max_active <= 2
    assert limiter.max_active_workers <= 2
    assert limiter.active_workers == 0
    assert limiter.waiting_count == 0


@pytest.mark.anyio
async def test_lifespan_initializes_and_shuts_down_shared_limiter(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from fastapi import FastAPI

    from app import main as app_main

    fake_adapter = _ControlledFakeAdapter()
    fake_adapter.load = lambda: None  # type: ignore[attr-defined]
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "exercise_image_max_concurrency", 2)
    monkeypatch.setattr(settings, "exercise_image_max_queue_size", 4)
    monkeypatch.setattr(
        app_main,
        "create_exercise_image_vision_recognizer_from_settings",
        lambda _settings: fake_adapter,
    )

    test_app = FastAPI()
    async with app_main.lifespan(test_app):
        limiter = test_app.state.exercise_image_limiter
        assert limiter is get_shared_image_limiter()
        assert limiter.max_concurrency == 2
        assert limiter.max_queue_size == 4
        assert not limiter.closed

    assert test_app.state.exercise_image_limiter is None
    assert limiter.closed


@pytest.mark.anyio
async def test_shutdown_fails_queued_waiters_cleanly() -> None:
    limiter = ExerciseImageInferenceLimiter(max_concurrency=1, max_queue_size=2)
    adapter = _ControlledFakeAdapter()
    entered, release = adapter.enqueue_gate()
    t1 = asyncio.create_task(
        limiter.run(adapter.predict_bytes, b"1", queue_timeout=2.0, inference_timeout=2.0)
    )
    await asyncio.to_thread(entered.wait, 2.0)

    t2 = asyncio.create_task(
        limiter.run(adapter.predict_bytes, b"2", queue_timeout=2.0, inference_timeout=2.0)
    )
    await asyncio.sleep(0)
    assert limiter.waiting_count == 1

    limiter.shutdown(wait=False)
    with pytest.raises(ExerciseImageLimiterClosedError):
        await t2

    release.set()
    await t1
    assert limiter.active_workers == 0
    assert limiter.waiting_count == 0


@pytest.mark.anyio
async def test_late_worker_completion_after_timeout_does_not_publish_succeeded_turn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "exercise_image_max_concurrency", 2)
    monkeypatch.setattr(settings, "exercise_image_max_queue_size", 2)
    monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 0.04)

    adapter = _ControlledFakeAdapter()
    entered, release = adapter.enqueue_gate()
    media_id = uuid4()
    binding = _binding(media_id)

    turn = {"n": 0}

    def llm_handler(_request: httpx.Request) -> httpx.Response:
        turn["n"] += 1
        if turn["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "tool_calls": [
                                    {
                                        "id": "call-img",
                                        "type": "function",
                                        "function": {
                                            "name": "recognize_exercise_image",
                                            "arguments": '{"mediaId": null}',
                                        },
                                    }
                                ],
                            }
                        }
                    ]
                },
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": '{"resultType":"NEED_MORE_INFO","answerBasis":"MISSING_DATA","answer":"Chưa kịp nhận diện ảnh do quá thời gian xử lý.","clarificationQuestion":"Bạn thử gửi lại ảnh nhé?","citedChunkKeys":[],"limitations":["exercise_image_cpu_timeout"],"missingData":["exercise_image_recognition"]}',
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(settings, "openai_api_key", SecretStr("fake-key"))
    gateway = ToolGateway(image_recognizer=adapter, http_transport=_ok_image_transport())
    runner = BoundedAgentRunner(
        model_adapter=OpenAiAgentModelAdapter(transport=httpx.MockTransport(llm_handler)),
        tool_gateway=gateway,
    )

    task = asyncio.create_task(
        runner.run(AgentTurnRequest(binding=binding, message="Đây là bài tập gì?"))
    )
    try:
        await asyncio.to_thread(entered.wait, 2.0)
        res = await task
        assert any(
            step.toolName == "recognize_exercise_image" and step.status == "ERROR"
            for step in res.steps
        )
        assert res.answerBasis != "EXERCISE_IMAGE_OBSERVED"
        assert "bench press" not in res.answer.lower()
        assert res.runStatus == "FAILED"
        assert res.resultType == "INSUFFICIENT_DATA"
        assert res.reasonCode == "TIMEOUT"
    finally:
        release.set()


@pytest.mark.anyio
async def test_queue_full_returns_failed_provider_error_not_no_relevant_evidence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    shutdown_shared_image_limiter(wait=True)
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "exercise_image_max_concurrency", 1)
    monkeypatch.setattr(settings, "exercise_image_max_queue_size", 0)
    monkeypatch.setattr(settings, "exercise_image_queue_timeout_seconds", 0.5)
    monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 2.0)

    adapter = _ControlledFakeAdapter()
    entered1, release1 = adapter.enqueue_gate()
    binding1 = _binding(uuid4())
    binding2 = _binding(uuid4())
    gateway = ToolGateway(image_recognizer=adapter, http_transport=_ok_image_transport())

    # Simulated adapter run hitting queue-full must classify as FAILED + PROVIDER_ERROR
    runner_sim = BoundedAgentRunner(model_adapter=SimulatedAgentModelAdapter(), tool_gateway=gateway)
    inflight = asyncio.create_task(
        gateway.execute("recognize_exercise_image", {"mediaId": None}, binding1)
    )
    try:
        await asyncio.to_thread(entered1.wait, 2.0)
        res_sim = await runner_sim.run(AgentTurnRequest(binding=binding2, message="Đây là bài tập gì?"))
        assert res_sim.runStatus == "FAILED"
        assert res_sim.resultType == "INSUFFICIENT_DATA"
        assert res_sim.reasonCode == "PROVIDER_ERROR"
        assert res_sim.reasonCode != "NO_RELEVANT_EVIDENCE"

        # OpenAiAgentModelAdapter returning INSUFFICIENT_DATA after queue-full must also normalize to PROVIDER_ERROR
        turn = {"n": 0}

        def llm_queue_handler(_request: httpx.Request) -> httpx.Response:
            turn["n"] += 1
            if turn["n"] == 1:
                return httpx.Response(
                    200,
                    json={
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "tool_calls": [
                                        {
                                            "id": "call-img",
                                            "type": "function",
                                            "function": {
                                                "name": "recognize_exercise_image",
                                                "arguments": '{"mediaId": null}',
                                            },
                                        }
                                    ],
                                }
                            }
                        ]
                    },
                )
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": (
                                    '{"resultType":"INSUFFICIENT_DATA","answerBasis":"NONE","answer":"",'
                                    '"clarificationQuestion":null,"citedChunkKeys":[],'
                                    '"limitations":["exercise_image_queue_full"],'
                                    '"missingData":["exercise_image_recognition"]}'
                                ),
                            }
                        }
                    ]
                },
            )

        monkeypatch.setattr(settings, "openai_api_key", SecretStr("fake-key"))
        runner_oa = BoundedAgentRunner(
            model_adapter=OpenAiAgentModelAdapter(transport=httpx.MockTransport(llm_queue_handler)),
            tool_gateway=gateway,
        )
        res_oa = await runner_oa.run(AgentTurnRequest(binding=binding2, message="Đây là bài tập gì?"))
        assert res_oa.runStatus == "FAILED"
        assert res_oa.resultType == "INSUFFICIENT_DATA"
        assert res_oa.reasonCode == "PROVIDER_ERROR"
    finally:
        release1.set()
        await inflight
        shutdown_shared_image_limiter(wait=True)
