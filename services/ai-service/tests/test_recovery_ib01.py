import json
import multiprocessing
import os
import sqlite3
import time
from functools import partial

import httpx
import pytest

from app.api.routes.context_qa import Snapshot
from app.qa.ledger import MODEL, RESERVE, digest
from app.qa.recovery_diagnostics import Stop
from app.qa.recovery_session import Recovery, bodies, stream

CANARY = "NEVER_RECORD_this_SENSITIVE_SENTINEL"
Q = Snapshot(
    version="cv13-context-qa1",
    message="Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.",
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
ORDER = [[f"IB01.{s}", digest(b)] for s, b in zip(("count", "generation"), bodies(Q), strict=True)]
# name stage code usage
FAULTS = """
normal DONE OK VERIFIED
provider ENVELOPE PROVIDER_ERROR VERIFIED
reasoning DONE OK VERIFIED
400 HTTP HTTP_400 UNAVAILABLE
401 HTTP HTTP_401 UNAVAILABLE
403 HTTP HTTP_403 UNAVAILABLE
429 HTTP HTTP_429 UNAVAILABLE
500 HTTP HTTP_500 UNAVAILABLE
reject HTTP PROVIDER_SCHEMA_REJECTED UNAVAILABLE
timeout TRANSPORT TRANSPORT_TIMEOUT UNAVAILABLE
partial TRANSPORT PARTIAL_TIMEOUT UNAVAILABLE
network TRANSPORT TRANSPORT_ERROR UNAVAILABLE
model MODEL MODEL_MISMATCH OBSERVED
snapshot MODEL MODEL_MISMATCH OBSERVED
tier TIER SERVICE_TIER_MISMATCH OBSERVED
absentTier TIER SERVICE_TIER_MISMATCH OBSERVED
missing USAGE USAGE_MISSING UNAVAILABLE
delta USAGE INPUT_COUNT_MISMATCH INCONSISTENT
cap USAGE OUTPUT_TOKEN_LIMIT INCONSISTENT
total USAGE USAGE_INCONSISTENT INCONSISTENT
multiple DECODER MULTIPLE_ASSISTANT_MESSAGES VERIFIED
tool DECODER UNEXPECTED_OUTPUT_ITEM VERIFIED
refusal DECODER RESPONSE_REFUSAL VERIFIED
empty DECODER EMPTY_OUTPUT VERIFIED
incomplete ENVELOPE RESPONSE_INCOMPLETE VERIFIED
truncated ENVELOPE RESPONSE_TRUNCATED VERIFIED
json JSON INVALID_RESPONSE_JSON UNAVAILABLE
schema SCHEMA INVALID_STRUCTURED_OUTPUT VERIFIED
domain SEMANTIC DOMAIN_VALIDATION_FAILED VERIFIED
scope SEMANTIC SCOPE_VALIDATION_FAILED VERIFIED
evidence SEMANTIC EVIDENCE_INVALID VERIFIED
field SEMANTIC SEMANTIC_FIELD_CONFLICT VERIFIED
oversize TRANSPORT RESPONSE_TOO_LARGE UNAVAILABLE
stop DEADLINE GLOBAL_STOP VERIFIED
late DEADLINE DEADLINE_EXCEEDED_AFTER_RESPONSE VERIFIED
commit LEDGER_COMMIT LEDGER_COMMIT_FAILED VERIFIED
"""
MATRIX = [tuple(row.split()) for row in FAULTS.strip().splitlines()]


class Partial(httpx.SyncByteStream):
    def __iter__(self):
        yield CANARY.encode()
        raise httpx.ReadTimeout(CANARY)


def fixture(f):
    obj = {
        "domain": "WORKOUT",
        "scope": "PLAN",
        "operation": "CREATE",
        "intent": "CREATE",
        "clarification": True,
        "facts": [],
        "changes": [],
    }

    def fact(name, value, evidence):
        return {
            "name": name,
            "value": value,
            "evidence": evidence,
            "corrected": False,
            "negative": False,
        }

    if f == "schema":
        obj["unknown"] = CANARY
    if f == "domain":
        obj.update(domain="MEALS", intent="UPDATE")
    if f == "scope":
        obj.update(intent="UPDATE")
    if f in ("evidence", "field"):
        obj["facts"] = [fact("days", "99", CANARY if f == "evidence" else "5 tuần")]
    msg = {
        "type": "message",
        "role": "assistant",
        "content": [{"type": "output_text", "text": json.dumps(obj)}],
    }
    usage = {"input_tokens": 805, "output_tokens": 100, "total_tokens": 905}
    r = {
        "status": "completed",
        "model": MODEL,
        "service_tier": "default",
        "usage": usage,
        "output": [msg],
    }
    if f == "provider":
        r.update(error={"message": CANARY, "code": CANARY}, status="failed")
    if f == "reasoning":
        r["output"].insert(0, {"type": "reasoning", "content": CANARY})
    if f == "multiple":
        r["output"].append(msg)
    if f == "tool":
        r["output"].append({"type": "function_call"})
    if f == "empty":
        r["output"] = []
    if f == "refusal":
        msg["content"] = [{"type": "refusal", "refusal": CANARY}]
    if f == "model":
        r["model"] = CANARY
    if f == "snapshot":
        r["model"] = MODEL + "-2099-01-01"
    if f == "tier":
        r["service_tier"] = "priority"
    if f == "absentTier":
        del r["service_tier"]
    if f == "missing":
        del r["usage"]
    if f == "delta":
        usage.update(input_tokens=806, total_tokens=906)
    if f == "cap":
        usage.update(output_tokens=2401, total_tokens=3206)
    if f == "total":
        usage.update(total_tokens=999)
    if f in ("incomplete", "truncated"):
        r["status"] = "incomplete"
        if f == "truncated":
            r["incomplete_details"] = {"reason": "max_output_tokens"}
    return r


def exercise(book, f, seen):
    def handle(req):
        seen.append(req.url.path)
        if req.url.path.endswith("input_tokens"):
            return httpx.Response(200, json={"input_tokens": 805})
        if f.isdigit() or f == "reject":
            error = {
                "message": CANARY,
                "code": "invalid_json_schema" if f == "reject" else CANARY,
                "type": CANARY,
                "param": CANARY,
            }
            return httpx.Response(400 if f == "reject" else int(f), json={"error": error})
        if f == "timeout":
            raise httpx.ReadTimeout(CANARY)
        if f == "partial":
            return httpx.Response(200, stream=Partial())
        if f == "network":
            raise httpx.ConnectError(CANARY)
        if f == "oversize":
            return httpx.Response(200, content=CANARY.encode() * 5000)
        if f == "json":
            return httpx.Response(200, content=CANARY.encode())
        if f == "stop":
            book.halt.touch()
        if f == "commit":
            db = sqlite3.connect(book.path)
            db.execute(
                "create trigger fault before update on calls when new.state='completed' begin select raise(abort,'failed');end"
            )
            db.close()
        if f == "late":
            time.sleep(0.3)
        return httpx.Response(200, json=fixture(f))

    q = Q.model_copy(
        update={"domain": "WORKOUT"}
        if f == "domain"
        else {"scope": "SESSION"}
        if f == "scope"
        else {}
    )
    order = [
        [f"IB01.{s}", digest(b)] for s, b in zip(("count", "generation"), bodies(q), strict=True)
    ]
    with httpx.Client(
        transport=httpx.MockTransport(handle), base_url="http://127.0.0.1/v1/"
    ) as client:
        book.execute(q, partial(stream, client), time.time() + (0.2 if f == "late" else 60), order)


def inspect(book, seen, stage, code, usage):
    rows = book.replay()
    assert rows == book.replay() and len(rows) == 2 and book.halt.exists()
    assert seen == ["/v1/responses/input_tokens", "/v1/responses"]
    assert sum(x["reservedNano"] for x in rows) == RESERVE
    t = json.loads(book.trace("generation").read_bytes())
    assert t["stage"] == stage and t["reason"] == (None if code == "OK" else code)
    assert t["usage"] == usage and t["count"] == 805
    assert (t["upperNano"] == 150625) == (usage == "VERIFIED")
    assert t["decision"] == ("STOP_AFTER_IB01" if code == "OK" else "STOP")
    assert (rows[-1]["result"] is not None) == (code == "OK")
    for path in book.path.parent.glob("session.*"):
        assert CANARY.encode() not in path.read_bytes()
    if code == "INPUT_COUNT_MISMATCH":
        assert t["delta"] == 1 and t["reportedInput"] == 806
    if code == "PARTIAL_TIMEOUT":
        assert t["size"] > 0 and t["http"] == 200
    if code == "MODEL_MISMATCH":
        assert t["model"] == "OTHER"
    return t


@pytest.mark.parametrize(("f", "stage", "code", "usage"), MATRIX)
def test_fault(tmp_path, f, stage, code, usage):
    book = Recovery(tmp_path / "session.db", "fake")
    seen = []
    if code == "OK":
        exercise(book, f, seen)
    else:
        with pytest.raises(Stop, match="^" + code + "$"):
            exercise(book, f, seen)
    diag = inspect(book, seen, stage, code, usage)
    if f == "reject":
        assert diag["errorCode"] == "invalid_json_schema" and diag["parameter"] == "OTHER"
    if f == "field":
        assert diag["semantic"] == "PARTIAL"
    if f == "commit":
        assert diag["semantic"] == "VALID" and book.replay()[-1]["state"] == "failed_verified"
    if f == "reasoning":
        assert diag["decoder"] == "OK" and diag["schema"] == "OK"


def crash(path):
    import app.qa.recovery_session as mod

    def interrupt(*args):
        os._exit(27)

    mod.structured = interrupt
    exercise(Recovery(path, "fake"), "normal", [])


def test_crash(tmp_path):
    book = Recovery(tmp_path / "session.db", "fake")
    child = multiprocessing.get_context("spawn").Process(target=crash, args=(book.path,))
    child.start()
    child.join(20)
    assert child.exitcode == 27
    book.seal()
    rows = book.replay()
    t = json.loads(book.trace("generation").read_bytes())
    assert t["decision"] == "STOP" and t["reason"] == "INTERRUPTED"
    assert t["usage"] == "VERIFIED" and t["stage"] == "PRE_DECODE"
    assert t["upperNano"] == 150625 and rows[-1]["result"] is None
    assert rows[-1]["state"] == "failed_verified" and len(rows) == 2
    assert rows[0]["reservedNano"] == RESERVE and CANARY not in str(t)


def test_expired(tmp_path):
    book = Recovery(tmp_path / "session.db", "fake")
    with pytest.raises(Stop, match="APPROVAL_EXPIRED"):
        book.execute(Q, lambda *_: pytest.fail("outbound"), time.time() - 1, ORDER)
    assert book.replay() == []
    t = json.loads(book.trace("count").read_bytes())
    assert t["stage"] == "AUTHORIZATION" and t["dispatch"] == "NOT_SENT"
    assert t["decision"] == "STOP" and t["usage"] == "NOT_APPLICABLE"
    assert t["reason"] == "APPROVAL_EXPIRED" and CANARY not in str(t)


def test_error_during_diagnostic(monkeypatch, tmp_path):
    from app.qa.recovery_diagnostics import Trace

    book = Recovery(tmp_path / "session.db", "fake")
    original = Trace.persist

    def inject(self, path, start):
        if self.reason == "HTTP_403":
            raise OSError(CANARY)
        return original(self, path, start)

    monkeypatch.setattr(Trace, "persist", inject)
    seen = []
    with pytest.raises(Stop, match="^HTTP_403$"):
        exercise(book, "403", seen)
    rows = book.replay()
    assert len(seen) == 2 and rows[-1]["result"] is None
    assert rows[0]["reservedNano"] == RESERVE and rows[-1]["state"] == "unknown_usage"
    fallback = book.trace("generation").with_suffix(".fallback").read_bytes()
    diag = json.loads(fallback)
    assert diag["reason"] == "HTTP_403" and diag["stage"] == "HTTP"
    assert diag["usage"] == "UNAVAILABLE" and diag["decision"] == "STOP"
    assert CANARY.encode() not in fallback


def test_order_digest(tmp_path):
    book = Recovery(tmp_path / "session.db", "fake")
    with pytest.raises(Stop, match="DIGEST_MISMATCH"):
        book.execute(
            Q, lambda *_: pytest.fail("unexpected dispatch"), time.time() + 10, ORDER + ORDER
        )
    assert not book.path.exists()


def test_mock_grant(tmp_path):
    book = Recovery(tmp_path / "session.db", "fake")
    book.live = True
    seen = []

    def grant(stage, body, deadline):
        book.consume(stage, body, deadline)
        return CANARY

    def handler(req):
        assert req.headers["authorization"] == "Bearer " + CANARY
        seen.append(req.url.path)
        assert req.url.host == "api.openai.com"
        return httpx.Response(
            200, json={"input_tokens": 805} if len(seen) == 1 else fixture("normal")
        )

    with httpx.Client(
        transport=httpx.MockTransport(handler), base_url="https://api.openai.com/v1/"
    ) as client:
        book.execute(Q, partial(stream, client, grant=grant), time.time() + 60, ORDER)
    inspect(book, seen, "DONE", "OK", "VERIFIED")
    from app.qa.ledger import Denied

    with pytest.raises(Denied):
        grant("generation", bodies(Q)[1], time.time() + 30)
    with pytest.raises(FileExistsError):
        book.execute(Q, lambda *_: pytest.fail("unexpected dispatch"), time.time() + 60, ORDER)
