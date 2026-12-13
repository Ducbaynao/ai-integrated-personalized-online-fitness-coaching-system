"""Offline by default. New operator approval only, IB02 to IB20, no resume."""

import argparse
import json
import sys
import time
from functools import partial
from pathlib import Path

import httpx

from app.qa.id19.batch import Recovery
from app.qa.ledger import INPUT, MODEL, OUTPUT, RESERVE, digest
from app.qa.preflight import sha
from app.qa.r2.diagnostics import Stop
from app.qa.r2.session import stream
from app.qa.responses_ic import bodies
from app.qa.runner_ic import ROOT, C, check

SESSION = "cv13-m42id-19"
BASE = "7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2"
REPORT = C.parent / "agent-conversation-m4.2id-20261213"
MAN = REPORT / "execution-manifest.json"
LIVE = ROOT / "services/ai-service/target" / SESSION


def candidate():
    from app.qa.r2.runner import verify as previous

    previous("4a9e42185a33f5e6fb78c0c98e6eb4f88cb4f8217465a2552ef5b5c626b082bc")
    old, qs = check(BASE)
    qs = {k: v for k, v in qs.items() if k != "IB01"}
    order = [
        [case + "." + kind, digest(body)]
        for case, q in qs.items()
        for kind, body in zip(("count", "generation"), bodies(q), strict=True)
    ]
    if (
        order != old["order"][2:]
        or list(qs) != [f"IB{i:02}" for i in range(2, 21)]
        or RESERVE * 19 != 61712000
    ):
        raise Stop("DRIFT")
    b = ROOT / "services/backend"
    files = [
        *Path(__file__).parent.glob("*.py"),
        b / "target/chat-qa-f97fe42da96a.jar",
        *b.glob("src/qa-id/java/**/*.java"),
        b / "qa/build_id.py",
    ]
    return {
        "session": SESSION,
        "base": BASE,
        "r2": "4a9e42185a33f5e6fb78c0c98e6eb4f88cb4f8217465a2552ef5b5c626b082bc",
        "contract": "cv13-r2",
        "order": order,
        "model": MODEL,
        "tier": "default",
        "input": INPUT,
        "output": OUTPUT,
        "count": 19,
        "generation": 19,
        "retry": 0,
        "deadlineSeconds": 30,
        "expirySeconds": 1200,
        "capNano": 62000000,
        "reserveNano": 19 * RESERVE,
        "prompt": old["prompt"],
        "schema": old["schema"],
        "stop": "FIRST_ERROR_OR_PARTIAL",
        "hashes": {p.relative_to(ROOT).as_posix(): sha(p) for p in sorted(files)},
    }, qs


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
    print(SESSION, "IB02-20 / Standard / 19+19 / $0.062 / retry=0")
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
            SESSION, "IB02-20 · Khóa project QA riêng (Ctrl + V)", show="•", parent=root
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
        path = book.trace(row["id"])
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
