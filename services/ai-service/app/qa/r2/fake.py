"""Independent synthetic responses only."""

import json
import secrets
import sys
import unicodedata

import uvicorn
from fastapi import FastAPI, Header, HTTPException


def observation(name, value, evidence):
    return {
        "name": name,
        "value": value,
        "evidence": evidence,
        "negative": False,
        "corrected": False,
    }


def proposal(mode):
    facts = [
        observation("goal", "LOSS" if mode == "partial" else "tăng cơ", "tăng cơ"),
        observation("location", "ở nhà", "ở nhà"),
        observation("days", "5 weeks", "5 tuần"),
        observation("frequency", "3 buổi/tuần", "tuần 3 buổi"),
    ]
    intent = "UPDATE" if mode == "update" else "CREATE"
    return {
        "domain": "WORKOUT",
        "intent": intent,
        "scope": "PLAN",
        "operation": intent,
        "clarification": True,
        "changes": [],
        "facts": facts,
    }


def envelope(obj):
    msg = {
        "type": "message",
        "role": "assistant",
        "status": "completed",
        "content": [{"type": "output_text", "text": json.dumps(obj)}],
    }
    return {
        "model": "gpt-6-luna",
        "status": "completed",
        "service_tier": "default",
        "output": [msg],
        "usage": {"input_tokens": 805, "output_tokens": 100, "total_tokens": 905},
    }


def variant(case):
    obj = proposal("update" if case == "S" else "complete")
    facts = obj["facts"]
    msg = "Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi."
    for f, v in zip(facts, ["GAIN", "HOME", "35", "3"], strict=True):
        f["value"] = v
    if case in "BCD":
        facts[0]["value"] = {"B": "GAIN", "C": "tăng cơ", "D": "muscle gain"}[case]
    if case == "F":
        facts[1]["value"] = "ở nhà"
    if case in "GH":
        facts[2]["value"] = "5 weeks" if case == "G" else "35 ngày"
    if case == "I":
        facts[3]["value"] = "3 buổi/tuần"
    if case == "J":
        facts[0]["evidence"] = ""
    if case == "K":
        facts[0]["evidence"] = "x" * 301
    if case == "L":
        facts[0]["value"] = "PRIVATE_CANARY"
    if case == "M":
        msg += " Giảm cân."
        facts.append(observation("goal", "LOSS", "Giảm cân"))
    if case == "N":
        facts.extend([facts[0]] * 61)
    if case == "O":
        obj["changes"] = [{"kind": "ADD", "source": "", "destination": "", "evidence": ""}] * 17
    if case == "P":
        facts[0]["value"] = "targetId=42"
    if case == "Q":
        facts.append(observation("time", "06:00", "tuần 3 buổi"))
    if case == "T":
        facts[0]["value"] = "LOSS"
    if case == "U":
        msg += " Ăn cá hồi áp chảo."
        obj["domain"] = "BOTH"
        facts.append(
            observation("food", "ca hoi ap chao", unicodedata.normalize("NFD", "cá hồi áp chảo"))
        )
    if case == "V":
        msg += " Không phải 4 buổi, chỉ 3 buổi."
        facts[-1].update(corrected=True)
        facts.append(dict(observation("frequency", "4", "4 buổi"), negative=True))
    return msg, obj


def main():
    key = sys.stdin.readline().strip()
    assert len(key) == 64
    app = FastAPI()
    mode = "complete"

    @app.get("/health")
    def health():
        return {"mode": "synthetic"}

    @app.post("/control/{name}")
    def control(name: str, x_internal_service_key: str = Header()):
        nonlocal mode
        if not secrets.compare_digest(key, x_internal_service_key) or name not in (
            *"ABCDEFGHIJKLMNOPQRSTUV",
            "complete",
            "partial",
            "update",
            "stop",
        ):
            raise HTTPException(403)
        mode = name
        return {}

    @app.post("/v1/responses/input_tokens")
    def count():
        return {"input_tokens": 805}

    @app.post("/v1/responses")
    def generate():
        return envelope(variant(mode)[1] if len(mode) == 1 else proposal(mode))

    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), access_log=False)
