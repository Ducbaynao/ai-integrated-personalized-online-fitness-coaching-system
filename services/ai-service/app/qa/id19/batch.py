"""One isolated sequence with a separate trace per request. Durable billing checkpoint precedes decoding and result commit."""

import json
import sqlite3
import time
from contextlib import suppress
from dataclasses import asdict

import httpx

from app.qa.dispatch_ic import Journal, writer
from app.qa.ledger import Denied, digest, encode
from app.qa.r2.diagnostics import Stop, Trace, observe, parse, structured
from app.qa.responses_ic import bodies, count


class Recovery(Journal):
    def trace(self, stage):
        return self.path.with_suffix("." + stage + ".json")

    def seal(self):
        self.halt.touch()
        with writer(self.lock, 65), writer(self.path, 5) as db:
            pin, phase = db.execute("select pin,phase from policy").fetchone()
            if pin != self.pin:
                raise Denied("digest")
            if phase == "sealed":
                return
            for stage, state in db.execute("select id,state from calls").fetchall():
                path = self.trace(stage)
                backup = path.with_suffix(".fallback")
                if backup.exists():
                    path = backup
                t = Trace(**json.loads(path.read_bytes())) if path.exists() else None
                if state != "completed":
                    if t and t.reason is None:
                        t.reason = "GLOBAL_STOP" if state == "reserved" else "INTERRUPTED"
                        t.decision = "STOP"
                        t.persist(path, time.monotonic() - t.durationMs / 1000)
                    final = (
                        "failed_verified"
                        if t and t.usage == "VERIFIED"
                        else "stopped"
                        if state == "reserved"
                        else "unknown_usage"
                    )
                    db.execute("update calls set state=? where id=?", (final, stage))
            db.execute("update policy set phase='sealed'")

    def guard(self, deadline, received=False):
        if self.halt.exists():
            raise Stop("GLOBAL_STOP")
        if time.time() >= deadline:
            raise Stop("DEADLINE_EXCEEDED_AFTER_RESPONSE" if received else "DEADLINE_EXCEEDED")

    def request(self, stage, body, q, send, n):
        t = Trace(stage, digest(body), count=n, session="cv13-m42id-19", case=self.case)
        path = self.trace(self.case + "." + stage)
        start = time.monotonic()
        if stage == "count":
            t.billing = "FREE"
            t.usage = "NOT_APPLICABLE"

        def persist():
            t.persist(path, start)

        def exchange(kind, payload, deadline):
            t.stage = "AUTHORIZATION"
            persist()
            self.guard(deadline)
            if not getattr(self, "live", False):
                self.consume(kind, payload, deadline)
            t.stage = "DISPATCH"
            t.dispatch = "AUTHORIZED"
            persist()
            self.guard(deadline)
            t.stage = "TRANSPORT"
            t.dispatch = "IN_FLIGHT"
            t.transport = "SENDING"
            persist()
            self.guard(deadline)
            try:
                with send(kind, payload, deadline) as resp:
                    t.http = resp.status_code
                    t.transport = "HEADERS"
                    buf = bytearray()
                    for chunk in resp.iter_bytes():
                        t.size += len(chunk)
                        if t.size > 65536:
                            raise Stop("RESPONSE_TOO_LARGE")
                        buf.extend(chunk)
                        if time.time() >= deadline:
                            break
            except httpx.TimeoutException:
                t.transport = "TIMEOUT"
                raise Stop("PARTIAL_TIMEOUT" if t.size else "TRANSPORT_TIMEOUT") from None
            except httpx.HTTPError:
                t.transport = "ERROR"
                raise Stop("TRANSPORT_ERROR") from None
            t.transport = "SUCCESS" if t.http == 200 else "HTTP_ERROR"
            t.dispatch = "RECEIVED"
            try:
                data = parse(t, buf)
            except Stop:
                if time.time() >= deadline:
                    t.stage = "DEADLINE"
                    raise Stop("DEADLINE_EXCEEDED_AFTER_RESPONSE") from None
                raise
            if kind == "count":
                t.stage = "COUNT"
                try:
                    t.count = count(data)
                except Denied:
                    raise Stop("INVALID_COUNT") from None
            else:
                observe(t, data)
            persist()
            t.stage = "DEADLINE"
            self.guard(deadline, True)
            return data, deadline

        def decode(pair):
            data, deadline = pair
            if stage == "generation":
                t.stage = "PRE_DECODE"
                persist()
            value = t.count if stage == "count" else structured(t, data, q)
            t.stage = "LEDGER_COMMIT"
            persist()
            self.guard(deadline, True)
            return value

        try:
            persist()
            if time.time() >= self.expiry:
                t.stage = "AUTHORIZATION"
                raise Stop("APPROVAL_EXPIRED")
            result = self.send(self.case, stage, body, exchange, decode)
            t.dispatch = "COMPLETED"
            t.stage = "DONE"
            t.decision = (
                "STOP_PARTIAL"
                if t.semantic == "PARTIAL"
                else "STOP_AFTER_IB20"
                if self.case == "IB20" and stage == "generation"
                else "VALIDATED"
                if stage == "generation"
                else "CONTINUE"
            )
            persist()
            return result
        # Last-resort QA boundary: persist a fixed code and rethrow without provider text.
        except Exception as exc:  # noqa: BLE001
            if isinstance(exc, Stop):
                code = exc.args[0]
            elif self.halt.exists():
                code = "GLOBAL_STOP"
            elif isinstance(exc, sqlite3.Error):
                code = (
                    "LEDGER_COMMIT_FAILED" if t.stage == "LEDGER_COMMIT" else "LEDGER_WRITE_FAILED"
                )
            elif isinstance(exc, Denied):
                code = (
                    "DEADLINE_EXCEEDED_AFTER_RESPONSE"
                    if t.dispatch == "RECEIVED"
                    else "AUTHORIZATION_DENIED"
                )
            else:
                code = "INTERNAL_ERROR"
            t.reason = code
            t.decision = "STOP"
            try:
                persist()
            except (Stop, OSError):
                # Preserve the primary code in an independent sink if atomic replacement failed.
                with suppress(OSError):
                    path.with_suffix(".fallback").write_bytes(encode(asdict(t)))
            raise Stop(code) from None

    def execute(self, qs, send, expiry, order):
        if list(qs) != [f"IB{i:02}" for i in range(2, 21)]:
            raise Stop("COHORT")
        expected = [
            [case + "." + kind, digest(body)]
            for case, q in qs.items()
            for kind, body in zip(("count", "generation"), bodies(q), strict=True)
        ]
        if expected != order:
            raise Stop("DIGEST_MISMATCH")
        self.expiry = expiry
        self.create(expiry, order)
        try:
            for case, q in qs.items():
                self.case = case
                common, gen = bodies(q)
                n = self.request("count", common, q, send, None)
                result = self.request("generation", gen, q, send, n)
                if result.get("status") != "VALID":
                    break
        finally:
            self.seal()
