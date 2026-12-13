"""Explicit offline check requiring pinned I-C JAR. No external HTTP."""

import json
import tempfile
import time
from functools import partial
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread

import httpx

from app.qa.ledger import RESERVE, digest, encode
from app.qa.recovery_runner import MAN, REPORT, Recovery, sha, stream, verify


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.seen.append((self.path, digest(data), "Authorization" in self.headers))
        self.send_response(200)
        self.end_headers()
        if self.path == "/v1/responses/input_tokens":
            self.wfile.write(encode({"input_tokens": 805}))
            return
        proposal = {
            "domain": "WORKOUT",
            "scope": "PLAN",
            "intent": "CREATE",
            "operation": "CREATE",
            "clarification": True,
            "changes": [],
            "facts": [
                {
                    "name": "days",
                    "value": "35",
                    "negative": False,
                    "corrected": False,
                    "evidence": "5 tuần",
                }
            ],
        }
        self.wfile.write(
            encode(
                {
                    "status": "completed",
                    "model": "gpt-6-luna",
                    "service_tier": "default",
                    "usage": {"input_tokens": 805, "output_tokens": 100, "total_tokens": 905},
                    "output": [
                        {"type": "reasoning"},
                        {
                            "type": "message",
                            "role": "assistant",
                            "content": [{"type": "output_text", "text": json.dumps(proposal)}],
                        },
                    ],
                }
            )
        )


def run(pin):
    m, q = verify(pin)
    with tempfile.TemporaryDirectory() as tmp, HTTPServer(("127.0.0.1", 0), Fixture) as server:
        book = Recovery(Path(tmp) / "session.db", pin)
        server.seen = []
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with httpx.Client(
                base_url=f"http://127.0.0.1:{server.server_port}/v1/",
                trust_env=False,
                transport=httpx.HTTPTransport(retries=0, trust_env=False),
            ) as client:
                book.execute(q, partial(stream, client), time.time() + 60, m["order"])
        finally:
            server.shutdown()
            thread.join()
        assert server.seen == [
            ("/v1/responses/input_tokens", m["order"][0][1], False),
            ("/v1/responses", m["order"][1][1], False),
        ]
        original = sha(book.path)
        a = book.replay()
        assert a == book.replay() and sha(book.path) == original
        assert [row["state"] for row in a] == ["completed", "completed"]
        assert sum(row["reservedNano"] for row in a) == RESERVE
        assert a[1]["result"]["answer"]["facts"][0]["value"] == "35"
        return {
            "mode": "FAKE_LOOPBACK",
            "manifest": pin,
            "ledger": original,
            "requests": server.seen,
            "trace": [json.loads(book.trace(s).read_bytes()) for s in ("count", "generation")],
        }


if __name__ == "__main__":
    out = run(sha(MAN))
    (REPORT / "offline-http.json").write_bytes(encode(out))
    print("IB01 LOOPBACK PASS", out["manifest"])
