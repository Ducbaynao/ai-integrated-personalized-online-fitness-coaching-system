"""Loopback only, run with the AI Service test interpreter."""

import asyncio
import os
import socket
import sys

if os.environ.get("CHAT_QA") != "synthetic" or any(
    "PROVIDER" in k or k.endswith("API_KEY") for k in os.environ
):
    raise RuntimeError("synthetic only")
os.environ["AI_TEST_MODE"] = "true"


def local_only(event, args):
    if event == "socket.connect" and args[1][0] not in ("127.0.0.1", "::1"):
        raise PermissionError("QA loopback only")
    if event == "socket.getaddrinfo" and args[0] not in (None, "localhost", "127.0.0.1", "::1"):
        raise PermissionError("QA local DNS only")


sys.addaudithook(local_only)
import uvicorn
from fastapi import Depends, FastAPI

from app.api.routes import context_qa as qa
from app.qa.ledger import Ledger
from app.qa.provider import POLICY, Adapter

app = FastAPI()
app.include_router(qa.router)
qa.settings.environment = "qa"
qa.settings.internal_service_key = sys.stdin.readline().strip()
if len(qa.settings.internal_service_key) != 64:
    raise RuntimeError("missing private channel")


@app.get("/health")
def health():
    return {"mode": "synthetic"}


gate = asyncio.Event()
gate.set()
entered = asyncio.Event()


@app.post("/gate/{command}", dependencies=[Depends(qa.verify_internal_service_key)])
async def control(command: str):
    if command == "arm":
        entered.clear()
        gate.clear()
    elif command == "entered":
        await asyncio.wait_for(entered.wait(), 3)
    elif command == "release":
        gate.set()
    return True


async def provider(q):
    if not gate.is_set() and not entered.is_set():
        entered.set()
        await gate.wait()
    result = await asyncio.to_thread(adapter.evaluate, q)
    return result.model_dump()


session=sys.argv[3]
if not session.isalpha() or len(session)>24:raise RuntimeError("session")
adapter = Adapter(
    Ledger(session+".db", qa.settings.internal_service_key, POLICY), port=int(sys.argv[2])
)
app.state.synthetic_context = provider
if os.environ.get("QA_BLOCKS") == "OFFLINE":
    from app.qa.plan_provider import install
    install(app, [Depends(qa.verify_internal_service_key)], qa.settings.internal_service_key, int(sys.argv[2]))
sock = socket.socket()
port = int(sys.argv[1])
if not 10240 <= port <= 65535:
    raise RuntimeError("bad port")
sock.bind(("127.0.0.1", port))
sock.listen()
print(sock.getsockname()[1], flush=True)
uvicorn.Server(uvicorn.Config(app, log_level="critical", access_log=False)).run(sockets=[sock])
