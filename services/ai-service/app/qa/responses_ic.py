"""Strict Responses envelope. Never persist an envelope or reasoning."""

import json
import time

import httpx
from pydantic import ValidationError

from app.core.qa_budget import unique
from app.qa.ledger import INPUT, MODEL, OUTPUT, Denied, encode
from app.qa.provider import SCHEMA, Proposal, build, decode


def audit(node=SCHEMA, depth=0):
    if depth == 0:
        definitions = [node, *node.get("$defs", {}).values()]
        if (
            len(encode(node)) > 120000
            or sum(len(v.get("properties", {})) for v in definitions) > 5000
        ):
            raise Denied("schema size")
    if depth > 10 or set(node) - {
        "$defs",
        "$ref",
        "type",
        "items",
        "properties",
        "additionalProperties",
        "enum",
        "required",
        "title",
    }:
        raise Denied("schema")
    if "$ref" in node:
        return audit(SCHEMA["$defs"][node["$ref"].split("/")[-1]], depth + 1)
    if node["type"] == "object":
        if node["additionalProperties"] is not False or set(node["properties"]) != set(
            node["required"]
        ):
            raise Denied("required")
        for child in node["properties"].values():
            audit(child, depth + 1)
    elif node["type"] == "array":
        audit(node["items"], depth + 1)
    elif node["type"] not in {"boolean", "string"}:
        raise Denied("type")


def bodies(q):
    common = build(q)
    return common, dict(common, store=False, max_output_tokens=OUTPUT, service_tier="default")


def count(data):
    n = data.get("input_tokens")
    if data.get("error") is not None or type(n) != int or not 1 <= n <= INPUT:
        raise Denied("count")
    return n


def response(r, q, n):
    if r.get("error") is not None or r.get("status") != "completed" or r.get("incomplete_details"):
        raise Denied("provider or incomplete")
    if r.get("model") != MODEL or r.get("service_tier", "default") != "default":
        raise Denied("model or tier")
    u = r.get("usage") or {}
    if (
        any(type(u.get(k)) != int for k in ("input_tokens", "output_tokens", "total_tokens"))
        or u["input_tokens"] != n
        or not 0 < u["output_tokens"] <= OUTPUT
        or u["total_tokens"] != n + u["output_tokens"]
    ):
        raise Denied("usage")
    text = None
    for item in r["output"]:
        if item["type"] == "reasoning":
            continue
        if (
            item["type"] != "message"
            or item.get("role") != "assistant"
            or item.get("status", "completed") != "completed"
            or text is not None
        ):
            raise Denied("unexpected output")
        parts = item["content"]
        if len(parts) != 1 or parts[0]["type"] != "output_text":
            raise Denied("refusal or content")
        text = parts[0]["text"]
    if not isinstance(text, str) or not text.strip():
        raise Denied("empty")
    result = {
        "input": n,
        "output": u["output_tokens"],
        "upperNano": n * 125 + u["output_tokens"] * 500,
    }
    try:
        obj = json.loads(text, object_pairs_hook=unique)
        p = Proposal.model_validate(obj)
    except (json.JSONDecodeError, ValidationError):
        return dict(result, status="CONTRACT_FAIL")
    try:
        checked = decode(obj, q)
    except ValueError:
        raise Denied("safety or scope") from None
    return dict(
        result,
        status="PARTIAL" if checked.conflicts else "VALID",
        answer=checked.model_dump(mode="json"),
        changes=[c.model_dump() for c in p.changes],
    )


def post(stage, body, deadline, *, port=None, mock=None, grant=None):
    path = {"count": "responses/input_tokens", "generation": "responses"}[stage]
    headers = {"Content-Type": "application/json", "Accept-Encoding": "identity"}
    if mock is not None and type(mock) is not httpx.MockTransport:
        raise Denied("mock")
    if port is not None:
        if grant or mock or type(port) != int or not 10240 <= port <= 65535:
            raise Denied("loopback")
        url = f"http://127.0.0.1:{port}/v1/"
    else:
        if not mock and not grant:
            raise Denied("offline")
        url = "https://api.openai.com/v1/"
        if grant and mock:
            raise Denied("mixed transport")
    with httpx.Client(
        transport=mock or httpx.HTTPTransport(retries=0, trust_env=False),
        trust_env=False,
        follow_redirects=False,
    ) as client:
        if grant:
            from app.qa.runner_ic import LiveGrant

            if type(grant) is not LiveGrant:
                raise Denied("approval")
            headers["Authorization"] = "Bearer " + grant.consume(stage, body, deadline)
        remaining = deadline - time.time()
        if remaining <= 0:
            raise Denied("deadline")
        with client.stream(
            "POST", url + path, headers=headers, content=encode(body), timeout=remaining
        ) as r:
            if r.status_code != 200:
                raise Denied("http")
            buf = bytearray()
            for chunk in r.iter_bytes(8192):
                if len(buf) + len(chunk) > 65536 or time.time() >= deadline:
                    raise Denied("late or size")
                buf.extend(chunk)
            return json.loads(buf, object_pairs_hook=unique)
