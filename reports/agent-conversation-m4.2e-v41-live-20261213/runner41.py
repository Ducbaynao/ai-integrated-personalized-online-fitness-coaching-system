"""M4.2E B only. Derived from Recovery B, using the same guarded HTTP boundary."""

import asyncio
import os
import sqlite3
import sys
import time
import uuid
from contextlib import closing
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
REC = HERE.parent / "agent-conversation-m4.2e-recovery-20261213"
V = HERE.parent / "agent-conversation-m4.2e-contract-v4-20261213"
if __name__ == "__main__":
    if not sys.flags.isolated:
        raise SystemExit("Use -I")
    for k in list(os.environ):
        if k.upper() not in {
            "SYSTEMROOT",
            "WINDIR",
            "PATH",
            "TEMP",
            "TMP",
            "LOCALAPPDATA",
        }:
            del os.environ[k]
os.environ["AI_TEST_MODE"] = "true"
sys.path[:0] = [
    str(HERE),
    str(HERE.parent / "agent-conversation-m4.2e-field-validation-20261213"),
    str(HERE.parent / "agent-conversation-m4.2e-v4-live-20261213"),
    str(REC),
    str(V),
    str(HERE.parents[1] / "services/ai-service"),
]
import contract
import fields
import recovery as r
from recovery import (
    CAP,
    MODEL,
    OUTPUT,
    RESERVE,
    Session,
    digest,
    encode,
    expect,
    initialize,
    orig,
    qa,
    require,
)
from schema_check import check_schema

import scoring41 as lanes

PREV = HERE.parent / "agent-conversation-m4.2e-v4-live-20261213"
W = fields.Path(fields.__file__).parent
LIVE = orig.LIVE.with_name("cv13-m42e-v41-b")
MANIFEST = HERE / "manifest-v41.json"
LOCK = digest(MANIFEST.read_bytes()) if MANIFEST.exists() else ""
read = orig.read


def canonical(row):
    query = row["query"]
    require(query["version"] == fields.VERSION)
    contract.Query.model_validate(dict(query, version=contract.VERSION))
    common = {
        "input": encode(query).decode(),
        "instructions": fields.PROMPT,
        "text": {
            "format": {
                "type": "json_schema",
                "name": "plan_v41",
                "strict": True,
                "schema": fields.SCHEMA,
            }
        },
        "model": MODEL,
        "reasoning": {"effort": "none"},
    }
    return encode(common), encode(
        {
            **common,
            "max_output_tokens": OUTPUT,
            "store": False,
            "service_tier": "default",
        }
    )


def context(row):
    return digest(encode(row["query"]))


def rows():
    require(digest(orig.MANIFEST.read_bytes()) == orig.PIN)
    cases = read(orig.MANIFEST)["cases"]
    for c in cases:
        c["query"]["version"] = "cv13-v4.1"
    return cases


def describe():
    cases = rows()
    snaps = read(PREV / "snapshots.json")
    require(len(cases) == len(snaps) == 20)
    for c, z in zip(cases, snaps, strict=True):
        require(
            dict(z["query"], version="cv13-v4.1") == c["query"]
            and not z["hybrid"]["called"]
        )
    require(
        [c["id"] for c in cases]
        == [
            "QA02",
            "QA10",
            "QA01",
            "QA04",
            "QA18",
            "QA17",
            "QA21",
            "QA20",
            "QA26",
            "QA28",
            "QA31",
            "QA32",
            "QA40",
            "QA39",
            "QA38",
            "QA45",
            "QA47",
            "QA52",
            "QA53",
            "QA55",
        ]
    )
    schema = fields.SCHEMA
    require(schema == read(W / "schema-4.1.json"))
    require(
        qa.BASE == "https://api.openai.com/v1/responses"
        and qa.COUNT == qa.BASE + "/input_tokens"
    )
    require(
        (MODEL, CAP, OUTPUT, RESERVE) == ("gpt-6-luna", 16384, 2400, 2839)
        and qa.PROFILES[MODEL][:2] == (100000, 500000)
    )
    paths = [HERE / n for n in ("runner41.py", "scoring41.py", "export41.py")]
    paths += [
        W / n for n in ("fields.py", "adaptive21.py", "schema-4.1.json", "policy.json")
    ]
    paths += [
        PREV / n
        for n in ("signals.py", "lanes.py", "schema_check.py", "snapshots.json")
    ]
    paths += [
        V / n
        for n in (
            "mapping.json",
            "mapping.sha256",
            "contract.py",
            "language.py",
            "compare_v4.py",
            "schema.json",
        )
    ]
    paths += [
        REC / n
        for n in ("adaptive.py", "recovery.py", "recovery_dialog.py", "diagnostics.py")
    ]
    paths += [r.OLD / n for n in ("runner.py", "score.py", "probe.py")]
    paths += [
        orig.AI / "app" / n
        for n in (
            "api/routes/internal_shadow.py",
            "api/routes/internal_interpretation.py",
            "core/qa_budget.py",
            "core/model_profiles.py",
            "core/smoke_session.py",
            "evaluation/cv13_responses.py",
        )
    ]
    return {
        "source": orig.PIN,
        "prior": digest((PREV / "manifest-v4.json").read_bytes()),
        "dataset": "685409d4fc2b9c581634f26ce63141995818530d01ed03504af920667a8c2cfa",
        "schema": digest(encode(schema)),
        "compatibility": check_schema(schema),
        "prompt": digest(fields.PROMPT.encode()),
        "model": MODEL,
        "contract": fields.VERSION,
        "files": {
            p.relative_to(orig.ROOT).as_posix(): digest(p.read_bytes()) for p in paths
        },
        "policy": [
            "explicit-grant-only",
            "EVALUATION_ONLY:3",
            20,
            20,
            0,
            CAP,
            OUTPUT,
            RESERVE,
            25551,
            90000,
        ],
        "cases": [
            {
                "id": c["id"],
                "v4Sent": i < 3,
                "recoverySent": i < 5,
                "context": context(c),
                "missing": c["context"] != "OK",
                "requests": [digest(b) for b in canonical(c)],
            }
            for i, c in enumerate(cases)
        ],
    }


