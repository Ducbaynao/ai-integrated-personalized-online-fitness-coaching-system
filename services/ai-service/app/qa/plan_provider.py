"""M4.3C. Strict Responses contract. The QA host has a loopback-only audit hook."""

import json
import sqlite3
import time
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.core.qa_budget import unique
from app.qa.ledger import MODEL, RESERVE, Denied, Ledger, digest, encode
from app.qa.responses_ic import count, post


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Exercise(Strict):
    ref: str
    sets: int = Field(ge=1, le=5)
    reps: int = Field(ge=1, le=20)
    rest: int = Field(ge=15, le=120)


class Workout(Strict):
    day: int
    moves: list[Exercise] = Field(min_length=1, max_length=6)


class Dish(Strict):
    ref: str
    grams: int = Field(ge=10, le=400)


class Menu(Strict):
    day: int
    meals: list[list[Dish]] = Field(min_length=3, max_length=3)


class Training(Strict):
    days: list[Workout]


class Meals(Strict):
    days: list[Menu]


class Meaning(Strict):
    days: int | None
    vegetarian: bool
    evidence: str


class Wording(Strict):
    question: Literal["START", "EQUIPMENT", "FREQUENCY"]


SCHEMAS = {"workout": Training, "meals": Meals, "semantic": Meaning, "wording": Wording}
PROMPTS = {
    "workout": "Return exactly one workout per supplied day index in order. Choose distinct candidate refs only. Respect minutes, equipment, previous block and goal. Budget 5 seconds per rep plus rest per set. No actions.",
    "meals": "Return each requested day index once in order. For breakfast, lunch and dinner choose at least two distinct allowed food refs with grams. No actions.",
    "semantic": "Read only the normalized Vietnamese phrase. Extract duration in days and vegetarian preference with exact substring evidence. No actions.",
    "wording": "Select only the supplied missing field as the question. Never claim success or request a write.",
}
POLICY = digest({k: [PROMPTS[k], v.model_json_schema()] for k, v in SCHEMAS.items()})


def bodies(task, payload):
    if task not in SCHEMAS or len(encode(payload)) > 8192:
        raise Denied("payload")
    common = {
        "model": MODEL,
        "instructions": PROMPTS[task],
        "input": encode(payload).decode(),
        "text": {
            "format": {
                "type": "json_schema",
                "name": "qa43_" + task,
                "strict": True,
                "schema": SCHEMAS[task].model_json_schema(),
            }
        },
    }
    return common, dict(common, store=False, max_output_tokens=2400, service_tier="default")


def validate(task, payload, answer):
    obj = SCHEMAS[task].model_validate(answer).model_dump()
    if task == "semantic":
        if not obj["evidence"] or obj["evidence"] not in payload["phrase"]:
            raise Denied("evidence")
    elif task == "wording":
        if payload["missing"] != obj["question"]:
            raise Denied("wording")
    else:
        if [row["day"] for row in obj["days"]] != payload["days"]:
            raise Denied("coverage")
        for row in obj["days"]:
            groups = [row["moves"]] if task == "workout" else row["meals"]
            for group in groups:
                refs = {item["ref"] for item in group}
                if len(refs) != len(group) or not refs.issubset(payload["options"]):
                    raise Denied("candidate")
                if task == "meals" and len(refs) < 2:
                    raise Denied("dish")
                if (
                    task == "workout"
                    and sum(x["sets"] * (x["reps"] * 5 + x["rest"]) for x in group)
                    > payload["minutes"] * 60
                ):
                    raise Denied("duration")
    return obj


def unbox(result, n):
    u = result["usage"]
    if (
        result.get("error")
        or result.get("incomplete_details")
        or result.get("status") != "completed"
        or result["model"] != MODEL
        or result.get("service_tier", "default") != "default"
        or u["input_tokens"] != n
        or u["total_tokens"] != n + u["output_tokens"]
        or any(type(u[k]) is not int for k in ("input_tokens", "output_tokens", "total_tokens"))
    ):
        raise Denied("usage")
    messages = [m for m in result["output"] if m["type"] != "reasoning"]
    (message,) = messages
    (part,) = message["content"]
    if (
        message["type"] != "message"
        or message["role"] != "assistant"
        or message.get("status", "completed") != "completed"
        or part["type"] != "output_text"
    ):
        raise Denied("envelope")
    return part["text"]


class Client:
    def __init__(self, path, secret, port, limit=320, mode="OFFLINE"):
        if mode != "OFFLINE" or type(port) is not int or not 10240 <= port <= 65535:
            raise Denied("live not authorized")
        self.port = port
        self.ledger = Ledger(path, secret, POLICY)
        if not Path(path).exists():
            self.ledger.create(limit, seconds=3600, cap=limit * RESERVE)

    source = "LOOPBACK"

    def send(self, stage, body, deadline):
        return post(stage, body, deadline, port=self.port)

    def exchange(self, ident, task, payload, stage, tokens):
        common, body = bodies(task, payload)
        ledger = self.ledger
        deadline = time.time() + 11
        try:
            if stage == "count":
                ledger.reserve(ident, body, deadline)
                ledger.advance(ident, body, "reserved", "count")
                n = count(self.send("count", common, deadline))
                with ledger.transaction() as (db, _, _):
                    db.execute("update calls set input=? where id=? and stage='count'", (n, ident))
                return {"tokens": n, "source": self.source}
            if stage != "generation":
                raise Denied("stage")
            ledger.advance(ident, body, "count", "generation", tokens)
            result = self.send("generation", body, deadline)
            raw = unbox(result, tokens)
            ledger.advance(
                ident, body, "generation", "done", tokens, result["usage"]["output_tokens"]
            )
            obj = validate(task, payload, json.loads(raw, object_pairs_hook=unique))
            return {"result": obj, "source": self.source}
        except (
            httpx.HTTPError,
            ValueError,
            KeyError,
            TypeError,
            sqlite3.Error,
            OSError,
            TimeoutError,
        ):
            ledger.seal()
            raise


class Dispatch(Strict):
    task: str
    ident: str = Field(pattern=r"^[a-f0-9-]{36}$")
    payload: dict
    stage: Literal["count", "generation"]
    tokens: int


def install(app: FastAPI, dependencies, secret, port):

    client = Client("plan-c.db", secret, port)

    @app.post("/internal/qa/blocks", dependencies=dependencies)
    def block(data: Dispatch):
        try:
            return client.exchange(**data.model_dump())
        except (httpx.HTTPError, ValueError, TypeError, KeyError, OSError, sqlite3.Error):
            client.ledger.seal()
            raise HTTPException(422, "QA_STOP") from None
