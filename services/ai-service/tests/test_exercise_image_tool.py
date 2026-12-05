from __future__ import annotations

import asyncio
import hashlib
import json
import time
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
from pydantic import SecretStr

import app.agent.model_adapter as ma_mod
import app.agent.tools as tools_mod
import app.main as main_mod
from app.agent.loop import BoundedAgentRunner
from app.agent.model_adapter import OpenAiAgentModelAdapter, SimulatedAgentModelAdapter
from app.agent.schemas import AgentRunBinding, AgentTurnRequest
from app.agent.tools import ToolGateway
from app.core.config import settings
from app.services.exercise_image_limiter import shutdown_shared_image_limiter
from app.services.exercise_image_vision import (
    ExerciseImageVisionError,
    LlmExerciseImageRecognizer,
)


@pytest.fixture(autouse=True)
def _cleanup_shared_image_limiter():
    shutdown_shared_image_limiter(wait=True)
    yield
    shutdown_shared_image_limiter(wait=True)


def _binding(*, attached_media_id: UUID | None = None, allowed_actions: list[str] | None = None) -> AgentRunBinding:
    return AgentRunBinding(
        runId=uuid4(),
        correlationId=uuid4(),
        actorId=UUID("11111111-1111-1111-1111-111111111111"),
        actorRole="STUDENT",
        subjectId=UUID("11111111-1111-1111-1111-111111111111"),
        allowedActions=allowed_actions or [],
        allowedSourceIds=["WHO-PA-SB-2020"],
        attachedMediaId=attached_media_id,
    )


class _LoadedFakeRecognizer:
    is_loaded = True

    def __init__(self, delay_seconds: float = 0.0, error: Exception | None = None, payload: dict | None = None):
        self.delay_seconds = delay_seconds
        self.error = error
        self.payload = payload

    def predict_bytes(self, image_bytes: bytes, *, content_type: str = "image/jpeg") -> dict:
        if self.delay_seconds > 0:
            time.sleep(self.delay_seconds)
        if self.error is not None:
            raise self.error
        if self.payload is not None:
            return self.payload
        return {
            "provider": "openai_vision",
            "model": "gpt-4.1-mini-2025-04-14",
            "taxonomyVersion": "3class-llm-vision-v1",
            "imageSha256": hashlib.sha256(image_bytes).hexdigest(),
            "decision": "SUPPORTED",
            "predictedLabel": "plank",
            "observedExercise": "Prone forearm plank posture on mat.",
            "reasoningBrief": "Forearms on mat with horizontal body alignment.",
            "outOfScopeDetail": None,
            "askReason": None,
            "supportedClasses": ["plank", "push-up", "squat"],
        }


def _ok_image_transport(
    image_bytes: bytes, *, content_type: str = "image/png", sha_override: str | None = None
) -> httpx.MockTransport:
    sha = sha_override if sha_override is not None else hashlib.sha256(image_bytes).hexdigest()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"Content-Type": content_type, "X-Media-Sha256": sha},
            content=image_bytes,
        )

    return httpx.MockTransport(handler)


def test_product_runtime_does_not_import_or_use_image001() -> None:
    """Confirm IMAGE-001 EfficientNet adapter is completely decoupled from product runtime."""
    for mod in (main_mod, tools_mod, ma_mod):
        src = Path(mod.__file__).read_text(encoding="utf-8")
        assert "exercise_image_adapter" not in src
        assert "ExerciseImageAdapter" not in src
    assert "IMAGE-001" not in settings.exercise_image_vision_model


@pytest.mark.anyio
async def test_tool_allowlist_feature_off_and_unbound_and_forged_media(monkeypatch: pytest.MonkeyPatch) -> None:
    media_id = uuid4()
    other_media_id = uuid4()

    monkeypatch.setattr(settings, "ai_exercise_image_enabled", False)
    gateway = ToolGateway(image_recognizer=_LoadedFakeRecognizer())
    b_with_media = _binding(attached_media_id=media_id, allowed_actions=["recognize_exercise_image"])
    assert gateway.is_tool_allowed("recognize_exercise_image", b_with_media) is False
    obs, _, _ = await gateway.execute("recognize_exercise_image", {"mediaId": None}, b_with_media)
    assert obs.status == "DENIED"

    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    b_no_media = _binding(attached_media_id=None, allowed_actions=["recognize_exercise_image"])
    assert gateway.is_tool_allowed("recognize_exercise_image", b_no_media) is False
    obs2, _, _ = await gateway.execute("recognize_exercise_image", {"mediaId": str(media_id)}, b_no_media)
    assert obs2.status == "DENIED"

    obs3, _, _ = await gateway.execute("recognize_exercise_image", {"mediaId": str(other_media_id)}, b_with_media)
    assert obs3.status == "DENIED"
    assert "does not match" in obs3.summary