def policy():
    require(describe() == read(MANIFEST))
    return digest(MANIFEST.read_bytes())


def preflight():
    require(policy() == LOCK)
    return rows()


def history():
    require(
        digest(
            (
                HERE.parent
                / "agent-conversation-m4.2a-20261212/model-evaluation-dataset.json"
            ).read_bytes()
        )
        == read(MANIFEST)["dataset"]
    )
    for root, pin in [
        (
            orig.LIVE.with_name("cv13-m42e-v4-b"),
            "9e858faa8ff0a1ec5ac42bf9fc82f68419938a7b65ebf1ccbe82fdbc2d975b0f",
        ),
        (orig.LIVE, "d805d5f85e6294ca4862e5a988ac26e8916b449a52a2946c4e5e1b0443bb15d2"),
        (r.LIVE, "1655c7471fc2e6f2d71447a5b436ae73a19e583864889168ff831e19f65a06cd"),
    ]:
        require(
            (root / "session.db.stop").exists()
            and digest((root / "session.db").read_bytes()) == pin
        )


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
    return (
        lanes.inspect_answer(parts[0].get("text"), message),
        y,
        cost,
    )


class Benchmark(orig.Benchmark):
    def __init__(self, root, option="B", mode=None):
        require(option == "B" and mode == "EVALUATION_ONLY")
        self.rows = preflight()
        self.plans = [
            lanes.prepare(c["query"], z)
            for c, z in zip(self.rows, read(PREV / "snapshots.json"), strict=True)
        ]
        self.mode = mode
        self.root = root
        self.run_id = uuid.uuid4().hex
        self.session = Session(root)
        self.stop = root / "session.db.stop"
        self.approval = root / "approval"
        self.signature = f"{LOCK}:{option}:{mode}"
        require(not self.stop.exists() and not (root / "claimed").exists())
        grant = self.approval.read_text().split()
        require(len(grant) == 2 and grant[0] == self.signature and grant[1].isdigit())
        self.expires = int(grant[1])
        require(time.time() < self.expires <= time.time() + 900)
        self.check()

    def reserve(self, db, i, body):
        with self.session.gate(), db:
            self.check()
            require(0 <= i < 2 * len(self.rows) and policy() == LOCK)
            row = self.rows[i // 2]
            require(
                body == canonical(row)[i % 2]
                and digest(body) == read(MANIFEST)["cases"][i // 2]["requests"][i % 2]
            )
            calls, spent = db.execute(
                "select count(*),coalesce(sum(reserved),0) from calls"
            ).fetchone()
            reserve = RESERVE * (i % 2)
            require(
                calls == i
                and spent == i // 2 * RESERVE
                and spent + reserve <= 56780
                and spent + reserve + 25551 <= 90000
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
                    fields.VERSION,
                    read(MANIFEST)["prompt"],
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
            require(
                isinstance(transport, httpx.MockTransport)
                and self.root.resolve() != LIVE.resolve()
            )
            key = "mock"
        self.check()
        require(self.rows == preflight())
        require(
            self.plans
            == [
                lanes.prepare(row["query"], z)
                for row, z in zip(self.rows, read(PREV / "snapshots.json"), strict=True)
            ]
        )
        (self.root / "claimed").touch(exist_ok=False)
        try:
            with closing(
                sqlite3.connect(self.session.path.as_uri() + "?mode=rw", uri=True)
            ) as db:
                db.execute(orig.DDL)
                streak = 0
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
                        meta.update(schema=read(MANIFEST)["schema"], manifest=LOCK)
                        try:
                            proposal, y, cost = unpack(data, n, row["query"], meta)
                        except contract.Reject as exc:
                            self.check()
                            streak += 1
                            stop = (
                                self.mode != "EVALUATION_ONLY"
                                or exc.stage != "SCHEMA_FAIL"
                                or exc.code
                                in (
                                    "VERSION",
                                    "too_long",
                                    "string_too_long",
                                    "extra_forbidden",
                                )
                                or streak >= 3
                            )
                            meta.update(
                                caseStatus=exc.stage,
                                streak=streak,
                                stop=stop,
                            )
                            with db:
                                db.execute(
                                    "update calls set stage=?,diagnostic=?,tokens=?,cost=?,done=? where id=?",
                                    (
                                        exc.code,
                                        encode(meta).decode(),
                                        data["usage"]["output_tokens"],
                                        (meta["usage_usd_nanos"] + 999) // 1000,
                                        int(not stop),
                                        i + 1,
                                    ),
                                )
                            if stop:
                                raise
                            continue
                        except qa.InvalidResponse as exc:
                            qa.store_diagnostic(db, i + 1, meta, str(exc))
                            raise
                        self.check()
                        streak = 0 if proposal["usable"] else streak + 1
                        qa.store_diagnostic(db, i + 1, meta, "INTERNAL_RUNNER_ERROR")
                        projection = lanes.evaluate(row, self.plans[index], proposal)
                        status = projection["stage"]
                        meta.update(
                            caseStatus=status,
                            streak=streak,
                            stop=streak >= 3,
                            stage="interpretation",
                        )
                        saved = encode(projection).decode()
                        with db:
                            db.execute(
                                "update calls set done=1,stage='done',tokens=?,cost=?,result=?,result_hash=?,diagnostic=? where id=?",
                                (
                                    y,
                                    cost,
                                    saved,
                                    digest(saved.encode()),
                                    encode(meta).decode(),
                                    i + 1,
                                ),
                            )
                        self.check()
                        require(policy() == LOCK and streak < 3)
        finally:
            revoked = (
                self.stop.exists()
                or not self.approval.exists()
                or self.approval.read_text() != f"{self.signature} {self.expires}"
            )
            self.stop.touch()
            path = self.session.path
            with closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True)) as db:
                current = db.execute(
                    "select id,stage,diagnostic from calls order by id desc limit 1"
                ).fetchone()
                if current and not current[2] and current[1] != "done":
                    qa.store_diagnostic(
                        db,
                        current[0],
                        {"category": "STOP", "stage": "runner"},
                        "REVOKED" if revoked else "INTERNAL_RUNNER_ERROR",
                    )
            with (self.root / "sealed.sha256").open("x", encoding="ascii") as file:
                file.write(digest(path.read_bytes()))


def start(root, option="B", mode=None):
    preflight()
    require(root != LIVE or (__name__ == "__main__" and sys.flags.isolated))
    require(root.resolve() == root and not root.exists())
    require(option == "B" and mode == "EVALUATION_ONLY")
    initialize(root)
    (root / "scope").write_text(f"{LOCK}:{option}:{mode}")
    (root / "approval").write_text(f"{LOCK}:{option}:{mode} {int(time.time()) + 900}")
    return Benchmark(root, option, mode)


def main():
    args = sys.argv[1:]
    if args == ["--stop"]:
        require(LIVE.is_dir())
        (LIVE / "session.db.stop").touch()
        return
    preflight()
    history()
    require(not LIVE.exists())
    if args == ["--check"]:
        print("Offline OK", LOCK)
        return
    require(
        len(args) == 4
        and args[:2] == ["--approved", LOCK]
        and args[2] == "B"
        and args[3] == "EVALUATION_ONLY"
    )
    from recovery_dialog import dialog

    def submit(key):
        history()
        worker = start(LIVE, *args[2:])
        asyncio.run(worker.execute(key=key))
        return "Đã khóa phiên. Kiểm tra kết quả từng ca."

    dialog(submit, args[2], args[3]).mainloop()


if __name__ == "__main__":
    main()
