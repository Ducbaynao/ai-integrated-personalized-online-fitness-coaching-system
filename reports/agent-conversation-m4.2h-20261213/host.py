"""Loopback only, run with the AI Service test interpreter."""
import os,socket,sys,asyncio
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"services/ai-service"))
os.environ["AI_TEST_MODE"]="true"
def local_only(event,args):
    if event=="socket.connect" and args[1][0] not in ("127.0.0.1","::1"):
        raise PermissionError("QA loopback only")
    if event=="socket.getaddrinfo" and args[0] not in (None,"localhost","127.0.0.1","::1"):
        raise PermissionError("QA local DNS only")
sys.addaudithook(local_only)
import uvicorn
from fastapi import FastAPI
from app.api.routes import context_qa as qa
app=FastAPI()
app.include_router(qa.router)
qa.settings.environment="qa"
qa.settings.internal_service_key=sys.stdin.readline().strip()
gate=asyncio.Event()
gate.set()
entered=asyncio.Event()
from fastapi import Depends
@app.post("/gate/{command}",dependencies=[Depends(qa.verify_internal_service_key)])
async def control(command:str):
    if command=="arm":
        entered.clear()
        gate.clear()
    elif command=="entered":
        await asyncio.wait_for(entered.wait(),3)
    elif command=="release":
        gate.set()
    return True
async def provider(q):
    if gate.is_set() is False:
        entered.set()
        await gate.wait()
    return await qa.fake(q)
app.state.synthetic_context=provider
sock=socket.socket()
sock.bind(("127.0.0.1",0))
sock.listen()
print(sock.getsockname()[1],flush=True)
uvicorn.Server(uvicorn.Config(app,log_level="critical",access_log=False)).run(sockets=[sock])
