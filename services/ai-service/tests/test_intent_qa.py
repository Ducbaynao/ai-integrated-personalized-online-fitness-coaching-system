import asyncio
import json
import tempfile
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.routes import internal_intent as intent
from app.core.config import settings
from app.main import app

PATH = "/internal/v1/workflows/intent/classify"
KEY = "isolated-classifier-test"
QUESTION = "mình cần bạn giải nghĩa squat"


def configure(folder, set_value):
    values = {
        "environment": "qa",
        "internal_service_key": KEY,
        "semantic_classifier_provider": "openai",
        "semantic_qa_approved": True,
        "semantic_qa_model": "gpt-4o-mini-2024-07-18",
        "semantic_qa_ledger": str(folder / "quota.sqlite"),
        "semantic_qa_requests": 2,
        "semantic_qa_budget_micros": 4000,
        "semantic_qa_input_micros_per_million": 100,
        "semantic_qa_output_micros_per_million": 200,
        "openai_api_key": intent.settings.openai_api_key.__class__("synthetic-only"),
        "openai_api_url": intent.ENDPOINT,
        "openai_store": False,
        "openai_max_completion_tokens": 800,
        "openai_model": "gpt-4o-mini-2024-07-18",
    }
    for name, value in values.items():
        set_value(settings, name, value)


def fake(mode, calls):
    async def send(request):
        calls.append("provider")
        body = json.loads(request.content)
        assert str(request.url) == intent.ENDPOINT and "tools" not in body and not body["store"]
        assert body["response_format"]["json_schema"]["strict"]
        if mode in ("429", "503"):
            return httpx.Response(int(mode))
        if mode == "revoked":
            await gate.wait()
        if mode == "timeout":
            await asyncio.sleep(3)
        answer = {
            "intent": "READ",
            "scope": "PLAN",
            "domain": "BOTH",
            "slots": [],
            "confidence": 0.95,
            "evidence": body["messages"][1]["content"],
            "negated": False,
            "correction": False,
            "requiresClarification": False,
        }
        if mode == "unknown":
            answer.update(intent="UNKNOWN", requiresClarification=True)
        answer.update(
            {
                "low": {"confidence": 0.1},
                "id": {"draftId": "123"},
                "bad": {"evidence": "fake"},
                "write": {"intent": "UPDATE"},
                "slot": {"slots": ["1"]},
                "type": {"confidence": "1"},
            }.get(mode, {})
        )
        text = json.dumps(answer)
        text = {
            "syntax": "{",
            "extra": text + "!",
            "duplicate": '{"intent":"READ",' + text[1:],
        }.get(mode, text)
        result = {
            "model": body["model"],
            "usage": {"prompt_tokens": 90, "completion_tokens": 40},
            "choices": [{"finish_reason": "stop", "message": {"content": text}}],
        }
        if mode == "usage":
            del result["usage"]
        return httpx.Response(200, json=result)

    return intent.OpenAIIntentProvider(httpx.MockTransport(send))


@pytest.mark.parametrize(
    "mode",
    [
        "read",
        "unknown",
        "low",
        "bad",
        "write",
        "id",
        "slot",
        "type",
        "syntax",
        "extra",
        "duplicate",
        "usage",
        "timeout",
        "429",
        "503",
        "quota",
        "budget",
        "approval",
        "model",
        "url",
    ],
)
def test_boundary(mode, tmp_path, monkeypatch):
    configure(tmp_path, monkeypatch.setattr)
    blocked = {
        "quota": ("semantic_qa_requests", 0),
        "budget": ("semantic_qa_budget_micros", 0),
        "approval": ("semantic_qa_approved", False),
        "model": ("openai_model", "wrong"),
        "url": ("openai_api_url", "wrong"),
    }
    if mode in blocked:
        monkeypatch.setattr(settings, *blocked[mode])
    calls = []
    provider = fake(mode, calls)
    monkeypatch.setitem(app.dependency_overrides, intent.get_provider, lambda: provider)
    client = TestClient(app)

    def post(text=QUESTION, key=KEY):
        return client.post(
            PATH,
            headers={"X-Internal-Service-Key": key},
            json={"message": text, "remainingMs": 200},
        )

    assert post(key="wrong").status_code == 403
    assert post("x" * 1201).status_code == 422
    assert not calls
    if mode in ("read", "unknown"):
        assert post().json()["intent"] == mode.upper()
        assert post().status_code == 200
        assert post().status_code == 503
        assert len(calls) == 2
    else:
        assert post().status_code == post().status_code == 503
        assert len(calls) == (0 if mode in blocked else 1)


