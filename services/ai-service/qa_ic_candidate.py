"""Independent provider fixtures. Never use the live directory."""

import json
import os
import time
from functools import partial
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import httpx
import pytest

from app.qa.dispatch_ic import Journal
from app.qa.ledger import MODEL, Denied, encode
from app.qa.responses_ic import bodies, post
from app.qa.runner_ic import MAN, C, check, run, save, sha


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["content-length"]))
        self.server.seen.append((self.path, raw))
        buf = encode({"input_tokens": 510} if self.path.endswith("/input_tokens") else envelope())
        self.send_response(200)
        self.end_headers()
        self.wfile.write(buf)


def test_export(tmp_path):
    m, qs = check(sha(MAN))
    book = Journal(tmp_path / "offline.db", sha(MAN))
    book.create(time.time() + 90, m["order"])
    with HTTPServer(("127.0.0.1", 0), Fixture) as http:
        http.seen = []
        thread = Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            run(book, qs, partial(post, port=http.server_port))
        finally:
            http.shutdown()
            thread.join()
        assert http.seen == [
            ("/v1/responses" + suffix, encode(body))
            for q in qs.values()
            for suffix, body in zip(["/input_tokens", ""], bodies(q), strict=True)
        ]
    result = save(book, qs, False)
    assert len(result["calls"]) == 40 and all(len(x) == 20 for x in result["arms"].values())
    assert result["common"]["ids"]
    if os.getenv("IC_EVIDENCE") == "offline":
        (C / "offline.json").write_bytes(encode(result))


def test_controlled(tmp_path, monkeypatch):
    import app.qa.runner_ic as cli
    from app.qa.ledger import digest

    monkeypatch.setattr(cli, "LIVE", tmp_path)
    m, qs = check(sha(MAN))
    j = Journal(tmp_path / "session.db", sha(MAN))
    j.create(time.time() + 60, m["order"])
    seen = []

    def handler(request):
        assert request.url.host == "api.openai.com"
        assert request.headers["authorization"] == "Bearer synthetic"
        seen.append(digest(json.loads(request.content)))
        data = envelope()
        data["output"][1]["content"][0]["text"] = "{}"
        return httpx.Response(200, json={"input_tokens": 510} if len(seen) % 2 else data)

    monkeypatch.setattr(httpx, "HTTPTransport", lambda **kw: httpx.MockTransport(handler))
    send = partial(post, grant=cli.LiveGrant(j, "synthetic"))
    with pytest.raises(Denied):
        send("count", {}, time.time() + 5)
    with pytest.raises(Denied, match="contract streak"):
        run(j, qs, send)
    assert seen == [x[1] for x in m["order"][:6]]
    assert len(j.replay()) == 6
    with pytest.raises(Denied):
        check("wrong")
    with pytest.raises(Denied):
        post("count", {}, time.time() + 10)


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
