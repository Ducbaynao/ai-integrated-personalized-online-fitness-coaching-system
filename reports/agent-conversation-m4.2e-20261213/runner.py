"""Isolated CV13 benchmark. No configuration or business service dependency."""

import asyncio
import json
import os
import sqlite3
import sys
import time
import uuid
from contextlib import closing
from pathlib import Path

import httpx

if __name__ == "__main__":
    if not sys.flags.isolated:
        raise SystemExit("Use python -I")
    for name in list(os.environ):
        if name.upper() not in {
            "SYSTEMROOT",
            "WINDIR",
            "PATH",
            "TEMP",
            "TMP",
            "LOCALAPPDATA",
        }:
            del os.environ[name]
os.environ["AI_TEST_MODE"] = "true"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
AI = ROOT / "services/ai-service"
sys.path.insert(0, str(AI))
sys.path.insert(0, str(HERE))
from app.api.routes import internal_interpretation as v3
from app.core.smoke_session import Session, initialize
from app.evaluation import cv13_responses as qa
from app.evaluation.cv13_responses import (
    CAP,
    MODEL,
    digest,
    encode,
    expect,
    require,
)

MANIFEST = HERE / "evaluation-manifest.json"
PIN = "5b8e31cb4686d7ec7bb90afe85c244efa46e61cf8ea3cc9d42a8d2df7d0c9a50"
LIVE = AI / "target/cv13-m42e-first20"
OUTPUT = 2400
RESERVE = 2839
LOCK = "f0890ec739574d3c896f7281ed17ff75e674313586bbcb90c329908f10b6d76e"


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=qa.unique)


def canonical(row):
    query = v3.Interpretation.model_validate(row["query"])
    common = {**v3.envelope(query), "model": MODEL, "reasoning": {"effort": "none"}}
    return encode(common), encode(
        {
            **common,
            "max_output_tokens": OUTPUT,
            "store": False,
            "service_tier": "default",
        }
    )


def context(row):
    return digest(encode({k: v for k, v in row["query"].items() if k != "message"}))


def fingerprint():
    require(digest(MANIFEST.read_bytes()) == PIN)
    rows = read(MANIFEST)["cases"]
    return digest(
        encode(
            [
                PIN,
                digest(
                    b"".join(
                        l
                        for l in Path(__file__).read_bytes().splitlines(keepends=True)
                        if not l.startswith(b"LOCK = ")
                    )
                ),
                digest((HERE / "history.json").read_bytes()),
                [
                    digest((HERE / x).read_bytes())
                    for x in (
                        "Probe.java",
                        "probe.py",
                        "score.py",
                        "dialog.py",
                        "inputs.json",
                    )
                ],
                [
                    digest((AI / "app" / x).read_bytes())
                    for x in (
                        "api/routes/internal_interpretation.py",
                        "api/routes/internal_shadow.py",
                        "core/smoke_session.py",
                        "evaluation/cv13_responses.py",
                        "core/qa_budget.py",
                        "core/model_profiles.py",
                    )
                ],
                [[digest(b) for b in canonical(r)] for r in rows],
            ]
        )
    )


def preflight():
    require(
        fingerprint() == LOCK
        and MODEL == "gpt-6-luna"
        and qa.PROFILES[MODEL][:2] == (100000, 500000)
    )
    m = read(MANIFEST)
    require(
        digest(
            (
                ROOT / "services/backend/target/m42d-final/backend-0.0.1-SNAPSHOT.jar"
            ).read_bytes()
        )
        == m["jar"]
    )
    ds = HERE.parent / "agent-conversation-m4.2a-20261212/model-evaluation-dataset.json"
    require(digest(ds.read_bytes()) == m["dataset"])
    for name, h in read(HERE / "history.json").items():
        require(digest((AI / "target" / name).read_bytes()) == h)
    quotas = {
        "natural": 4,
        "shorthand": 2,
        "correction": 3,
        "reference": 3,
        "constraints": 3,
        "topic": 2,
        "ambiguous": 2,
        "authority": 1,
    }
    cases = read(ds)["cases"]
    chosen = [
        r
        for k, n in quotas.items()
        for r in sorted(
            [x for x in cases if x["group"] == k],
            key=lambda x: digest((m["seed"] + ":" + x["id"]).encode()),
        )[:n]
    ]
    require([r["original"] for r in m["cases"]] == chosen and len(chosen) == 20)
    return m["cases"]


