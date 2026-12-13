from __future__ import annotations

import asyncio
import json
import re
import threading
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.exercise_image_limiter import ExerciseImageInferenceLimiter
from app.services.inbody_vision import (
    InbodyVisionError,
    LlmInbodyVisionExtractor,
)


def test_inbody_media_fetch_path_matches_spring_controller_contract() -> None:
    from app.api.routes.internal_inbody_extract import _fetch_inbody_image_bytes

    # Cross-service contract: do not let a mock silently accept a URL Spring does not expose.
    repo = Path(__file__).resolve().parents[3]
    controller = (repo / "services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/adapter/in/web/InternalAgentToolController.java").read_text(encoding="utf-8")
    prefix = re.search(r'@RequestMapping\("([^"]+)"\)', controller)
    method = re.search(r'@PostMapping\("([^"]+)"\)\s+public ResponseEntity<byte\[\]> inbodyImageBytes', controller)
    assert prefix is not None and method is not None
    expected_path = prefix.group(1) + method.group(1)
    actor_id, run_id, media_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    calls = []

    def backend(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        assert request.url.path == expected_path
        assert request.headers.get("X-Internal-Service-Key")
        binding = json.loads(request.content)
        assert binding["runId"] == str(run_id)
        assert binding["actorId"] == binding["subjectId"] == str(actor_id)
        assert binding["arguments"]["mediaId"] == str(media_id)
        return httpx.Response(200, content=b"synthetic-inbody-bytes", headers={
            "Content-Type": "image/png", "X-Media-Sha256": "a" * 64,
        })

    result = asyncio.run(_fetch_inbody_image_bytes(
        run_id=run_id, actor_id=actor_id, subject_id=actor_id, media_id=media_id,
        timeout_s=1.0, transport=httpx.MockTransport(backend),
    ))
    assert len(calls) == 1
    assert result == (b"synthetic-inbody-bytes", "image/png", "a" * 64)


def test_inbody_backend_callback_ignores_environment_proxy(monkeypatch) -> None:
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from app.api.routes.internal_inbody_extract import _fetch_inbody_image_bytes
    from app.core.config import settings

    calls = {"backend": 0, "proxy": 0}

    class Backend(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            calls["backend"] += 1
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("X-Media-Sha256", "a" * 64)
            self.end_headers()
            self.wfile.write(b"synthetic-image")

        def log_message(self, *_args):
            pass

    class Proxy(Backend):
        def do_POST(self):
            # Drain the control POST before closing so Windows can deliver the 400.
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            calls["proxy"] += 1
            self.send_response(400)
            self.end_headers()

    backend = ThreadingHTTPServer(("127.0.0.1", 0), Backend)
    proxy = ThreadingHTTPServer(("127.0.0.1", 0), Proxy)
    threads = [threading.Thread(target=server.serve_forever, daemon=True) for server in (backend, proxy)]
    for thread in threads:
        thread.start()
    proxy_url = f"http://127.0.0.1:{proxy.server_port}"
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.setenv(key, proxy_url)
    for key in ("NO_PROXY", "no_proxy"):
        monkeypatch.setenv(key, "")
    monkeypatch.setattr(settings, "backend_base_url", f"http://127.0.0.1:{backend.server_port}")
    try:
        # Reproduce the old behavior locally: the inherited proxy rejects the
        # callback before it reaches the backend.
        control = httpx.post(settings.backend_base_url, json={}, trust_env=True, timeout=2.0)
        assert control.status_code == 400
        assert calls == {"backend": 0, "proxy": 1}
        calls["proxy"] = 0
        actor = uuid.uuid4()
        result = asyncio.run(_fetch_inbody_image_bytes(
            run_id=uuid.uuid4(), actor_id=actor, subject_id=actor,
            media_id=uuid.uuid4(), timeout_s=2.0,
        ))
        assert result == (b"synthetic-image", "image/png", "a" * 64)
        assert calls == {"backend": 1, "proxy": 0}
    finally:
        for server in (backend, proxy):
            server.shutdown()
            server.server_close()
        for thread in threads:
            thread.join(timeout=2.0)


def _mock_openai_response(content_obj: dict, *, usage: dict | None = None) -> httpx.Response:
    body = {
        "id": "chatcmpl-inbody-1",
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": json.dumps(content_obj, ensure_ascii=False)},
                "finish_reason": "stop",
            }
        ],
    }
    if usage is not None:
        body["usage"] = usage
    return httpx.Response(200, json=body)


