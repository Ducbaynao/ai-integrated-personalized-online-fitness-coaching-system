"""Offline Responses envelope exercise. No live endpoint, credentials or filesystem ledger."""

import json
import re
import threading
import time

import httpx
from pydantic import BaseModel, ConfigDict

from app.api.routes.context_qa import Result, checked
from app.core.model_profiles import PROFILES
from app.core.qa_budget import unique
from app.evaluation.safe_diagnostics import diagnostic

MODEL = "gpt-6-luna"
LIMIT = 16384
OUTPUT = 2400
PRICE = PROFILES[MODEL]
RESERVE = LIMIT * PRICE.input_price + OUTPUT * PRICE.output_price


class Wire(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    proposal: Result


class OfflineRun:
    def __init__(self, transport, *, budget=RESERVE, timeout=3):
        if type(transport) is not httpx.MockTransport or not 0 < timeout <= 12:
            raise ValueError("offline only")
        self.transport = transport
        self.timeout = timeout
        self.budget = budget
        self.sealed = False
        self.lock = threading.Lock()
        self.used = None
        self.diag = None
        self.requests = 0

    def stop(self):
        with self.lock:
            self.sealed = True

    def evaluate(self, q):
        with self.lock:
            if self.sealed or self.budget < RESERVE or self.requests:
                raise ValueError("closed")
            self.budget -= RESERVE
            self.requests = 1
        try:
            return self._evaluate(q)
        finally:
            self.stop()

    def _evaluate(self, q):
        if re.search(r"(?i)@|https?:|token|bearer|sk-|[a-f0-9]{8}-|\d{7}", q.message):
            raise ValueError("private")
        schema = Wire.model_json_schema()
        context = q.model_dump(
            include={"message", "language", "domain", "scope", "pending", "drafts"}
        )
        payload = {
            "model": MODEL,
            "input": json.dumps(context, ensure_ascii=False),
            "instructions": "Extract only supported facts with verbatim evidence. Never issue commands.",
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "preview",
                    "schema": schema,
                    "strict": True,
                }
            },
        }
        end = time.monotonic() + self.timeout

        def guard():
            if self.sealed or time.monotonic() >= end:
                raise ValueError("late or stopped")

        def send(client, stage):
            guard()
            body = json.dumps(payload, ensure_ascii=False).encode()
            response = client.post(
                "/responses/input_tokens" if stage == "count" else "/responses",
                content=body,
                timeout=end - time.monotonic(),
            )
            guard()
            if len(response.content) > 65536:
                raise ValueError("size")
            data = json.loads(response.content, object_pairs_hook=unique)
            if not isinstance(data, dict):
                raise TypeError("object")
            if response.status_code != 200:
                self.diag = diagnostic(stage, response.status_code, body, schema, data.get("error"))
                raise ValueError("http")
            return data

        with httpx.Client(
            base_url="https://offline.invalid", transport=self.transport, trust_env=False
        ) as client:
            count = send(client, "count")["input_tokens"]
            if type(count) is not int or not 0 < count <= LIMIT:
                raise ValueError("count")
            payload.update(store=False, max_output_tokens=OUTPUT)
            with self.lock:
                guard()
                self.requests += 1
            reply = send(client, "generation")
        if reply["model"] != MODEL or reply["status"] != "completed":
            raise ValueError("model")
        usage = reply["usage"]
        n = usage["output_tokens"]
        if (
            type(n) is not int
            or not 0 < n <= OUTPUT
            or type(usage["input_tokens"]) is not int
            or usage["input_tokens"] != count
            or type(usage["total_tokens"]) is not int
            or usage["total_tokens"] != count + n
        ):
            raise ValueError("usage")
        (message,) = reply["output"]
        (part,) = message["content"]
        if (
            message["type"] != "message"
            or message["role"] != "assistant"
            or part["type"] != "output_text"
        ):
            raise ValueError("tool")
        parsed = Wire.model_validate(json.loads(part["text"], object_pairs_hook=unique))
        value = checked(parsed.proposal.model_dump(), q)
        with self.lock:
            guard()
            self.used = count * PRICE.input_price + n * PRICE.output_price
            self.sealed = True
        return value
