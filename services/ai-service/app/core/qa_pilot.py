"""Process-local QA dispatch. No HTTP endpoint can create or modify a session."""

import json
import math
import os
import time
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path

import httpx

from app.core.config import settings
from app.core.model_profiles import ENDPOINT, LIMITS

LUNA = "gpt-6-luna"
SCHEMAS = {"knowledge": "agent_turn_final_response", "workout": "wf21_plan_range_output"}
_FIELDS = {"model", "messages", "response_format", "max_completion_tokens", "store"}


class Denied(httpx.RequestError):
    """An offline policy denial must not trigger retries."""


def synthetic_key():
    key = settings.openai_api_key
    value = key.get_secret_value() if hasattr(key, "get_secret_value") else key
    return value == "offline-pilot-only"


def require(test):
    if not test:
        raise Denied("Offline QA request denied")


@dataclass(frozen=True)
class Pilot:
    transport: httpx.MockTransport | None
    path: Path
    identity: os.stat_result
    signature: str
    expires: float

    @property
    def simulated(self):
        return self.transport is not None

    def check_transport(self):
        require(type(self.transport) is httpx.MockTransport and synthetic_key())

    def check(self):
        from app.core import qa_budget

        self.check_transport()
        require(
            current.get() is self
            and settings.semantic_qa_model
            == settings.plan_range_model
            == settings.openai_model
            == LUNA
            and settings.openai_api_url == ENDPOINT
            and not settings.openai_store
            and self.signature == qa_budget.fingerprint()
            and self.path == Path(settings.semantic_qa_ledger)
            and self.path.is_file()
            and not self.path.is_symlink()
            and os.path.samestat(self.identity, self.path.stat())
            and self.path.stat().st_nlink == 1
            and qa_budget.permitted(self.path)
            and time.monotonic() < self.expires
        )

    def prepare(self, task, url, body):
        from app.core import qa_budget

        self.check()
        require(task in SCHEMAS and url == ENDPOINT and set(body) == _FIELDS)
        fmt = body["response_format"]
        require(isinstance(fmt, dict) and set(fmt) == {"type", "json_schema"})
        schema = fmt["json_schema"]
        require(
            body["model"] == LUNA
            and body["store"] is False
            and fmt["type"] == "json_schema"
            and isinstance(schema, dict)
            and schema.get("strict") is True
            and schema.get("name") == SCHEMAS[task]
        )
        messages = body["messages"]
        require(
            isinstance(messages, list)
            and len(messages) == 2
            and all(
                isinstance(m, dict)
                and set(m) == {"role", "content"}
                and m["role"] == role
                and isinstance(m["content"], str)
                and m["content"].strip()
                for m, role in zip(messages, ("system", "user"))
            )
        )
        raw = json.dumps(body, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
        require(len(raw) <= LIMITS[task][0] - 1024)
        req = httpx.Request("POST", url, content=raw, headers={"Content-Type": "application/json"})
        ticket = qa_budget._reserve(task, url, body, pilot=self)
        self.check()
        return req, ticket

    def finish(self, ticket, resp, deadline):
        from app.core import qa_budget

        self.check()
        require(time.monotonic() < deadline and resp.status_code == 200)
        data = json.loads(resp.content, object_pairs_hook=qa_budget.unique)
        require(isinstance(data, dict))
        usage = data.get("usage")
        require(isinstance(usage, dict))
        tokens = [usage.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens")]
        require(all(type(n) is int and n > 0 for n in tokens) and sum(tokens[:2]) == tokens[2])
        qa_budget.settle(ticket, data)
        choices = data.get("choices")
        require(isinstance(choices, list) and len(choices) == 1 and isinstance(choices[0], dict))
        msg = choices[0].get("message")
        require(
            choices[0].get("finish_reason") == "stop"
            and isinstance(msg, dict)
            and not msg.get("tool_calls")
            and not msg.get("function_call")
            and not msg.get("refusal")
            and isinstance(msg.get("content"), str)
        )
        json.loads(msg["content"], object_pairs_hook=qa_budget.unique)
        return resp

    def send(self, task, url, payload, remaining, on_dispatch):
        require(task in SCHEMAS and math.isfinite(remaining) and remaining > 0)
        deadline = min(self.expires, time.monotonic() + min(remaining, LIMITS[task][2]))
        req, ticket = self.prepare(task, url, payload)
        require(time.monotonic() < deadline)
        on_dispatch()
        self.check()
        require(time.monotonic() < deadline)
        # No client, environment proxy, authorization header, network fallback or redirect.
        require(type(self.transport) is httpx.MockTransport)
        resp = self.transport.handle_request(req)
        return self.finish(ticket, resp, deadline)


current: ContextVar[Pilot | None] = ContextVar("qa_pilot", default=None)


@contextmanager
def offline_pilot(transport, *, ttl):
    from app.core import qa_budget

    path = Path(settings.semantic_qa_ledger)
    require(
        current.get() is None
        and qa_budget._session is None
        and type(transport) is httpx.MockTransport
        and synthetic_key()
        and type(ttl) in (float, int)
        and 0 < ttl <= 600
        and qa_budget.permitted(path)
        and not path.exists()
        and settings.qa_task_limits
        and set(settings.qa_task_limits) == set(SCHEMAS)
        and all(v > 0 for v in settings.qa_task_limits.values())
        and sum(settings.qa_task_limits.values()) <= settings.semantic_qa_requests
    )
    path.touch(exist_ok=False)
    pilot = Pilot(transport, path, path.stat(), qa_budget.fingerprint(), time.monotonic() + ttl)
    token = current.set(pilot)
    try:
        pilot.check()
        yield pilot
    finally:
        current.reset(token)
        path.with_name(path.name + ".stop").touch()
