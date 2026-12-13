"""Synthetic transport tests only. Never load the evaluation cases."""

import json
import time
from functools import partial

import httpx
import pytest

from app.api.routes.context_qa import Snapshot
from app.qa.id19.batch import Recovery
from app.qa.ledger import digest
from app.qa.r2.diagnostics import Stop
from app.qa.r2.fake import envelope, observation
from app.qa.r2.session import bodies, stream


@pytest.mark.parametrize("failure", ["none", "partial", "http", "drift"])
def test_synthetic_guards(tmp_path, failure):
    stub = Snapshot(
        version="cv13-context-qa1",
        message="Tại nhà.",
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
    slots = {f"IB{i:02}": stub for i in range(2, 21)}
    order = [
        [k + "." + s, digest(body)]
        for k in slots
        for s, body in zip(("count", "generation"), bodies(stub), strict=True)
    ]
    book = Recovery(tmp_path / "stub.db", "stub")
    seen = []

    def fake(req):
        seen.append(req.url.path)
        assert "Authorization" not in req.headers
        if req.url.path.endswith("input_tokens"):
            return httpx.Response(200, json={"input_tokens": 805})
        if failure == "http":
            return httpx.Response(500, json={})
        loc = "GYM" if failure == "partial" else "HOME"
        obj = {
            "operation": "INFORM",
            "intent": "INFORM",
            "scope": "PLAN",
            "domain": "WORKOUT",
            "clarification": False,
            "changes": [],
            "facts": [observation("location", loc, "Tại nhà")],
        }
        return httpx.Response(200, json=envelope(obj))

    with httpx.Client(
        transport=httpx.MockTransport(fake), base_url="http://127.0.0.1/v1/"
    ) as client:
        if failure == "drift":
            order.pop()
        try:
            book.execute(slots, partial(stream, client), time.time() + 120, order)
        except Stop:
            assert failure in {"http", "drift"}
        else:
            assert failure in {"none", "partial"}
    if failure == "drift":
        assert not seen and not book.path.exists()
        return
    rows = book.replay()
    assert book.halt.exists() and len(rows) == len(seen) == (38 if failure == "none" else 2)
    assert sum(r["reservedNano"] for r in rows) <= 61712000
    for r in rows:
        trace = json.loads(book.trace(r["id"]).read_bytes())
        assert trace["case"] == r["id"].split(".")[0]
    if failure == "partial":
        assert rows[-1]["result"]["status"] == "PARTIAL"
    if failure == "http":
        assert rows[-1]["state"] != "completed"
