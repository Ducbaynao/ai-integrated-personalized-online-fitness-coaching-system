"""Operator-only CLI. No API route. A single fixed path for the future live run."""

import argparse
import getpass
import json
import sys
import time
import warnings
from functools import partial
from pathlib import Path

from app.api.routes.context_qa import Snapshot
from app.qa.dispatch_ic import Journal
from app.qa.export_ic import export
from app.qa.ledger import MODEL, RESERVE, Denied, digest, encode
from app.qa.preflight import sha, verify
from app.qa.provider import PROMPT, SCHEMA
from app.qa.responses_ic import audit, bodies, count, post, response

ROOT = Path(__file__).resolve().parents[4]
B = ROOT / "reports/agent-conversation-m4.2ib-20261213"
C = B.parent / "agent-conversation-m4.2ic-20261213"
MAN = C / "execution-manifest.json"
OLD = "e3d82132c27661d629192bf699c9aa3e422335512b7006c7ce96eb61e564a273"
JAR = ROOT / "services/backend/target/chat-qa-16253e1a3837.jar"
LIVE = ROOT / "services/ai-service/target/cv13-m42ic"
STAGES = ("count", "generation")


def candidate():
    audit()
    rows = verify(B, OLD)
    ctx = json.loads((B / "contexts.json").read_bytes())
    qs = {k: Snapshot(message=v, **ctx[k]) for k, v in rows.items()}
    order = [
        [k + "." + stage, digest(body)]
        for k, q in qs.items()
        for stage, body in zip(STAGES, bodies(q), strict=True)
    ]
    files = [
        *Path(__file__).parent.glob("*_ic.py"),
        Path(__file__).parents[1] / "rules/conversation.py",
        JAR,
        JAR.parents[1] / "qa/Replay.java",
        B / "labels.json",
        B / "dataset.json",
        B / "contexts.json",
    ]
    return {
        "session": "cv13-m42ic",
        "base": OLD,
        "model": MODEL,
        "ids": [MODEL],
        "tier": "default",
        "input": 16384,
        "output": 2400,
        "reserveNano": 20 * RESERVE,
        "capNano": 65000000,
        "retry": 0,
        "stopAfter": 3,
        "deadlineSeconds": 30,
        "prompt": digest(PROMPT),
        "schema": digest(SCHEMA),
        "order": order,
        "hashes": {p.relative_to(ROOT).as_posix(): sha(p) for p in sorted(files)},
    }, qs


def check(pin):
    m, qs = candidate()
    if sha(MAN) != pin or json.loads(MAN.read_bytes()) != m:
        raise Denied("drift")
    return m, qs


def run(book, qs, send):
    streak = 0
    try:
        for k, q in qs.items():
            check(book.pin)
            common, gen = bodies(q)
            n = book.send(k, "count", common, send, count)
            r = book.send(k, "generation", gen, send, partial(response, q=q, n=n))
            streak = streak + 1 if "answer" not in r else 0
            if streak >= 3:
                raise Denied("contract streak")
    finally:
        book.seal()


def save(book, qs, live):
    calls = book.replay()
    report = export(JAR, qs, json.loads((B / "labels.json").read_bytes()), calls, live)
    out = dict(mode="LIVE" if live else "FAKE", pin=book.pin, calls=calls, **report)
    path = book.path.with_suffix(".json")
    if not path.exists():
        with path.open("xb") as f:
            f.write(encode(out))
    print(len(calls), len(report["common"]["ids"]), path.name)
    return out


class LiveGrant:
    def __init__(self, book, key):
        if book.path != LIVE / "session.db":
            raise Denied("wrong ledger")
        self.book = book
        self._key = key

    def consume(self, stage, body, deadline):
        if sha(MAN) != self.book.pin:
            raise Denied("manifest")
        if self.book.path != LIVE / "session.db":
            raise Denied("ledger")
        self.book.consume(stage, body, deadline)
        return self._key


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["preflight", "stop", "live", "replay"])
    parser.add_argument("pin")
    args = parser.parse_args()
    book = Journal(LIVE / "session.db", args.pin)
    if args.mode == "stop":
        book.seal()
        return
    m, qs = check(args.pin)
    if args.mode == "preflight":
        print("PASS", sha(MAN), len(qs))
        return
    if args.mode == "live":
        if LIVE.exists() or not sys.stdin.isatty() or not sys.stdout.isatty():
            raise Denied("session")
        print("Operator approval required for cv13-m42ic gpt-6-luna Standard 20+20 $0.065 retry=0")
        if (
            input("Type APPROVE cv13-m42ic followed by approved SHA256: ")
            != "APPROVE cv13-m42ic " + args.pin
        ):
            raise Denied("approval")
        until = time.time() + 1200
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("Fresh isolated QA project only: ")
        if (
            not key.isascii()
            or not key.startswith("sk-proj-")
            or not key.isprintable()
            or time.time() >= until
        ):
            raise Denied("QA")
        check(args.pin)
        LIVE.mkdir()
        book.create(until, m["order"])
        try:
            run(book, qs, partial(post, grant=LiveGrant(book, key)))
        except (ValueError, KeyError, TypeError, RuntimeError, OSError):
            raise SystemExit("Stopped. Inspect sealed evidence before replay.") from None
    save(book, qs, True)


if __name__ == "__main__":
    # Run under the canonical module so responses_ic checks the same LiveGrant class.
    from importlib import import_module

    import_module("app.qa.runner_ic").main()