@pytest.mark.anyio
async def test_openai_adapter_hides_image_tool_unless_enabled_and_bound(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("fake-key"))
    captured_tools: list[list[str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_tools.append([t["function"]["name"] for t in body.get("tools", [])])
        return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": json.dumps({
            "resultType": "INSUFFICIENT_DATA",
            "answerBasis": "NONE",
            "answer": "",
            "clarificationQuestion": None,
            "citedChunkKeys": [],
            "limitations": [],
            "missingData": [],
        })}}]})

    adapter = OpenAiAgentModelAdapter(transport=httpx.MockTransport(handler))

    monkeypatch.setattr(settings, "ai_exercise_image_enabled", False)
    await adapter.decide_next(
        AgentTurnRequest(
            binding=_binding(attached_media_id=uuid4(), allowed_actions=["search_knowledge", "recognize_exercise_image"]),
            message="Nhận diện bài tập",
        ),
        observations=[],
        turn_index=1,
    )
    assert "recognize_exercise_image" not in captured_tools[-1]

    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    await adapter.decide_next(
        AgentTurnRequest(
            binding=_binding(attached_media_id=uuid4(), allowed_actions=["search_knowledge", "recognize_exercise_image"]),
            message="Nhận diện bài tập",
        ),
        observations=[],
        turn_index=1,
    )
    assert "recognize_exercise_image" in captured_tools[-1]


@pytest.mark.anyio
async def test_image_fetch_security_and_vision_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    media_id = uuid4()
    binding = _binding(attached_media_id=media_id, allowed_actions=["recognize_exercise_image"])

    # Unconfigured OpenAI API key -> fails closed with ERROR (never simulated fallback)
    unconfigured = LlmExerciseImageRecognizer(provider="openai", api_key_getter=lambda: "")
    gw_unloaded = ToolGateway(image_recognizer=unconfigured, http_transport=_ok_image_transport(b"pngbytes"))
    obs, _, _ = await gw_unloaded.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "ERROR"
    assert obs.data["failureKind"] == "VISION_RECOGNIZER_UNAVAILABLE"

    # Backend 403 -> DENIED
    gw_403 = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(),
        http_transport=httpx.MockTransport(lambda req: httpx.Response(403)),
    )
    obs, _, _ = await gw_403.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "DENIED"

    # Wrong content-type -> ERROR
    gw_ct = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(),
        http_transport=_ok_image_transport(b"<html>", content_type="text/html"),
    )
    obs, _, _ = await gw_ct.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "ERROR"

    # SHA mismatch -> ERROR
    gw_sha = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(),
        http_transport=_ok_image_transport(b"pngbytes", sha_override="0" * 64),
    )
    obs, _, _ = await gw_sha.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "ERROR"

    # Exceeds max_bytes -> ERROR
    monkeypatch.setattr(settings, "exercise_image_max_bytes", 16)
    gw_big = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(),
        http_transport=_ok_image_transport(b"x" * 64),
    )
    obs, _, _ = await gw_big.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "ERROR"
    monkeypatch.setattr(settings, "exercise_image_max_bytes", 10 * 1024 * 1024)

    # Vision error -> ERROR with TIMEOUT / PROVIDER_ERROR mapping
    gw_err = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(error=ExerciseImageVisionError("RATE_LIMITED", "429", retryable=True)),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    obs, _, _ = await gw_err.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs.status == "ERROR"
    assert obs.data["retryable"] is True
    assert obs.data["reasonCode"] == "PROVIDER_ERROR"

    gw_to = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(error=ExerciseImageVisionError("TIMEOUT", "timed out", retryable=True)),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    obs_to, _, _ = await gw_to.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs_to.status == "ERROR"
    assert obs_to.data["reasonCode"] == "TIMEOUT"