def test_cancel_and_parallel_requests_fail_closed(tmp_path, monkeypatch):
    configure(tmp_path, monkeypatch.setattr)
    entered = asyncio.Event()
    release = asyncio.Event()
    attempts = []

    async def paused(request):
        attempts.append(1)
        entered.set()
        await release.wait()
        return httpx.Response(503)

    async def race():
        provider = intent.OpenAIIntentProvider(httpx.MockTransport(paused))
        query = intent.IntentRequest(message=QUESTION, remainingMs=2200)
        task = asyncio.create_task(provider.classify(query))
        await asyncio.wait_for(entered.wait(), timeout=1)
        with pytest.raises(intent.HTTPException):
            await provider.classify(query)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        release.set()
        with pytest.raises(intent.HTTPException):
            await provider.classify(query)
        assert len(attempts) == 1

    asyncio.run(race())


if __name__ == "__main__":
    import socket
    import sys

    import uvicorn

    with tempfile.TemporaryDirectory() as folder, socket.socket() as server:
        configure(Path(folder), setattr)
        calls = []
        gate = asyncio.Event()

        from smoke_worker import answer

        async def synthetic_interpreter(body):
            from app.core.smoke_session import MESSAGES

            query = json.loads(body["input"])
            assert query["message"] == MESSAGES[0]
            assert set(query) == {"version", "pending", "domain", "message"}
            return json.dumps(
                {
                    **answer(1),
                    "domain": "BOTH",
                    "version": "cv13-v3",
                    "availability": [],
                    "planWeekOrdinal": None,
                    "explicitAction": False,
                }
            )

        app.state.synthetic_interpreter = synthetic_interpreter

        @app.post("/qa/release")
        async def release_late():
            gate.set()
            return True

        from app.api.routes import internal_shadow as shadow

        original_shadow = shadow.analyze

        async def qa_shadow(query):
            async def fixture(request):
                assert "tools" not in json.loads(request.content)
                answer = {
                    "intent": "UPDATE",
                    "domain": "MEALS",
                    "scope": "DISH",
                    "requiresClarification": True,
                    "missingInformation": ["targetReference"],
                    "negated": False,
                    "correction": False,
                    "slots": [],
                }
                return httpx.Response(
                    200,
                    json={
                        "model": settings.qa_shadow_model,
                        "usage": {"prompt_tokens": 100, "completion_tokens": 60},
                        "choices": [
                            {"finish_reason": "stop", "message": {"content": json.dumps(answer)}}
                        ],
                    },
                )

            return await original_shadow(query, httpx.MockTransport(fixture))

        shadow.analyze = qa_shadow
        settings.qa_shadow_enabled = True
        settings.qa_task_limits = {"shadow": 1, "read": 2}
        settings.semantic_qa_budget_micros = 10000
        received = []
        mode = "read"
        original = intent.OpenAIIntentProvider.__init__

        def inject(self, transport=None):
            original(self, transport or fake(mode, calls).transport)

        intent.OpenAIIntentProvider.__init__ = inject

        @app.middleware("http")
        async def measure(request, call_next):
            if request.url.path == PATH:
                received.append(1)
            return await call_next(request)

        @app.post("/qa/mode/{case}")
        def select(case: str):
            global mode
            mode = case
            settings.semantic_classifier_provider = (
                case if case in {"disabled", "simulated"} else "openai"
            )
            settings.semantic_qa_ledger = str(Path(folder) / f"case-{len(received)}.db")
            settings.semantic_qa_requests = 0 if case == "quota" else 2
            settings.internal_service_key = "wrong" if case == "key" else KEY
            return len(received)

        @app.get("/qa/received")
        def requests():
            return len(received)

        @app.get("/qa/count")
        def count():
            return len(calls)

        server.bind(("127.0.0.1", 0))
        print(server.getsockname()[1], flush=True, file=sys.stdout)
        uvicorn.Server(uvicorn.Config(app, log_level="error", access_log=False)).run(
            sockets=[server]
        )
