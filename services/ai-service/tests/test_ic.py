"""Independent provider fixtures. Never use the live directory."""

import json
import time

import httpx
import pytest

from app.qa.ledger import MODEL, Denied
from app.qa.responses_ic import bodies, post, response


def envelope():
    proposal = {
        "intent": "INFORM",
        "domain": "UNKNOWN",
        "operation": "INFORM",
        "scope": "UNKNOWN",
        "facts": [],
        "changes": [],
        "clarification": True,
    }
    return {
        "model": MODEL,
        "status": "completed",
        "usage": {"input_tokens": 510, "output_tokens": 80, "total_tokens": 590},
        "output": [
            {"type": "reasoning"},
            {
                "type": "message",
                "role": "assistant",
                "status": "completed",
                "content": [{"type": "output_text", "text": json.dumps(proposal)}],
            },
        ],
    }


def test_decode():
    from app.api.routes.context_qa import Snapshot

    q = Snapshot(
        version="cv13-context-qa1",
        message="Tôi tập ở nhà.",
        language="vi",
        today="2026-12-13",
        timezone="Asia/Ho_Chi_Minh",
        domain="UNKNOWN",
        scope="PLAN",
        pending=False,
        waiting=None,
        confirmed={},
        temporary={},
        target="UNKNOWN",
        drafts="NONE",
        reference="NONE",
    )
    r = envelope()
    assert response(r, q, 510)["status"] == "VALID"
    msg = r["output"][1]
    for patch in [
        {"model": MODEL + "-unapproved"},
        {"status": "incomplete"},
        {"incomplete_details": {"reason": "max_output_tokens"}},
        {"error": {"type": "bad"}},
        {"usage": None},
        {"output": []},
        {"output": [msg, msg]},
        {"output": [dict(msg, content=[{"type": "refusal"}])]},
        {"output": [dict(msg, content=[])]},
        {"output": [{"type": "foo"}]},
        {"output": [msg, {"type": "function_call"}]},
    ]:
        with pytest.raises(Denied):
            response(dict(r, **patch), q, 510)
    for status in (200, 302, 401, 429, 500):
        seen = []

        def handler(req, code=status, seen=seen):
            seen.append(str(req.url))
            return httpx.Response(code, json=r)

        try:
            post("generation", bodies(q)[1], time.time() + 5, mock=httpx.MockTransport(handler))
            assert status == 200
        except Denied:
            assert status != 200
        assert seen == ["https://api.openai.com/v1/responses"]