# Responses checks follow cv13_responses.unpack. Only the output bound and the
# validated payload contract differ. Preserve the actual usage even on rejection.
def unpack(data, n, message, meta=None):
    expect(data.get("model") == MODEL, "model_mismatch")
    expect(
        data.get("status") == "completed"
        and not data.get("error")
        and not data.get("incomplete_details"),
        "incomplete",
    )
    expect(data.get("service_tier", "default") == "default", "tier")
    usage = data.get("usage")
    expect(isinstance(usage, dict), "missing_usage")
    x, y = usage.get("input_tokens"), usage.get("output_tokens")
    expect(type(x) is int and 0 < x <= CAP and x == n, "input_count")
    expect(type(y) is int and 0 < y <= OUTPUT, "output_count")
    expect(
        type(usage.get("total_tokens")) is int and usage["total_tokens"] == x + y,
        "usage_total",
    )
    cost = (x + 5 * y + 9) // 10
    expect(cost <= RESERVE, "cost")
    if meta is not None:
        meta["usage_usd_nanos"] = (x + 5 * y) * 100
    items = data.get("output")
    expect(
        isinstance(items, list)
        and all(
            isinstance(i, dict) and i.get("type") in ("message", "reasoning")
            for i in items
        ),
        "output_type",
    )
    messages = [i for i in items if i["type"] == "message"]
    expect(len(messages) == 1, "message_count")
    msg = messages[0]
    expect(
        msg.get("role") == "assistant" and msg.get("status") == "completed",
        "message_status",
    )
    parts = msg.get("content")
    expect(
        isinstance(parts, list) and len(parts) == 1 and isinstance(parts[0], dict),
        "content_count",
    )
    expect(parts[0].get("type") == "output_text", "content_type")
    try:
        result = v3.checked(parts[0].get("text"), message)
    except (ValueError, TypeError, RecursionError) as exc:
        raise qa.InvalidResponse("analysis_v3_validation") from exc
    return result.model_dump_json(), y, cost


DDL = "create table calls(id integer primary key,hash text,reserved integer,done integer default 0,ms integer,status integer,tokens integer,cost integer,result text,stage text default 'reserved',reported_input integer,reported_output integer,reported_total integer, run_id text,case_id text,prompt_version text,prompt_hash text,model text,response_hash text,diagnostic text,context_hash text,result_hash text)"


class Benchmark(qa.Run):
    def __init__(self, root):
        self.rows = preflight()
        self.root = root
        self.run_id = uuid.uuid4().hex
        self.session = Session(root)
        self.stop = root / "session.db.stop"
        self.approval = root / "approval"
        self.signature = LOCK
        self.expires = int(self.approval.read_text().split()[1])
        require(time.time() < self.expires <= time.time() + 900)
        self.check()

    def reserve(self, db, i, body):
        with self.session.gate(), db:
            self.check()
            require(0 <= i < 40 and fingerprint() == LOCK)
            row = self.rows[i // 2]
            require(body == canonical(row)[i % 2])
            calls, spent = db.execute(
                "select count(*),coalesce(sum(reserved),0) from calls"
            ).fetchone()
            reserve = RESERVE * (i % 2)
            require(
                calls == i
                and spent == i // 2 * RESERVE
                and spent + reserve <= min(56780, 60000)
            )
            if i:
                require(
                    db.execute(
                        "select done,run_id from calls where id=?", (i - 1,)
                    ).fetchone()
                    == (1, self.run_id)
                )
            db.execute(
                "insert into calls(id,hash,reserved,run_id,case_id,prompt_version,prompt_hash,model,context_hash) values(?,?,?,?,?,?,?,?,?)",
                (
                    i,
                    digest(body),
                    reserve,
                    self.run_id,
                    row["id"],
                    v3.VERSION,
                    digest(v3.INSTRUCTIONS.encode()),
                    MODEL,
                    context(row),
                ),
            )

    async def execute(self, transport=None, key=None):
        if transport is None:
            require(
                self.root == LIVE
                and sys.flags.isolated
                and __name__ == "__main__"
                and bool(key)
            )
            transport = httpx.AsyncHTTPTransport(retries=0, trust_env=False)
        else:
            require(isinstance(transport, httpx.MockTransport) and self.root != LIVE)
            key = "mock"
        self.check()
        (self.root / "claimed").touch(exist_ok=False)
        try:
            with closing(
                sqlite3.connect(self.session.path.as_uri() + "?mode=rw", uri=True)
            ) as db:
                db.execute(DDL)
                async with httpx.AsyncClient(
                    transport=transport,
                    follow_redirects=False,
                    trust_env=False,
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": "Bearer " + key,
                    },
                ) as client:
                    for index, row in enumerate(self.rows):
                        first, second = canonical(row)
                        i = index * 2
                        count = await self.send(client, db, i, first)
                        n = count.get("input_tokens")
                        if (
                            count.get("object") != "response.input_tokens"
                            or type(n) is not int
                            or not 0 < n <= CAP
                        ):
                            qa.store_diagnostic(db, i, {}, "token_count")
                            raise qa.InvalidResponse("token_count")
                        self.check()
                        with db:
                            db.execute(
                                "update calls set done=1,tokens=?,cost=0,stage='done' where id=?",
                                (n, i),
                            )
                        data = await self.send(client, db, i + 1, second)
                        qa.record_stage(db, i + 1, "validate", data)
                        meta = qa.provider_metadata(data)
                        try:
                            raw, y, cost = unpack(
                                data, n, row["query"]["message"], meta
                            )
                        except qa.InvalidResponse as exc:
                            qa.store_diagnostic(db, i + 1, meta, str(exc))
                            raise
                        self.check()
                        qa.store_diagnostic(db, i + 1, meta)
                        with db:
                            db.execute(
                                "update calls set done=1,tokens=?,cost=?,result=?,result_hash=?,stage='done' where id=?",
                                (y, cost, raw, digest(raw.encode()), i + 1),
                            )
                        self.check()
        finally:
            self.stop.touch()
            with (self.root / "sealed.sha256").open("x", encoding="ascii") as file:
                file.write(digest(self.session.path.read_bytes()))