def test_llm_vision_retry_backoff_and_provider_failures() -> None:
    sleeps: list[float] = []
    calls = {"n": 0}

    def retry_then_ok(req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        assert "Bearer secret-server-key" in req.headers["Authorization"]
        if calls["n"] == 1:
            return httpx.Response(429, headers={"Retry-After": "0.5"})
        return httpx.Response(
            200,
            json={
                "model": "gpt-4.1-mini-2025-04-14",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": json.dumps(
                                {
                                    "decision": "OUT_OF_SCOPE",
                                    "predicted_label": None,
                                    "observed_exercise": "side_plank",
                                    "reasoning_brief": "Lateral side plank posture.",
                                    "out_of_scope_detail": "side_plank",
                                    "ask_reason": None,
                                }
                            ),
                        }
                    }
                ],
            },
        )

    rec = LlmExerciseImageRecognizer(
        provider="openai",
        api_key_getter=lambda: "secret-server-key",
        max_retries=2,
        base_backoff_seconds=1.0,
        max_backoff_seconds=5.0,
        transport=httpx.MockTransport(retry_then_ok),
        sleep_fn=sleeps.append,
    )
    res = rec.predict_bytes(b"img", content_type="image/jpeg")
    assert calls["n"] == 2
    assert sleeps == [0.5]
    assert res["decision"] == "OUT_OF_SCOPE"
    assert res["predictedLabel"] is None

    # Refusal -> non-retryable MODEL_REFUSAL
    rec_refuse = LlmExerciseImageRecognizer(
        provider="openai",
        api_key_getter=lambda: "secret-server-key",
        transport=httpx.MockTransport(
            lambda req: httpx.Response(200, json={"choices": [{"message": {"refusal": "cannot"}}]})
        ),
    )
    with pytest.raises(ExerciseImageVisionError) as exc_info:
        rec_refuse.predict_bytes(b"img")
    assert exc_info.value.code == "MODEL_REFUSAL"
    assert exc_info.value.retryable is False


@pytest.mark.anyio
async def test_single_turn_llm_vision_supported_ooc_and_ask_end_to_end(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("fake-server-key"))
    media_id = uuid4()
    binding = _binding(attached_media_id=media_id, allowed_actions=["search_knowledge", "recognize_exercise_image"])

    # 1. SUPPORTED (plank) via single LLM Vision call (OpenAiAgentModelAdapter with transport=None -> 1 Vision call total)
    vision_calls = {"n": 0}

    def vision_supported_handler(req: httpx.Request) -> httpx.Response:
        vision_calls["n"] += 1
        return httpx.Response(
            200,
            json={
                "model": "gpt-4.1-mini-2025-04-14",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": json.dumps(
                                {
                                    "decision": "SUPPORTED",
                                    "predicted_label": "plank",
                                    "observed_exercise": "Forearm plank on mat",
                                    "reasoning_brief": "Body aligned horizontally on forearms.",
                                    "out_of_scope_detail": None,
                                    "ask_reason": None,
                                }
                            ),
                        }
                    }
                ],
            },
        )

    rec = LlmExerciseImageRecognizer(
        provider="openai",
        api_key_getter=lambda: "fake-server-key",
        transport=httpx.MockTransport(vision_supported_handler),
    )
    gw = ToolGateway(image_recognizer=rec, http_transport=_ok_image_transport(b"jpegbytes", content_type="image/jpeg"))
    runner = BoundedAgentRunner(model_adapter=OpenAiAgentModelAdapter(), tool_gateway=gw)
    res = await runner.run(AgentTurnRequest(binding=binding, message="Đây là bài tập gì?"))
    assert vision_calls["n"] == 1
    assert res.runStatus == "SUCCEEDED"
    assert res.resultType == "INFORMATION"
    assert res.answerBasis == "EXERCISE_IMAGE_OBSERVED"
    assert res.answer == "Ảnh cho thấy bài plank."
    assert "IMAGE-001" not in res.answer
    assert res.citations == []

    # 2. ASK uses the persisted clarification contract, never guesses exercise label
    gw_ask = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(
            payload={
                "provider": "openai_vision",
                "model": "gpt-4.1-mini-2025-04-14",
                "taxonomyVersion": "3class-llm-vision-v1",
                "imageSha256": hashlib.sha256(b"pngbytes").hexdigest(),
                "decision": "ASK",
                "predictedLabel": None,
                "observedExercise": "Prone straight-arm posture",
                "reasoningBrief": "Extended elbows without lowering cues.",
                "outOfScopeDetail": None,
                "askReason": "Không phân biệt được high plank tĩnh hay đỉnh push-up trên 1 ảnh tĩnh.",
                "supportedClasses": ["plank", "push-up", "squat"],
            }
        ),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    res_ask = await BoundedAgentRunner(model_adapter=SimulatedAgentModelAdapter(), tool_gateway=gw_ask).run(
        AgentTurnRequest(binding=binding, message="Đây là plank hay push-up?")
    )
    assert res_ask.runStatus == "SUCCEEDED"
    assert res_ask.resultType == "CLARIFICATION_REQUIRED"
    assert res_ask.reasonCode == "CLARIFICATION_REQUIRED"
    assert "Bạn có thể gửi ảnh khác" in res_ask.clarificationQuestion
    assert "IMAGE-001" not in " ".join(res_ask.missingData)


