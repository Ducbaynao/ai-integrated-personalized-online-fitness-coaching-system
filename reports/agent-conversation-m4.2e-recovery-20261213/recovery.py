"""Standalone QA only. No imported application writer."""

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
OLD = HERE.parent / "agent-conversation-m4.2e-20261213"
if __name__ == "__main__":
    if not sys.flags.isolated:
        raise SystemExit("Use -I")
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
sys.path.insert(0, str(OLD))
sys.path.insert(0, str(HERE))
import runner as orig
import score
from runner import (
    CAP,
    MODEL,
    OUTPUT,
    RESERVE,
    Session,
    canonical,
    context,
    digest,
    encode,
    expect,
    initialize,
    qa,
    require,
    v3,
)

import diagnostics

LIVE = orig.LIVE.with_name("cv13-m42e-recovery-v1")
VERSION = "recovery-v1"
LOCK = "49e208be7620d9133c128ed4f2582824152f4704a33fb8fac7d06fa14d7d84d4"


def policy():
    return digest(
        encode(
            [
                orig.fingerprint(),
                *[
                    digest((HERE / x).read_bytes())
                    for x in (
                        "adaptive.py",
                        "diagnostics.py",
                        "evaluate.py",
                        "recovery_dialog.py",
                    )
                ],
                digest((OLD / "runner.py").read_bytes()),
                digest((OLD / "live-run-locked.json").read_bytes()),
                digest(
                    b"".join(
                        l
                        for l in Path(__file__).read_bytes().splitlines(keepends=True)
                        if not l.startswith(b"LOCK = ")
                    )
                ),
            ]
        )
    )


def preflight():
    require(policy() == LOCK)
    require(
        (orig.LIVE / "session.db.stop").exists()
        and digest((orig.LIVE / "session.db").read_bytes())
        == "d805d5f85e6294ca4862e5a988ac26e8916b449a52a2946c4e5e1b0443bb15d2"
    )
    require(
        qa.BASE == "https://api.openai.com/v1/responses"
        and qa.COUNT == qa.BASE + "/input_tokens"
    )
    return orig.preflight()


def safe(p, message):
    # Store only typed projection, never free text from provider.
    value = score.semantic(p.model_dump())
    value["windows"] = [
        {k: w[k] for k in ("weekday", "relativeWeek", "status")}
        for w in value["windows"]
    ]
    value["slots"] = [
        (
            k,
            v
            if v.casefold() in message.casefold()
            or v
            in {
                "HOME",
                "GYM",
                "NEXT_WEEK",
                "LIGHT",
                "RETURN",
                "DUMBBELL",
                "VEGETARIAN",
                "EVENING",
                "MORNING",
                "LAST",
                "LUNCH",
                "BREAKFAST",
                "DINNER",
                "THURSDAY",
                "WEDNESDAY",
                "SUNDAY",
                "TUESDAY",
                "FRIDAY",
                "SATURDAY",
                "MONDAY",
                "AFTER_WORK",
                "KG",
                "G",
            }
            or (len(v) <= 8 and all(c in "0123456789:., " for c in v))
            else "REDACTED",
            neg,
        )
        for k, v, neg in value["slots"]
    ]
    return value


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
    return diagnostics.checked(parts[0].get("text"), message, meta), y, cost


class Benchmark(orig.Benchmark):
    def __init__(self, root, option="B", mode="strict"):
        require(option in ("A", "B") and mode in ("strict", "controlled"))
        self.rows = preflight()[int(option == "A") :]
        self.mode = mode
        self.root = root
        self.run_id = uuid.uuid4().hex
        self.session = Session(root)
        self.stop = root / "session.db.stop"
        self.approval = root / "approval"
        self.signature = f"{LOCK}:{option}:{mode}"
        self.expires = int(self.approval.read_text().split()[1])
        require(time.time() < self.expires <= time.time() + 900)
        self.check()

    def reserve(self, db, i, body):
        with self.session.gate(), db:
            self.check()
            require(0 <= i < 2 * len(self.rows) and policy() == LOCK)
            row = self.rows[i // 2]
            require(body == canonical(row)[i % 2])
            calls, spent = db.execute(
                "select count(*),coalesce(sum(reserved),0) from calls"
            ).fetchone()
            reserve = RESERVE * (i % 2)
            require(
                calls == i
                and spent == i // 2 * RESERVE
                and spent + reserve <= len(self.rows) * RESERVE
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
                        try:
                            proposal, y, cost = unpack(
                                data, n, row["query"]["message"], meta
                            )
                        except diagnostics.Issue as exc:
                            self.check()
                            streak += 1
                            stop = (
                                self.mode != "controlled"
                                or not exc.record["recoverable"]
                                or streak >= 3
                            )
                            meta.update(
                                caseStatus=exc.record["category"],
                                streak=streak,
                                stop=stop,
                            )
                            with db:
                                db.execute(
                                    "update calls set stage=?,diagnostic=?,tokens=?,cost=?,done=? where id=?",
                                    (
                                        exc.record["code"],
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
                        streak = 0
                        qa.store_diagnostic(db, i + 1, meta, "INTERNAL_RUNNER_ERROR")
                        projection = safe(proposal, row["query"]["message"])
                        status = score.evaluate(row, projection)["status"]
                        meta.update(
                            caseStatus="SEMANTIC_FAIL" if status == "FAIL" else status,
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


def start(root, option="B", mode="strict"):
    preflight()
    require(root != LIVE or (__name__ == "__main__" and sys.flags.isolated))
    require(not root.exists())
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
    require(not LIVE.exists())
    if args == ["--check"]:
        print("Offline OK", LOCK)
        return
    require(
        len(args) == 4
        and args[:2] == ["--approved", LOCK]
        and args[2] in ("A", "B")
        and args[3] in ("strict", "controlled")
    )
    from recovery_dialog import dialog

    def submit(key):
        worker = start(LIVE, *args[2:])
        asyncio.run(worker.execute(key=key))
        return "Đã khóa phiên. Kiểm tra kết quả từng ca."

    dialog(submit, args[2], args[3]).mainloop()


if __name__ == "__main__":
    main()
