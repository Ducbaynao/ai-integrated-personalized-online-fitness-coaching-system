"""Metadata only. Never retain request IDs supplied by untrusted peers."""

import hashlib
import json


def diagnostic(stage, status, body, schema, error):
    def digest(data):
        return hashlib.sha256(data).hexdigest()

    def pick(key, allowed):
        value = error.get(key) if type(error) is dict else None
        return value if isinstance(value, str) and value in allowed else None

    return {
        "stage": stage if stage in ("count", "generation") else None,
        "status": status if type(status) is int and 100 <= status <= 599 else None,
        "code": pick(
            "code",
            (
                "invalid_value",
                "invalid_json_schema",
                "unsupported_parameter",
                "context_length_exceeded",
                "rate_limit_exceeded",
                "invalid_api_key",
            ),
        ),
        "type": pick(
            "type",
            ("invalid_request_error", "server_error", "authentication_error", "rate_limit_error"),
        ),
        "param": pick(
            "param",
            (
                "input",
                "instructions",
                "text.format.schema",
                "text.format",
                "model",
                "max_output_tokens",
                "service_tier",
                "reasoning.effort",
                "store",
            ),
        ),
        "request": digest(body),
        "bytes": len(body),
        "schema": digest(
            json.dumps(schema, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
        ),
    }
