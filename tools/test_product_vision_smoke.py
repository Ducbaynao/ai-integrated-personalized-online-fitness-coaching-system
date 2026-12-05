"""Smoke budget guards must reject before contacting the paid upstream."""
import io
import json

import product_vision_smoke as smoke
import pytest


@pytest.mark.parametrize("requests,spent", [(6, "0"), (0, ".01")])
def test_smoke_caps_block_before_request_or_reservation(tmp_path, monkeypatch, requests, spent):
    config = json.loads((smoke.OUT / "preflight.json").read_bytes())
    image = smoke.IMAGES["supported"].read_bytes()
    payload = {"model": smoke.MODEL, "max_completion_tokens": 300, "store": False,
               "response_format": {"type": "json_schema", "json_schema": smoke.EXERCISE_VISION_RESPONSE_SCHEMA},
               "messages": [{"role": "system", "content": smoke.EXERCISE_VISION_SYSTEM_PROMPT},
                            {"role": "user", "content": [{"type": "text", "text": smoke.EXERCISE_VISION_USER_PROMPT},
                              {"type": "image_url", "image_url": {"detail": "high", "url": "data:image/jpeg;base64," + smoke.base64.b64encode(image).decode()}}]}]}
    state = {"requests": requests, "conservativeSpentUsd": spent, "measuredUsageUsd": "0", "inFlight": False}
    (tmp_path / "preflight.json").write_text(json.dumps(config))
    (tmp_path / "budget-state.json").write_text(json.dumps(state))
    monkeypatch.setattr(smoke, "OUT", tmp_path)

    def forbidden_key():
        pytest.fail("Guard reached paid upstream path")

    monkeypatch.setattr(smoke, "api_key", forbidden_key)
    body = json.dumps(payload).encode()
    handler = smoke.BudgetProxy.__new__(smoke.BudgetProxy)
    handler.path = "/v1/chat/completions"
    handler.headers = {"Content-Length": str(len(body))}
    handler.rfile = io.BytesIO(body)
    replies = []
    handler.reply = lambda code, _body: replies.append(code)
    handler.do_POST()
    assert replies == [403]
    assert json.loads((tmp_path / "budget-state.json").read_bytes()) == state
    assert not (tmp_path / "attempts.jsonl").exists()
