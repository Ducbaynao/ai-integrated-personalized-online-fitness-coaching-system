import json

import httpx
import pytest

from app.api.routes import context_qa as qa
from app.evaluation.preview_adapter import MODEL, OfflineRun


def query(text):
    return qa.Snapshot(
        version="cv13-context-qa1",
        message=text,
        language="vi",
        today="2026-12-13",
        timezone="Asia/Ho_Chi_Minh",
        domain="UNKNOWN",
        pending=False,
        waiting=None,
        confirmed={},
        temporary={},
        target="UNKNOWN",
        scope="PLAN",
        drafts="NONE",
        reference="NONE",
    )


def proposal(*facts):
    return {
        "version": "cv13-context-qa1",
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "operation": "CHANGE_TIME",
        "target": "SESSION",
        "reference": "",
        "scope": "SESSION",
        "facts": [
            {
                "name": k,
                "value": v,
                "evidence": e,
                "confidence": 0.94,
                "negative": False,
                "corrected": False,
                "source": "DIRECT",
            }
            for k, v, e in facts
        ],
        "constraints": [],
        "preserved": [],
        "changes": [],
        "conflicts": [],
        "missing": [],
        "clarify": False,
    }


@pytest.mark.parametrize(
    "case",
    ["ok", "wrong", "late", "stop", "limit", "400", "schema", "usage", "budget", "private", "tool"],
)
def test_offline(case, monkeypatch):
    calls = []

    def handle(req):
        calls.append(req.url.path)
        assert "temporary" not in req.content.decode()
        if len(calls) == 1:
            if case == "400":
                return httpx.Response(
                    400, json={"error": {"message": "private", "code": "invalid_json_schema"}}
                )
            if case == "stop":
                run.stop()
            return httpx.Response(200, json={"input_tokens": 16385 if case == "limit" else 20})
        if case == "late":
            monkeypatch.setattr("app.evaluation.preview_adapter.time.monotonic", lambda: 1e18)
        obj = proposal(("location", "HOME", "phòng khách"))
        if case == "schema":
            obj["targetId"] = "fake"
        return httpx.Response(
            200,
            json={
                "model": "bad" if case == "wrong" else MODEL,
                "status": "completed",
                "usage": {
                    "input_tokens": 20,
                    "output_tokens": 9,
                    "total_tokens": 30 if case == "usage" else 29,
                },
                "output": [
                    {
                        "type": "tool" if case == "tool" else "message",
                        "role": "assistant",
                        "content": [{"type": "output_text", "text": json.dumps({"proposal": obj})}],
                    }
                ],
            },
        )

    run = OfflineRun(httpx.MockTransport(handle), budget=0 if case == "budget" else 10**12)
    q = query("abc@example.invalid" if case == "private" else "Tôi tập trong phòng khách")
    if case == "ok":
        assert run.evaluate(q).facts[0].value == "HOME"
    else:
        with pytest.raises(ValueError):
            run.evaluate(q)
        if case == "400":
            assert "private" not in str(run.diag)
    assert len(calls) <= 2
    with pytest.raises(ValueError):
        run.evaluate(q)
    assert run.sealed or case == "budget"
