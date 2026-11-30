"""Testbed-only HTTP delay proxy for UAT Cancel testing (QA-MOB-06).

Forwards all requests from --listen-host:--listen-port to --upstream-url,
injecting a controlled sleep ONLY on POST requests matching --match-path.
Never imported by production backend or AI service runtime code.
"""

from __future__ import annotations

import argparse
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
}


class DelayProxyHandler(BaseHTTPRequestHandler):
    """Forwards HTTP requests to FastAPI with optional testbed turn latency."""

    def __init__(
        self,
        *args,
        upstream_url: str,
        delay_seconds: float,
        match_path: str,
        **kwargs,
    ) -> None:
        self.upstream_url = upstream_url.rstrip("/")
        self.delay_seconds = delay_seconds
        self.match_path = match_path
        super().__init__(*args, **kwargs)

    def _forward(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if self.command == "POST" and parsed.path == self.match_path and self.delay_seconds > 0:
            self.log_message(
                "Injecting controlled testbed delay=%.2fs on %s %s",
                self.delay_seconds,
                self.command,
                parsed.path,
            )
            time.sleep(self.delay_seconds)

        content_length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(content_length) if content_length > 0 else None

        headers = {
            k: v
            for k, v in self.headers.items()
            if k.lower() not in HOP_BY_HOP_HEADERS
        }
        target_url = f"{self.upstream_url}{self.path}"
        req = urllib.request.Request(target_url, data=body, headers=headers, method=self.command)

        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                status = resp.status
                resp_headers = list(resp.headers.items())
                resp_body = resp.read()
        except urllib.error.HTTPError as exc:
            status = exc.code
            resp_headers = list(exc.headers.items()) if exc.headers else []
            resp_body = exc.read()
        except urllib.error.URLError as exc:
            msg = f"UAT delay proxy upstream error: {exc.reason}".encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            try:
                self.wfile.write(msg)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        try:
            self.send_response(status)
            for key, value in resp_headers:
                if key.lower() not in HOP_BY_HOP_HEADERS:
                    self.send_header(key, value)
            self.send_header("Content-Length", str(len(resp_body)))
            self.end_headers()
            if self.command != "HEAD" and resp_body:
                self.wfile.write(resp_body)
        except (BrokenPipeError, ConnectionResetError):
            self.log_message("Client closed connection before proxy finished response for %s", self.path)

    def do_GET(self) -> None:
        self._forward()

    def do_POST(self) -> None:
        self._forward()

    def do_PUT(self) -> None:
        self._forward()

    def do_PATCH(self) -> None:
        self._forward()

    def do_DELETE(self) -> None:
        self._forward()

    def do_OPTIONS(self) -> None:
        self._forward()

    def do_HEAD(self) -> None:
        self._forward()

    def log_message(self, format: str, *args) -> None:
        sys.stderr.write(f"[delay_proxy] {format % args}\n")
        sys.stderr.flush()


def main() -> None:
    parser = argparse.ArgumentParser(description="UAT-only controlled delay proxy")
    parser.add_argument("--listen-host", default="127.0.0.1")
    parser.add_argument("--listen-port", type=int, default=18001)
    parser.add_argument("--upstream-url", default="http://127.0.0.1:18000")
    parser.add_argument("--delay-seconds", type=float, default=0.0)
    parser.add_argument("--match-path", default="/internal/v1/agent/turns")
    args = parser.parse_args()

    handler_cls = partial(
        DelayProxyHandler,
        upstream_url=args.upstream_url,
        delay_seconds=max(0.0, args.delay_seconds),
        match_path=args.match_path,
    )
    server = ThreadingHTTPServer((args.listen_host, args.listen_port), handler_cls)
    sys.stderr.write(
        f"[delay_proxy] listening on http://{args.listen_host}:{args.listen_port} -> "
        f"{args.upstream_url} (delay={args.delay_seconds}s on POST {args.match_path})\n"
    )
    sys.stderr.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