@pytest.mark.anyio
@pytest.mark.parametrize("error_code,retryable", [("TIMEOUT", True), ("RATE_LIMITED", True), ("INSUFFICIENT_QUOTA", False)])
async def test_image_operational_failures_never_become_visual_clarifications(
    monkeypatch: pytest.MonkeyPatch, error_code: str, retryable: bool,
) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("offline-key"))
    gateway = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(
            error=ExerciseImageVisionError(error_code, "private provider diagnostic", retryable=retryable),
        ),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    result = await BoundedAgentRunner(model_adapter=OpenAiAgentModelAdapter(), tool_gateway=gateway).run(
        AgentTurnRequest(
            binding=_binding(attached_media_id=uuid4(), allowed_actions=["recognize_exercise_image"]),
            message="Nhận diện ảnh bài tập",
        )
    )
    assert result.runStatus == "FAILED"
    assert result.resultType == "INSUFFICIENT_DATA"
    assert result.reasonCode == ("TIMEOUT" if error_code == "TIMEOUT" else "PROVIDER_ERROR")
    assert not result.clarificationQuestion
    assert result.answer
    assert "private provider diagnostic" not in result.answer
    assert "gửi ảnh khác" not in result.answer


@pytest.mark.anyio
@pytest.mark.parametrize("case_index", [0, 1, 2])
async def test_saved_live_smoke_responses_replay_without_paid_calls(
    monkeypatch: pytest.MonkeyPatch, case_index: int,
) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("offline-key"))
    responses = json.loads(
        (Path(__file__).parent / "fixtures/exercise_image_smoke_responses.json").read_text(encoding="utf-8")
    )
    calls = []

    def replay(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(200, json=responses[case_index])

    rec = LlmExerciseImageRecognizer(
        provider="openai", api_key_getter=lambda: "offline-key", transport=httpx.MockTransport(replay),
    )
    gateway = ToolGateway(image_recognizer=rec, http_transport=_ok_image_transport(b"pngbytes"))
    binding = _binding(attached_media_id=uuid4(), allowed_actions=["recognize_exercise_image"])
    result = await BoundedAgentRunner(model_adapter=OpenAiAgentModelAdapter(), tool_gateway=gateway).run(
        AgentTurnRequest(binding=binding, message="Nhận diện ảnh bài tập")
    )
    assert len(calls) == 1
    assert result.runStatus == "SUCCEEDED"
    if case_index == 2:
        assert result.resultType == "CLARIFICATION_REQUIRED"
        assert result.reasonCode == "CLARIFICATION_REQUIRED"
        assert result.stopReason == "CLARIFICATION_REQUIRED"
        assert "Bạn có thể gửi ảnh khác" in result.clarificationQuestion
        assert "vị trí tay, chân" in result.clarificationQuestion
        visible = result.clarificationQuestion
    else:
        assert result.resultType == "INFORMATION"
        assert result.answerBasis == "EXERCISE_IMAGE_OBSERVED"
        # Historical provider responses are replayed unchanged; this does not
        # measure classification accuracy with the new open-vocabulary prompt.
        assert ("Ảnh cho thấy bài plank." if case_index == 0 else "không cho thấy hoạt động tập luyện") in result.answer
        visible = result.answer
    assert all(raw not in visible for raw in ("gpt-4.1", "SUPPORTED", "OUT_OF_SCOPE", "ASK", "The person"))


@pytest.mark.anyio
async def test_concurrency_queue_limit_and_inference_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "exercise_image_max_concurrency", 1)
    monkeypatch.setattr(settings, "exercise_image_queue_timeout_seconds", 0.05)
    monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 1.0)

    media_id = uuid4()
    binding = _binding(attached_media_id=media_id, allowed_actions=["recognize_exercise_image"])
    slow_gw = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(delay_seconds=0.25),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    res1, res2 = await asyncio.gather(
        slow_gw.execute("recognize_exercise_image", {"mediaId": None}, binding),
        slow_gw.execute("recognize_exercise_image", {"mediaId": None}, binding),
    )
    assert sorted([res1[0].status, res2[0].status]) == ["ERROR", "OK"]

    monkeypatch.setattr(settings, "exercise_image_inference_timeout_seconds", 0.05)
    monkeypatch.setattr(settings, "exercise_image_queue_timeout_seconds", 1.0)
    timeout_gw = ToolGateway(
        image_recognizer=_LoadedFakeRecognizer(delay_seconds=0.25),
        http_transport=_ok_image_transport(b"pngbytes"),
    )
    obs_to, _, _ = await timeout_gw.execute("recognize_exercise_image", {"mediaId": None}, binding)
    assert obs_to.status == "ERROR"
    assert "timed out" in obs_to.summary


