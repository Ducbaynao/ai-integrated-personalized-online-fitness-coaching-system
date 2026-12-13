"""Allowlisted IB01 observations. Never serialize an exception or a provider envelope."""

import json
import os
import time
from dataclasses import asdict, dataclass
from pathlib import Path

from app.core.qa_budget import unique
from app.qa.ledger import INPUT, MODEL, OUTPUT, encode
from app.qa.provider import Proposal, decode

SESSION = "cv13-m42ic-recovery-ib01"
CASE = "IB01"


class Stop(Exception):
    pass


@dataclass
class Trace:
    request: str
    digest: str
    count: int | None = None
    session: str = SESSION
    case: str = CASE
    stage: str = "RESERVATION"
    dispatch: str = "NOT_SENT"
    transport: str = "NOT_STARTED"
    http: int | None = None
    durationMs: float = 0
    size: int = 0
    provider: str | None = None
    errorType: str | None = None
    errorCode: str | None = None
    parameter: str | None = None
    model: str | None = None
    tier: str | None = None
    reportedInput: int | None = None
    reportedOutput: int | None = None
    reportedTotal: int | None = None
    delta: int | None = None
    usage: str = "UNAVAILABLE"
    billing: str = "UNKNOWN"
    upperNano: int | None = None
    decoder: str = "NOT_RUN"
    schema: str = "NOT_RUN"
    semantic: str = "NOT_RUN"
    decision: str = "PENDING"
    reason: str | None = None

    def persist(self, path: Path, start):
        self.durationMs = round((time.monotonic() - start) * 1000, 3)
        temp = path.with_suffix(".writing")
        try:
            with temp.open("wb") as file:
                file.write(encode(asdict(self)))
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp, path)
        except OSError:
            raise Stop("DIAGNOSTIC_WRITE_FAILED") from None


def safe(value, allowed):
    if value is None:
        return None
    return value if isinstance(value, str) and value in allowed else "OTHER"


def provider_error(t, error):
    if isinstance(error, dict):
        t.errorType = safe(
            error.get("type"),
            {
                "invalid_request_error",
                "server_error",
                "authentication_error",
                "rate_limit_error",
                "permission_error",
            },
        )
        t.errorCode = safe(
            error.get("code"),
            {
                "invalid_json_schema",
                "invalid_schema",
                "invalid_api_key",
                "unsupported_parameter",
                "model_not_found",
                "rate_limit_exceeded",
                "insufficient_quota",
                "invalid_value",
                "server_error",
            },
        )
        t.parameter = safe(
            error.get("param"),
            {
                "model",
                "input",
                "text",
                "text.format",
                "text.format.schema",
                "max_output_tokens",
                "service_tier",
                "instructions",
            },
        )
        if t.errorCode in {"invalid_json_schema", "invalid_schema"}:
            t.schema = "REJECTED"
            raise Stop("PROVIDER_SCHEMA_REJECTED")