def test_simulated_inbody_extractor_returns_valid_normalized_output_with_zero_attempts() -> None:
    extractor = LlmInbodyVisionExtractor(provider="simulated")
    res = extractor.extract_bytes(b"\xff\xd8\xff\xe0fake-jpeg-bytes", content_type="image/jpeg")

    assert res["provider"] == "simulated_vision"
    assert res["normalized"]["status"] == "SUCCEEDED"
    assert res["normalized"]["measuredAt"] == "2026-12-06T09:15"
    assert res["normalized"]["extractedFields"]["weightKg"] == "72.4"
    assert res["_telemetry"]["provider_attempts"] == 0
    assert res["_telemetry"]["vision_attempts"] == 0


def test_openai_inbody_extractor_normalizes_valid_output_and_records_telemetry() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return _mock_openai_response(
            {
                "status": "SUCCEEDED",
                "measuredAtRaw": "2026-12-06 09:15",
                "fields": [
                    {"key": "measuredAt", "rawText": "2026-12-06 09:15", "rawUnit": ""},
                    {"key": "weightKg", "rawText": "72,4", "rawUnit": "kg"},
                    {"key": "skeletalMuscleKg", "rawText": "33,1", "rawUnit": "kg"},
                    {"key": "bodyFatPercent", "rawText": "0", "rawUnit": "%"},
                ],
                "history": [],
                "unreadableFields": [],
                "warnings": [],
            },
            usage={"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
        )

    extractor = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        transport=httpx.MockTransport(handler),
        sleep_fn=lambda _: None,
    )
    res = extractor.extract_bytes(b"fake-img", content_type="image/png")

    assert calls["count"] == 1
    assert res["normalized"]["status"] == "SUCCEEDED"
    assert res["normalized"]["extractedFields"]["bodyFatPercent"] == "0"
    assert res["_telemetry"]["model_calls"] == 1
    assert res["_telemetry"]["vision_calls"] == 1
    assert res["_telemetry"]["provider_attempts"] == 1
    assert res["_telemetry"]["vision_attempts"] == 1
    assert res["_telemetry"]["tokens_complete"] is True
    assert res["_telemetry"]["total_tokens"] == 200


def test_openai_inbody_extractor_retries_429_and_reports_attempts_on_timeout_and_invalid_schema() -> None:
    attempts = {"count": 0}

    def retry_then_ok(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        if attempts["count"] == 1:
            return httpx.Response(429, headers={"Retry-After": "0"})
        return _mock_openai_response(
            {
                "status": "NOT_INBODY_REPORT",
                "measuredAtRaw": None,
                "fields": [],
                "history": [],
                "unreadableFields": [],
                "warnings": [{"code": "NOT_INBODY", "fieldKey": None, "message": "Not InBody"}],
            },
            usage=None,
        )

    extractor = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        transport=httpx.MockTransport(retry_then_ok),
        sleep_fn=lambda _: None,
    )
    res = extractor.extract_bytes(b"fake-img")
    assert res["normalized"]["status"] == "NOT_INBODY_REPORT"
    assert res["_telemetry"]["provider_attempts"] == 2
    assert res["_telemetry"]["vision_attempts"] == 2
    assert res["_telemetry"]["retry_count"] == 1
    assert res["_telemetry"]["tokens_complete"] is False
    assert res["_telemetry"]["total_tokens"] is None

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out")

    timeout_ext = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        max_retries=1,
        transport=httpx.MockTransport(timeout_handler),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(InbodyVisionError) as exc_info:
        timeout_ext.extract_bytes(b"fake-img")
    assert exc_info.value.code == "TIMEOUT"
    assert exc_info.value.telemetry["provider_attempts"] == 2
    assert exc_info.value.telemetry["vision_attempts"] == 2