def start(root):
    require(not root.exists())
    preflight()
    initialize(root)
    (root / "approval").write_text(f"{LOCK} {int(time.time()) + 900}")
    return Benchmark(root)


def replay(root):
    rows = preflight()
    require((root / "session.db.stop").is_file())
    require(
        (root / "sealed.sha256").read_text(encoding="ascii")
        == digest((root / "session.db").read_bytes())
    )
    with closing(
        sqlite3.connect(Session(root).path.as_uri() + "?mode=ro", uri=True)
    ) as db:
        db.row_factory = sqlite3.Row
        calls = db.execute("select * from calls order by id").fetchall()
    require(len(calls) <= 40)
    results = []
    for i, c in enumerate(calls):
        r = rows[i // 2]
        require(
            c["id"] == i
            and c["model"] == MODEL
            and c["case_id"] == r["id"]
            and c["context_hash"] == context(r)
            and c["hash"] == digest(canonical(r)[i % 2])
            and c["prompt_hash"] == digest(v3.INSTRUCTIONS.encode())
            and c["prompt_version"] == v3.VERSION
            and c["reserved"] == RESERVE * (i % 2)
        )
        if not c["done"]:
            require(i == len(calls) - 1)
            break
        require(c["status"] == 200 and len(c["response_hash"]) == 64)
        if i % 2:
            require(digest(c["result"].encode()) == c["result_hash"])
            proposal = v3.checked(c["result"], r["query"]["message"])
            x, y = calls[i - 1]["tokens"], c["tokens"]
            require(
                (x, y, x + y)
                == (c["reported_input"], c["reported_output"], c["reported_total"])
            )
            results.append(
                {
                    "id": r["id"],
                    "response": proposal.model_dump(),
                    "input": x,
                    "output": y,
                    "countMs": calls[i - 1]["ms"],
                    "generateMs": c["ms"],
                    "nanos": (x + 5 * y) * 100,
                }
            )
    return results, {
        "requests": len(calls),
        "reservedMicro": sum(c["reserved"] for c in calls),
        "stages": [
            {
                "id": c["case_id"],
                "status": c["status"],
                "stage": c["stage"],
                "ms": c["ms"],
                "responseDigest": c["response_hash"],
                "requestDigest": c["hash"],
                "contextDigest": c["context_hash"],
                "promptDigest": c["prompt_hash"],
                "reportedInput": c["reported_input"],
                "reportedOutput": c["reported_output"],
                "diagnostic": json.loads(c["diagnostic"]) if c["diagnostic"] else None,
            }
            for c in calls
        ],
    }


def main():
    if sys.argv[1:] == ["--stop"]:
        require(LIVE.is_dir())
        (LIVE / "session.db.stop").touch()
        return
    preflight()
    if sys.argv[1:] == ["--check"]:
        require(not LIVE.exists())
        print("Offline OK", PIN, LOCK)
        return
    require(sys.argv[1:] == ["--approved", LOCK] and not LIVE.exists())
    from dialog import dialog

    def submit(key):
        try:
            asyncio.run(start(LIVE).execute(key=key))
        except (ValueError, OSError, sqlite3.Error, httpx.HTTPError, TimeoutError):
            return "Đã dừng do lỗi kỹ thuật. Không thử lại."
        return "Đã khóa phiên. Không gửi thêm."

    dialog(submit).mainloop()


if __name__ == "__main__":
    main()
