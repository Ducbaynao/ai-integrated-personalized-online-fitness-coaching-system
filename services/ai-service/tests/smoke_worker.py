"""Loopback-only, no provider client or other AI routes exposed."""

import asyncio
import json
import os
import socket
import sys
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import SecretStr

from app.api.routes import internal_shadow as shadow
from app.core import qa_budget
from app.core.config import settings
from app.core.smoke_session import MESSAGES, MODEL, Session, initialize


def answer(n):
    specs = [
        [
            ("goal", "WEIGHT_LOSS", "giảm cân"),
            ("durationDays", "14", "hai tuần"),
            ("sessionsPerWeek", "3", "ba buổi"),
            ("preferredTimeWindow", "EVENING", "tối"),
            ("workoutLocation", "HOME", "ở nhà"),
            ("equipment", "DUMBBELL", "đôi tạ"),
            ("equipmentQuantity", "2", "đôi tạ"),
            ("equipmentWeight", "5", "5kg"),
        ],
        [
            ("sessionsPerWeek", "3", "3 buổi"),
            ("equipment", "DUMBBELL", "không có tạ"),
            ("equipment", "BAND", "dây kháng lực"),
        ],
        [
            ("targetReference", "thứ tư tuần sau", "thứ tư tuần sau tôi bận"),
            ("targetReference", "thứ năm", "thứ năm thì tôi rảnh"),
        ],
    ]
    return {
        "intent": ["CREATE", "UPDATE", "UNKNOWN"][n - 1],
        "domain": "WORKOUT",
        "scope": "PLAN",
        "negated": n == 2,
        "correction": n == 2,
        "requiresClarification": n == 3,
        "missingInformation": ["intent"] if n == 3 else [],
        "slots": [
            {
                "name": k,
                "value": v,
                "evidence": e,
                "scope": "PLAN",
                "negated": n == 2 and v == "DUMBBELL",
                "correction": n == 2,
                "confidence": 0.9,
                "requiresClarification": False,
            }
            for k, v, e in specs[n - 1]
        ],
    }


def configure(root):
    settings.environment = "qa"
    settings.internal_service_key = "offline-loopback-only"
    settings.semantic_qa_model = settings.qa_shadow_model = MODEL
    settings.openai_api_key = SecretStr("synthetic-only")
    settings.openai_api_url = shadow.ENDPOINT
    settings.openai_store = False
    settings.semantic_qa_approved = settings.qa_shadow_enabled = True
    settings.semantic_qa_requests = 3
    settings.qa_task_limits = {"shadow": 3}
    settings.semantic_qa_budget_micros = 10000
    settings.semantic_qa_input_micros_per_million = 100000
    settings.semantic_qa_output_micros_per_million = 500000
    settings.semantic_qa_ledger = str(root / "session.db")


def main(root, name):
    if os.environ.get("AI_TEST_MODE") != "true":
        raise RuntimeError("test only")

    def guard(event, args):
        # Windows asyncio creates its wake-up socket pair on loopback.
        if event == "socket.connect" and args[1][0] in ("127.0.0.1", "::1"):
            return
        if event in ("socket.connect", "socket.getaddrinfo"):
            (root / "unexpected").touch()
            raise PermissionError

    sys.addaudithook(guard)
    if name in ("A", "normal"):
        initialize(root)
    session = Session(root)
    configure(root)
    qa_budget.bind_smoke(session)
    app = FastAPI()
    original = shadow.analyze

    async def analyze(query):
        if query.message not in MESSAGES:
            raise HTTPException(403)

        async def fake(request):
            n = session.dispatch(request, shadow.build_request(query))
            (root / f"sent{n}").touch(exist_ok=False)
            if name == "A":
                while not (root / "release").exists():
                    await asyncio.sleep(0.02)
            return httpx.Response(
                200,
                json={
                    "model": MODEL,
                    "usage": {"prompt_tokens": 1200, "completion_tokens": 500},
                    "choices": [
                        {"finish_reason": "stop", "message": {"content": json.dumps(answer(n))}}
                    ],
                },
            )

        try:
            return await original(query, httpx.MockTransport(fake))
        except BaseException:
            qa_budget.stop()
            raise

    shadow.analyze = analyze
    app.include_router(shadow.router)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        print(sock.getsockname()[1], flush=True)
        uvicorn.Server(uvicorn.Config(app, log_level="error", access_log=False, ws="none")).run(
            sockets=[sock]
        )


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2])