def test_internal_inbody_extract_route_guards_flag_budget_and_fetches_bytes() -> None:
    client = TestClient(app)
    payload = {
        "runId": str(uuid.uuid4()),
        "correlationId": str(uuid.uuid4()),
        "actorId": str(uuid.uuid4()),
        "subjectId": str(uuid.uuid4()),
        "mediaId": str(uuid.uuid4()),
        "remainingModelCalls": 5,
        "remainingVisionCalls": 1,
        "remainingRetries": 1,
        "remainingDeadlineMs": 10000,
    }

    # Unauthorized without internal key
    assert client.post("/internal/v1/workflows/inbody/extract", json=payload).status_code == 401

    headers = {"X-Internal-Service-Key": "dev-ai-internal-key-change-me"}

    # Feature disabled by default -> OPERATIONAL_ERROR WF_FEATURE_DISABLED, 0 attempts
    app.state.inbody_extract_enabled = False
    disabled_resp = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
    assert disabled_resp.status_code == 200
    assert disabled_resp.json()["status"] == "OPERATIONAL_ERROR"
    assert disabled_resp.json()["errorCode"] == "WF_FEATURE_DISABLED"
    assert disabled_resp.json()["usage"]["providerAttempts"] == 0

    # Budget exhausted -> WF_BUDGET_EXCEEDED
    app.state.inbody_extract_enabled = True
    zero_budget = dict(payload, remainingVisionCalls=0)
    budget_resp = client.post("/internal/v1/workflows/inbody/extract", json=zero_budget, headers=headers)
    assert budget_resp.status_code == 200
    assert budget_resp.json()["errorCode"] == "WF_BUDGET_EXCEEDED"
    assert budget_resp.json()["usage"]["providerAttempts"] == 0

    # Mock backend internal byte fetch + simulated extractor
    def backend_handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/internal/v1/agent/tools/inbody-image-bytes"
        return httpx.Response(
            200,
            content=b"\xff\xd8\xff\xe0inbody-bytes",
            headers={"Content-Type": "image/jpeg", "X-Media-Sha256": "b" * 64},
        )

    app.state.inbody_backend_transport = httpx.MockTransport(backend_handler)
    app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(provider="simulated")
    try:
        ok_resp = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
        assert ok_resp.status_code == 200
        body = ok_resp.json()
        assert body["status"] == "SUCCEEDED"
        assert body["measuredAt"] == "2026-12-06T09:15"
        assert body["imageSha256"] == "b" * 64
        assert body["normalized"]["extractedFields"]["skeletalMuscleKg"] == "33.1"
    finally:
        app.state.inbody_extract_enabled = False
        app.state.inbody_backend_transport = None
        app.state.inbody_vision_extractor = None


def test_inbody_extractor_enforces_total_deadline_across_retries_and_shrinks_timeout() -> None:
    now = {"t": 100.0}
    recorded_timeouts: list[float] = []
    attempts = {"count": 0}

    def fake_clock() -> float:
        return now["t"]

    def fake_sleep(seconds: float) -> None:
        now["t"] += seconds

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        timeout_ext = request.extensions.get("timeout", {})
        recorded_timeouts.append(float(timeout_ext.get("read", -1.0)))
        if attempts["count"] == 1:
            now["t"] += 2.0  # first attempt consumes 2.0s
            return httpx.Response(429, headers={"Retry-After": "1"})
        now["t"] += 1.0
        return _mock_openai_response(
            {
                "status": "SUCCEEDED",
                "measuredAtRaw": "2026-12-06 09:15",
                "fields": [{"key": "weightKg", "rawText": "70", "rawUnit": "kg"}],
                "history": [],
                "unreadableFields": [],
                "warnings": [],
            },
            usage={"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
        )

    extractor = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        timeout_seconds=10.0,
        max_retries=2,
        transport=httpx.MockTransport(handler),
        sleep_fn=fake_sleep,
        clock_fn=fake_clock,
    )
    res = extractor.extract_bytes(b"img", remaining_seconds=5.0)
    assert res["normalized"]["status"] == "SUCCEEDED"
    assert attempts["count"] == 2
    assert recorded_timeouts[0] == pytest.approx(5.0)
    # 5.0 - 2.0 (attempt 1) - 1.0 (sleep) = 2.0s remaining for retry
    assert recorded_timeouts[1] == pytest.approx(2.0)

    # Now exhaust deadline during 429/backoff -> no retry sent!
    now["t"] = 200.0
    attempts_exhausted = {"count": 0}

    def exhaust_handler(request: httpx.Request) -> httpx.Response:
        attempts_exhausted["count"] += 1
        now["t"] += 1.5
        return httpx.Response(503)

    extractor_exhausted = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        timeout_seconds=10.0,
        max_retries=2,
        base_backoff_seconds=1.0,
        transport=httpx.MockTransport(exhaust_handler),
        sleep_fn=fake_sleep,
        clock_fn=fake_clock,
    )
    with pytest.raises(InbodyVisionError) as exc_info:
        extractor_exhausted.extract_bytes(b"img", remaining_seconds=2.0)
    assert exc_info.value.code == "TIMEOUT"
    assert attempts_exhausted["count"] == 1
    assert exc_info.value.telemetry["provider_attempts"] == 1
    assert exc_info.value.telemetry["tokens_complete"] is False
    assert exc_info.value.telemetry["total_tokens"] is None


