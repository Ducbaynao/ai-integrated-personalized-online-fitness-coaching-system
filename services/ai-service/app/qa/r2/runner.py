"""Offline by default. New operator approval only, one IB01 pair, no resume."""

import argparse
import json
import sys
import time
from functools import partial
from pathlib import Path

import httpx

from app.qa.ledger import INPUT, MODEL, OUTPUT, RESERVE, digest
from app.qa.preflight import sha
from app.qa.r2.diagnostics import CASE, SESSION, Stop
from app.qa.r2.session import Recovery, stream
from app.qa.responses_ic import bodies
from app.qa.runner_ic import ROOT, C, check

BASE = "7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2"
REPORT = C.parent / "agent-conversation-m4.2ic-recovery2-20261213"
MAN = REPORT / "recovery2-manifest.json"
LIVE = ROOT / "services/ai-service/target" / SESSION


def candidate():
    from app.qa.recovery_runner import verify as previous

    previous("1926140b0bbf4fca03bfc077ec9d87abebb154d8a03ac50db307102b72f26d28")
    old, qs = check(BASE)
    q = qs[CASE]
    order = [
        [CASE + "." + name, digest(body)]
        for name, body in zip(("count", "generation"), bodies(q), strict=True)
    ]
    if order != old["order"][:2]:
        raise Stop("BODY_DRIFT")
    files = [
        *Path(__file__).parent.glob("*.py"),
        Path(__file__).parents[2] / "core/qa_budget.py",
    ]
    return {
        "session": SESSION,
        "case": CASE,
        "base": BASE,
        "contract": "cv13-r2",
        "previous": "1926140b0bbf4fca03bfc077ec9d87abebb154d8a03ac50db307102b72f26d28",
        "order": order,
        "model": MODEL,
        "tier": "default",
        "input": INPUT,
        "output": OUTPUT,
        "count": 1,
        "generation": 1,
        "retry": 0,
        "deadlineSeconds": 30,
        "expirySeconds": 1200,
        "capNano": 3300000,
        "reserveNano": RESERVE,
        "prompt": old["prompt"],
        "schema": old["schema"],
        "snapshot": digest(q.model_dump(mode="json")),
        "hashes": {p.relative_to(ROOT).as_posix(): sha(p) for p in sorted(files)},
    }, q


def verify(pin):
    m, q = candidate()
    if sha(MAN) != pin or json.loads(MAN.read_bytes()) != m:
        raise Stop("MANIFEST_DRIFT")
    return m, q


def live(book, m, q):
    if (
        book.path != LIVE / "session.db"
        or LIVE.exists()
        or not sys.stdin.isatty()
        or not sys.stdout.isatty()
    ):
        raise Stop("SESSION_DENIED")
    print(SESSION, "IB01 only / Standard / 1+1 / $0.0033 / retry=0")
    if (
        input("Type APPROVE " + SESSION + " and approved SHA256: ")
        != "APPROVE " + SESSION + " " + book.pin
    ):
        raise Stop("APPROVAL_DENIED")
    expiry = time.time() + 1200
    from tkinter import Tk, simpledialog

    root = Tk()
    root.withdraw()
    try:
        key = simpledialog.askstring(
            SESSION, "IB01 · Khóa project QA riêng (Ctrl + V)", show="•", parent=root
        )
    finally:
        root.destroy()
    if (
        not key
        or not key.startswith("sk-proj-")
        or not key.isascii()
        or not key.isprintable()
        or any(c.isspace() for c in key)
    ):
        raise Stop("QA_DENIED")
    verify(book.pin)
    if time.time() >= expiry:
        raise Stop("APPROVAL_EXPIRED")
    LIVE.mkdir()
    book.live = True

    def grant(stage, body, deadline):
        if sha(MAN) != book.pin:
            raise Stop("MANIFEST_DRIFT")
        book.consume(stage, body, deadline)
        return key

    with httpx.Client(
        base_url="https://api.openai.com/v1/",
        trust_env=False,
        follow_redirects=False,
        transport=httpx.HTTPTransport(retries=0, trust_env=False),
    ) as client:
        book.execute(q, partial(stream, client, grant=grant), expiry, m["order"])


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("mode", choices=("preflight", "live", "stop", "replay"))
    cli.add_argument("pin")
    args = cli.parse_args()
    book = Recovery(LIVE / "session.db", args.pin)
    if args.mode == "stop":
        book.seal()
        return
    m, q = verify(args.pin)
    if args.mode == "preflight":
        print("OFFLINE PASS", SESSION, args.pin)
        return
    if args.mode == "live":
        live(book, m, q)
    for row in book.replay():
        path = book.trace(row["id"].split(".")[1])
        if path.with_suffix(".fallback").exists():
            path = path.with_suffix(".fallback")
        record = json.loads(path.read_bytes()) if path.exists() else {}
        print(
            row["id"], row["state"], record.get("stage"), record.get("reason"), record.get("usage")
        )


if __name__ == "__main__":
    try:
        main()
    except Stop as exc:
        raise SystemExit(exc.args[0]) from None
    # Final CLI boundary prevents accidental exposure of exception payloads.
    except Exception:  # noqa: BLE001
        raise SystemExit("STOPPED: inspect sanitized diagnostics and seal state") from None