def parse(t, raw):
    t.stage = "HTTP"
    if t.http != 200:
        try:
            err = json.loads(raw, object_pairs_hook=unique)
        except (ValueError, RecursionError):
            err = None
        if isinstance(err, dict):
            provider_error(t, err.get("error"))
        raise Stop(f"HTTP_{t.http}")
    t.stage = "JSON"
    try:
        data = json.loads(raw, object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise Stop("INVALID_RESPONSE_JSON") from None
    t.stage = "ENVELOPE"
    if not isinstance(data, dict):
        raise Stop("INVALID_ENVELOPE")
    t.provider = safe(
        data.get("status"),
        {"completed", "incomplete", "failed", "queued", "in_progress", "cancelled"},
    )
    if data.get("error") is not None and (t.request == "count" or not data.get("usage")):
        provider_error(t, data["error"])
        raise Stop("PROVIDER_ERROR")
    return data


def observe(t, r):
    t.model = safe(r.get("model"), {MODEL})
    t.tier = safe(r.get("service_tier"), {"default", "priority", "flex", "auto", "scale"})
    u = r.get("usage")
    if isinstance(u, dict):
        t.usage = "OBSERVED"
        for k, dest in (
            ("input_tokens", "reportedInput"),
            ("output_tokens", "reportedOutput"),
            ("total_tokens", "reportedTotal"),
        ):
            v = u.get(k)
            if type(v) is int and abs(v) < 2**53:
                setattr(t, dest, v)
        if t.reportedInput is not None:
            t.delta = t.reportedInput - t.count
    t.stage = "MODEL"
    if t.model != MODEL:
        raise Stop("MODEL_MISMATCH")
    t.stage = "TIER"
    if t.tier != "default":
        raise Stop("SERVICE_TIER_MISMATCH")
    t.stage = "USAGE"
    if u is None:
        raise Stop("USAGE_MISSING")
    t.usage = "INCONSISTENT"
    i, o, total = t.reportedInput, t.reportedOutput, t.reportedTotal
    if None in (i, o, total) or min(i, o) <= 0 or total != i + o:
        raise Stop("USAGE_INCONSISTENT")
    if i > INPUT:
        raise Stop("INPUT_TOKEN_LIMIT")
    if o > OUTPUT:
        raise Stop("OUTPUT_TOKEN_LIMIT")
    if t.delta != 0:
        raise Stop("INPUT_COUNT_MISMATCH")
    t.usage = "VERIFIED"
    t.billing = "USAGE_ESTIMATE"
    t.upperNano = i * 125 + o * 500


def structured(t, r, q):
    t.stage = "ENVELOPE"
    if r.get("error") is not None:
        provider_error(t, r["error"])
        raise Stop("PROVIDER_ERROR")
    if t.provider != "completed" or r.get("incomplete_details"):
        details = r.get("incomplete_details")
        if isinstance(details, dict) and details.get("reason") == "max_output_tokens":
            raise Stop("RESPONSE_TRUNCATED")
        raise Stop("RESPONSE_INCOMPLETE" if t.provider == "incomplete" else "PROVIDER_STATUS")
    t.stage = "DECODER"
    t.decoder = "FAILED"
    text = None
    items = r.get("output")
    if not isinstance(items, list):
        raise Stop("INVALID_OUTPUT")
    for item in items:
        if not isinstance(item, dict):
            raise Stop("UNEXPECTED_OUTPUT_ITEM")
        if item.get("type") == "reasoning":
            continue
        if item.get("type") != "message" or item.get("role") != "assistant":
            raise Stop("UNEXPECTED_OUTPUT_ITEM")
        if text is not None:
            raise Stop("MULTIPLE_ASSISTANT_MESSAGES")
        if item.get("status", "completed") != "completed":
            raise Stop("MESSAGE_INCOMPLETE")
        parts = item.get("content")
        if not isinstance(parts, list) or len(parts) != 1 or not isinstance(parts[0], dict):
            raise Stop("INVALID_CONTENT")
        if parts[0].get("type") == "refusal":
            raise Stop("RESPONSE_REFUSAL")
        if parts[0].get("type") != "output_text":
            raise Stop("UNEXPECTED_CONTENT")
        text = parts[0].get("text")
        if not isinstance(text, str) or not text.strip():
            raise Stop("EMPTY_OUTPUT")
    if text is None:
        raise Stop("EMPTY_OUTPUT")
    t.decoder = "OK"
    t.stage = "SCHEMA"
    t.schema = "FAILED"
    try:
        obj = json.loads(text, object_pairs_hook=unique)
        proposal = Proposal.model_validate(obj)
    except (ValueError, RecursionError):
        raise Stop("INVALID_STRUCTURED_OUTPUT") from None
    t.schema = "OK"
    t.stage = "SEMANTIC"
    t.semantic = "FAILED"
    try:
        result = decode(obj, q)
    except ValueError as exc:
        reason = {
            "scope": "SCOPE_VALIDATION_FAILED",
            "broad": "SCOPE_VALIDATION_FAILED",
            "domain": "DOMAIN_VALIDATION_FAILED",
            "change": "EVIDENCE_INVALID",
        }.get(str(exc), "SEMANTIC_VALIDATION_FAILED")
        raise Stop(reason) from None
    if result.conflicts:
        t.semantic = "PARTIAL"
        if any(not f.evidence or f.evidence not in q.message for f in proposal.facts):
            raise Stop("EVIDENCE_INVALID")
        raise Stop("SEMANTIC_FIELD_CONFLICT")
    t.semantic = "VALID"
    return {
        "answer": result.model_dump(mode="json"),
        "changes": [c.model_dump() for c in proposal.changes],
    }