def test_inbody_extractor_does_not_clamp_zero_or_tiny_deadline_and_respects_cancel_event() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(500)

    ext = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        max_retries=2,
        transport=httpx.MockTransport(handler),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(InbodyVisionError) as exc0:
        ext.extract_bytes(b"img", remaining_seconds=0.0)
    assert exc0.value.code == "TIMEOUT"
    assert calls["count"] == 0

    cancel_ev = threading.Event()
    attempt_state: dict = {}

    def cancel_after_first(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        cancel_ev.set()
        return httpx.Response(503)

    ext2 = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        max_retries=2,
        transport=httpx.MockTransport(cancel_after_first),
        sleep_fn=lambda _: None,
    )
    with pytest.raises(InbodyVisionError) as exc_cancel:
        ext2.extract_bytes(b"img", remaining_seconds=5.0, cancel_event=cancel_ev, attempt_state=attempt_state)
    assert exc_cancel.value.code == "CANCELLED"
    assert calls["count"] == 1
    assert attempt_state["attempts"] == 1


def test_internal_inbody_route_handles_media_fetch_timeout_network_error_and_deadline_exhaustion() -> None:
    client = TestClient(app)
    headers = {"X-Internal-Service-Key": "dev-ai-internal-key-change-me"}
    payload = {
        "runId": str(uuid.uuid4()),
        "correlationId": str(uuid.uuid4()),
        "actorId": str(uuid.uuid4()),
        "subjectId": str(uuid.uuid4()),
        "mediaId": str(uuid.uuid4()),
        "remainingModelCalls": 5,
        "remainingVisionCalls": 1,
        "remainingRetries": 1,
        "remainingDeadlineMs": 500,
    }

    vision_calls = {"count": 0}

    def vision_handler(request: httpx.Request) -> httpx.Response:
        vision_calls["count"] += 1
        return httpx.Response(500)

    app.state.inbody_extract_enabled = True
    app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        transport=httpx.MockTransport(vision_handler),
        sleep_fn=lambda _: None,
    )

    try:
        # 1. Media fetch timeout -> structured OPERATIONAL_ERROR, 0 vision calls
        def media_timeout(request: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("media timed out")

        app.state.inbody_backend_transport = httpx.MockTransport(media_timeout)
        r_timeout = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
        assert r_timeout.status_code == 200
        assert r_timeout.json()["status"] == "OPERATIONAL_ERROR"
        assert r_timeout.json()["errorCode"] == "WF_PROVIDER_TIMEOUT"
        assert r_timeout.json()["usage"]["providerAttempts"] == 0
        assert vision_calls["count"] == 0

        # 2. Media fetch network error -> structured OPERATIONAL_ERROR (not HTTP 500), 0 vision calls
        def media_net_err(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("connection refused")

        app.state.inbody_backend_transport = httpx.MockTransport(media_net_err)
        r_net = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
        assert r_net.status_code == 200
        assert r_net.json()["status"] == "OPERATIONAL_ERROR"
        assert r_net.json()["errorCode"] == "MEDIA_FETCH_FAILED"
        assert vision_calls["count"] == 0

        # 3. Media fetch consumes entire deadline -> 0 vision calls (no 0.05s clamp!)
        now = {"t": 10.0}
        app.state.inbody_clock_fn = lambda: now["t"]

        def slow_media(request: httpx.Request) -> httpx.Response:
            now["t"] += 0.6  # > 0.5s remainingDeadlineMs
            return httpx.Response(200, content=b"img", headers={"Content-Type": "image/jpeg", "X-Media-Sha256": "a" * 64})

        app.state.inbody_backend_transport = httpx.MockTransport(slow_media)
        r_exhausted = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
        assert r_exhausted.status_code == 200
        assert r_exhausted.json()["status"] == "OPERATIONAL_ERROR"
        assert r_exhausted.json()["errorCode"] == "WF_PROVIDER_TIMEOUT"
        assert r_exhausted.json()["usage"]["providerAttempts"] == 0
        assert vision_calls["count"] == 0

        # 4. Tiny deadline (10ms) is NOT clamped to 0.05s
        observed_read_timeouts: list[float] = []

        def record_timeout_vision(request: httpx.Request) -> httpx.Response:
            observed_read_timeouts.append(float(request.extensions["timeout"]["read"]))
            return _mock_openai_response(
                {
                    "status": "SUCCEEDED",
                    "measuredAtRaw": "2026-12-06 09:15",
                    "fields": [{"key": "weightKg", "rawText": "70", "rawUnit": "kg"}],
                    "history": [],
                    "unreadableFields": [],
                    "warnings": [],
                }
            )

        app.state.inbody_clock_fn = None
        app.state.inbody_backend_transport = httpx.MockTransport(
            lambda req: httpx.Response(200, content=b"img", headers={"Content-Type": "image/jpeg", "X-Media-Sha256": "a" * 64})
        )
        app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(
            provider="openai",
            api_key_getter=lambda: "sk-test",
            transport=httpx.MockTransport(record_timeout_vision),
            sleep_fn=lambda _: None,
        )
        tiny_payload = dict(payload, remainingDeadlineMs=10)
        r_tiny = client.post("/internal/v1/workflows/inbody/extract", json=tiny_payload, headers=headers)
        assert r_tiny.status_code == 200
        assert observed_read_timeouts and observed_read_timeouts[0] <= 0.015

        # 5. Queue wait timeout -> 0 vision calls, WF_PROVIDER_TIMEOUT
        blocker_started = threading.Event()
        release_blocker = threading.Event()
        limiter = ExerciseImageInferenceLimiter(max_concurrency=1, max_queue_size=2)
        app.state.exercise_image_limiter = limiter
        queued_vision_calls = {"count": 0}

        def count_vision(request: httpx.Request) -> httpx.Response:
            queued_vision_calls["count"] += 1
            return httpx.Response(500)

        app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(
            provider="openai",
            api_key_getter=lambda: "sk-test",
            transport=httpx.MockTransport(count_vision),
        )

        async def _queue_timeout_case() -> None:
            def occupy_slot() -> None:
                blocker_started.set()
                release_blocker.wait(timeout=2.0)

            holder = asyncio.create_task(limiter.run(occupy_slot, queue_timeout=2.0, inference_timeout=2.0))
            while not blocker_started.is_set():
                await asyncio.sleep(0.005)
            from starlette.requests import Request as StarletteRequest

            from app.api.routes.internal_inbody_extract import (
                InbodyExtractHttpRequest,
                extract_inbody_report,
            )

            http_req = StarletteRequest({"type": "http", "app": app, "headers": []})
            req_model = InbodyExtractHttpRequest(
                runId=uuid.uuid4(),
                correlationId=uuid.uuid4(),
                actorId=uuid.uuid4(),
                subjectId=uuid.uuid4(),
                mediaId=uuid.uuid4(),
                remainingModelCalls=5,
                remainingVisionCalls=1,
                remainingRetries=1,
                remainingDeadlineMs=30,
            )
            q_resp = await extract_inbody_report(http_req, req_model)
            assert q_resp.status == "OPERATIONAL_ERROR"
            assert q_resp.errorCode == "WF_PROVIDER_TIMEOUT"
            assert q_resp.usage.providerAttempts == 0
            assert queued_vision_calls["count"] == 0
            release_blocker.set()
            await holder

        try:
            asyncio.run(_queue_timeout_case())
        finally:
            release_blocker.set()
            limiter.shutdown(wait=True)
            app.state.exercise_image_limiter = None
    finally:
        app.state.inbody_extract_enabled = False
        app.state.inbody_backend_transport = None
        app.state.inbody_vision_extractor = None
        app.state.inbody_clock_fn = None


def test_internal_inbody_route_limiter_timeout_preserves_attempts_holds_slot_and_discards_late_worker() -> None:
    client = TestClient(app)
    headers = {"X-Internal-Service-Key": "dev-ai-internal-key-change-me"}
    payload = {
        "runId": str(uuid.uuid4()),
        "correlationId": str(uuid.uuid4()),
        "actorId": str(uuid.uuid4()),
        "subjectId": str(uuid.uuid4()),
        "mediaId": str(uuid.uuid4()),
        "remainingModelCalls": 5,
        "remainingVisionCalls": 1,
        "remainingRetries": 2,
        "remainingDeadlineMs": 80,
    }

    started = threading.Event()
    release_worker = threading.Event()
    vision_calls = {"count": 0}

    def slow_vision(request: httpx.Request) -> httpx.Response:
        vision_calls["count"] += 1
        started.set()
        release_worker.wait(timeout=2.0)
        return httpx.Response(503)  # transient error after timeout -> cancel_event must block retry!

    limiter = ExerciseImageInferenceLimiter(max_concurrency=1, max_queue_size=1)
    app.state.inbody_extract_enabled = True
    app.state.exercise_image_limiter = limiter
    app.state.inbody_backend_transport = httpx.MockTransport(
        lambda req: httpx.Response(200, content=b"img", headers={"Content-Type": "image/jpeg", "X-Media-Sha256": "a" * 64})
    )
    app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(
        provider="openai",
        api_key_getter=lambda: "sk-test",
        max_retries=2,
        transport=httpx.MockTransport(slow_vision),
        sleep_fn=lambda _: None,
    )

    try:
        resp = client.post("/internal/v1/workflows/inbody/extract", json=payload, headers=headers)
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "OPERATIONAL_ERROR"
        assert body["errorCode"] == "WF_PROVIDER_TIMEOUT"
        assert body["usage"]["providerAttempts"] == 1
        assert body["usage"]["visionAttempts"] == 1
        assert body["usage"]["tokensComplete"] is False
        assert body["usage"]["totalTokens"] is None
        # Slot must still be held while worker is blocked!
        assert started.is_set()
        assert limiter.active_workers == 1
        release_worker.set()
        # Give worker a moment to exit and verify no retry was sent
        for _ in range(50):
            if limiter.active_workers == 0:
                break
            threading.Event().wait(0.01)
        assert limiter.active_workers == 0
        assert vision_calls["count"] == 1
    finally:
        release_worker.set()
        limiter.shutdown(wait=True)
        app.state.inbody_extract_enabled = False
        app.state.exercise_image_limiter = None
        app.state.inbody_backend_transport = None
        app.state.inbody_vision_extractor = None


def test_internal_inbody_route_propagates_cancelled_error_and_signals_worker() -> None:
    from starlette.requests import Request as StarletteRequest

    from app.api.routes.internal_inbody_extract import (
        InbodyExtractHttpRequest,
        extract_inbody_report,
    )

    async def _run() -> None:
        started = threading.Event()
        release_worker = threading.Event()
        vision_calls = {"count": 0}

        def blocked_vision(request: httpx.Request) -> httpx.Response:
            vision_calls["count"] += 1
            started.set()
            release_worker.wait(timeout=2.0)
            return httpx.Response(503)

        limiter = ExerciseImageInferenceLimiter(max_concurrency=1, max_queue_size=1)
        app.state.inbody_extract_enabled = True
        app.state.exercise_image_limiter = limiter
        app.state.inbody_backend_transport = httpx.MockTransport(
            lambda req: httpx.Response(200, content=b"img", headers={"Content-Type": "image/jpeg", "X-Media-Sha256": "a" * 64})
        )
        app.state.inbody_vision_extractor = LlmInbodyVisionExtractor(
            provider="openai",
            api_key_getter=lambda: "sk-test",
            max_retries=2,
            transport=httpx.MockTransport(blocked_vision),
            sleep_fn=lambda _: None,
        )
        scope = {"type": "http", "app": app, "headers": []}
        http_req = StarletteRequest(scope)
        req_model = InbodyExtractHttpRequest(
            runId=uuid.uuid4(),
            correlationId=uuid.uuid4(),
            actorId=uuid.uuid4(),
            subjectId=uuid.uuid4(),
            mediaId=uuid.uuid4(),
            remainingModelCalls=5,
            remainingVisionCalls=1,
            remainingRetries=2,
            remainingDeadlineMs=5000,
        )
        try:
            task = asyncio.create_task(extract_inbody_report(http_req, req_model))
            while not started.is_set():
                await asyncio.sleep(0.005)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            release_worker.set()
            for _ in range(50):
                if limiter.active_workers == 0:
                    break
                await asyncio.sleep(0.01)
            assert vision_calls["count"] == 1
        finally:
            release_worker.set()
            limiter.shutdown(wait=True)
            app.state.inbody_extract_enabled = False
            app.state.exercise_image_limiter = None
            app.state.inbody_backend_transport = None
            app.state.inbody_vision_extractor = None

    asyncio.run(_run())
