"""Loopback synthetic Responses emulator. Control channel cannot accept prompts or secrets."""

import json
import os
import sys
from secrets import compare_digest

import uvicorn
from fastapi import FastAPI, HTTPException, Request

from app.api.routes.context_qa import Snapshot, rules
from app.qa.ledger import MODEL, Ledger
from app.qa.provider import POLICY

app = FastAPI()
mode = "default"


@app.get("/health")
async def health():
    return {"mode": "synthetic"}


@app.post("/control/{scenario}")
async def control(scenario: str, request: Request):
    global mode
    if not compare_digest(request.headers.get("X-Internal-Service-Key", ""), grant):
        raise HTTPException(403)
    if scenario == "stop":
        ledger.seal()
    else:
        mode = scenario
    return True


@app.post("/v1/responses/input_tokens")
async def count():
    return {"input_tokens": 512}


def simulate(c, scenario):
    if scenario != "default":
        # Deliberately independent from the extractor. Only offline test commands choose this path.
        obj = {
            "intent": "INFORM",
            "operation": "INFORM",
            "domain": "WORKOUT",
            "scope": "PLAN",
            "facts": [],
            "changes": [],
            "clarification": False,
        }
        if scenario == "extra":
            obj["clarification"] = True
        if scenario == "id":
            obj["targetId"] = "invented"
        if scenario == "wrong_domain":
            obj.update(intent="UPDATE", domain="MEALS", scope="MEAL")
        if scenario == "scope":
            obj.update(intent="UPDATE", scope="PLAN")
        fact = {
            "home": ("location", "HOME", "phòng khách"),
            "wrong": ("location", "GYM", "tại nhà"),
            "invent": ("time", "08:00", "8h"),
            "negative": ("equipment", "WEIGHTS", "tạ"),
            "partial": ("minutes", "35", "35 min"),
        }.get(scenario)
        if fact:
            obj["facts"].append(
                {
                    "name": fact[0],
                    "value": fact[1],
                    "evidence": fact[2],
                    "negative": False,
                    "corrected": False,
                }
            )
        return obj
    q = Snapshot(
        version="cv13-context-qa1",
        message=c["message"],
        language="vi",
        today=c.get("localDate", "2026-12-13"),
        timezone=c.get("timezone", "Asia/Ho_Chi_Minh"),
        domain=c["domain"],
        scope=c["scope"],
        target=c["activeTargetType"],
        drafts=c["drafts"],
        reference=c["reference"],
        pending=c["conversationPhase"] == "pending",
        waiting=c.get("waitingFor"),
        confirmed=c.get("confirmed", {}),
        temporary=c.get("temporary", {}),
    )
    r = rules(q)
    return {
        "intent": r.intent,
        "domain": r.domain,
        "scope": r.scope,
        "operation": r.operation,
        "facts": [v.model_dump(exclude={"source", "confidence"}) for v in r.facts],
        "changes": [],
        "clarification": r.clarify,
    }


@app.post("/v1/responses")
async def generation(request: Request):
    data = await request.json()
    if data.get("text", {}).get("format", {}).get("name") in (
        "qa43_workout", "qa43_meals", "qa43_semantic", "qa43_wording"
    ):
        from app.qa.plan_fake import simulate_plan
        return await simulate_plan(data, mode)
    obj = simulate(json.loads(data["input"]), mode)
    return {
        "model": MODEL,
        "status": "completed",
        "usage": {"input_tokens": 512, "output_tokens": 80, "total_tokens": 592},
        "output": [
            {
                "type": "function_call" if mode == "tool" else "message",
                "role": "assistant",
                "content": [
                    {
                        "type": "output_text",
                        "text": "x" * 70000 if mode == "oversize" else json.dumps(obj),
                    }
                ],
            }
        ],
    }


if __name__ == "__main__":
    if os.environ.get("CHAT_QA") != "synthetic":
        raise RuntimeError("isolated only")
    grant = sys.stdin.readline().strip()
    if len(grant) != 64:
        raise RuntimeError("authorization")
    session = sys.argv[3]
    if not session.isalpha() or len(session) > 24:
        raise RuntimeError("session")
    ledger = Ledger(session + ".db", grant, POLICY)
    ledger.create(320, seconds=1800)
    uvicorn.run(
        app, host="127.0.0.1", port=int(sys.argv[1]), access_log=False, log_level="critical"
    )