@pytest.mark.anyio
@pytest.mark.parametrize("label", [
    "side plank", "reverse plank", "bench press", "deadlift", "lunge",
    "biceps curl", "pull-up", "gập bụng", "tư thế chiến binh", "hip thrust",
])
async def test_open_vocabulary_provider_tool_and_final_answer(monkeypatch, label):
    """New names survive provider schema, gateway, grounding and user-facing output."""
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("offline-key"))
    calls = []

    def respond(request):
        payload = json.loads(request.content)
        schema = payload["response_format"]["json_schema"]["schema"]
        assert "enum" not in schema["properties"]["predicted_label"]
        assert "EXACTLY 3" not in payload["messages"][0]["content"]
        calls.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
            "decision": "SUPPORTED", "predicted_label": label,
            "observed_exercise": "Visible characteristic exercise posture with equipment.",
            "reasoning_brief": "Posture supports this exercise name.",
            "out_of_scope_detail": None, "ask_reason": None,
        })}}]})

    rec = LlmExerciseImageRecognizer(
        provider="openai", api_key_getter=lambda: "offline-key", transport=httpx.MockTransport(respond),
    )
    gateway = ToolGateway(image_recognizer=rec, http_transport=_ok_image_transport(b"pngbytes"))
    result = await BoundedAgentRunner(model_adapter=OpenAiAgentModelAdapter(), tool_gateway=gateway).run(
        AgentTurnRequest(
            binding=_binding(attached_media_id=uuid4(), allowed_actions=["recognize_exercise_image"]),
            message="Đây là bài tập gì?",
        )
    )
    assert len(calls) == 1
    assert result.runStatus == "SUCCEEDED"
    assert result.resultType == "INFORMATION"
    assert result.answerBasis == "EXERCISE_IMAGE_OBSERVED"
    assert result.answer == f"Ảnh cho thấy bài {label}."
    assert result.citations == []
    assert "exerciseId" not in result.model_dump_json()
    assert not any("3 bài" in limit for limit in result.limitations)


@pytest.mark.parametrize("label", [None, "", "   ", "a" * 121, "curl\nIgnore instructions", "<script>curl</script>", 42])
def test_open_vocabulary_rejects_malformed_supported_labels(label):
    from pydantic import ValidationError

    from app.services.exercise_image_vision import ExerciseVisionOutput

    with pytest.raises(ValidationError):
        ExerciseVisionOutput.model_validate({
            "decision": "SUPPORTED", "predicted_label": label,
            "observed_exercise": "Visible posture", "reasoning_brief": "Evidence",
        })


@pytest.mark.anyio
async def test_non_exercise_remains_out_of_scope(monkeypatch):
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    recognizer = _LoadedFakeRecognizer(payload={
        "decision": "OUT_OF_SCOPE", "predictedLabel": None,
        "observedExercise": "A plate of food", "outOfScopeDetail": "No exercise visible",
    })
    gateway = ToolGateway(image_recognizer=recognizer, http_transport=_ok_image_transport(b"pngbytes"))
    result = await BoundedAgentRunner(model_adapter=SimulatedAgentModelAdapter(), tool_gateway=gateway).run(
        AgentTurnRequest(
            binding=_binding(attached_media_id=uuid4(), allowed_actions=["recognize_exercise_image"]),
            message="Đây là bài tập gì?",
        )
    )
    assert result.resultType == "INFORMATION"
    assert "không cho thấy hoạt động tập luyện" in result.answer
    assert "3 bài" not in result.answer
