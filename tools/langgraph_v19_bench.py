"""Paid, synthetic multi-turn planner benchmark. No access to expected results."""

import argparse
import asyncio
import datetime as dt
import hashlib
import json
import os
import time
from pathlib import Path

from langgraph_v16_eval import (
    TEXT,
    DialogueRequest,
    Response,
    configure,
    current,
    dialogue_turn,
)

ROOT = Path(__file__).resolve().parents[1] / "docs/08-ai/v19"
DIGEST = "8601e1dc0919bf16a18979f74debfc4d1efa04266f8e9ccb6f3bf240f2437782"


async def conversation(item, version):
    history = []
    state = {"context": "EMPTY", "startDate": None, "durationDays": None}
    memory = {"maxCalls": 2, "timeoutMs": 8000}
    turns = []
    ref = {}
    for msg in item["messages"]:
        q = DialogueRequest(
            message=msg,
            today="2027-02-15",
            role="STUDENT",
            media="NONE",
            allowModel=True,
            canRemember=True,
            collecting=False,
            missing=[],
            pendingScope=None,
            memory={**memory, **ref, "recentTurns": history[-3:]},
            **state,
        )
        row = {"replies": 0, "input": 0, "output": 0, "fault": None}
        current.set(row)
        resp = Response()
        start = time.monotonic()
        d = await dialogue_turn(q, resp)
        h = resp.headers
        assert h["X-Agent-Revision"] == str(version) and h["X-Plan-Version"] == "14"
        if row["replies"] and row.get("providerModel") != TEXT:
            raise RuntimeError("provider mismatch")
        row.update(
            ms=round((time.monotonic() - start) * 1000),
            calls=int(h["X-Edit-Model-Calls"]),
            reason=h.get("X-Plan-Rejection"),
            actual=d.model_dump(mode="json", exclude_none=True),
        )
        turns.append(row)
        history.append(msg)
        if d.action == "CREATE" and d.scope and d.startDate and d.durationDays:
            state = {
                "context": d.scope,
                "startDate": d.startDate,
                "durationDays": d.durationDays,
            }
            # Fixture calendar: the first three alternate days are training days.
            memory.update(
                facts=d.slots,
                workoutDates=[
                    str(d.startDate + dt.timedelta(days=n))
                    for n in (0, 2, 4)
                    if n < d.durationDays and d.scope != "MEALS"
                ],
            )
            ref = {}
        elif d.action == "EDIT" and len(d.operations or []) == 1:
            op = d.operations[0]
            if op.kind == "MOVE_WORKOUT" and str(op.date) not in memory.get(
                "workoutDates", []
            ):
                row["rejected"] = True
                ref = {}
                continue
            ref = {"referenceDate": str(op.date)}
            if version >= 18:
                if op.kind == "MOVE_MEAL":
                    ref.update(referenceMealSlot=op.slot)
                if op.kind == "MOVE_WORKOUT":
                    ref.update(referenceWorkout=True)
        elif d.action != "SHOW":
            ref = {}
    return {"id": item["id"], "group": item["group"], "turns": turns}


async def run(args):
    configure(16)
    os.environ["AI_AGENT_V17_ENABLED"] = "true"
    os.environ["AI_AGENT_V18_ENABLED"] = "true"
    os.environ["AI_AGENT_V19_ENABLED"] = "true" if args.version == 19 else "false"
    raw = (ROOT / "inputs.json").read_text(encoding="utf8")
    assert hashlib.sha256(raw.encode()).hexdigest() == DIGEST
    suite = json.loads(raw)
    if args.short_date:
        for item in suite:
            item["messages"][0] = item["messages"][0].replace("bắt đầu từ ", "từ ")
        assert args.name.startswith("short")
    assert len({tuple(r["messages"]) for r in suite}) == 100
    if args.ids:
        suite = [r for r in suite if r["id"] in args.ids]
    assert args.name.isidentifier() and suite
    path = ROOT / (args.name + ".jsonl")
    lock = asyncio.Semaphore(args.jobs)
    count = 0
    real = 0
    with path.open("x", encoding="utf8") as out:

        async def one(item):
            nonlocal count, real
            async with lock:
                if count >= 5 and not real:
                    raise RuntimeError("No provider responses")
                row = await conversation(item, args.version)
                real += sum(t["replies"] for t in row["turns"])
                count += 1
                print(
                    json.dumps(
                        dict(version=args.version, digest=DIGEST,shortDate=args.short_date, **row),
                        ensure_ascii=False,
                    ),
                    file=out,
                    flush=True,
                )
                if count % 10 == 0 or count == len(suite):
                    print(count, real, flush=True)

        await asyncio.gather(*(one(item) for item in suite))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", required=True, action="store_true")
    p.add_argument("version", type=int, choices=[18, 19])
    p.add_argument("name")
    p.add_argument("--short-date",action="store_true")
    p.add_argument("--ids", nargs="+")
    p.add_argument("--jobs", type=int, choices=range(1, 9), default=5)
    asyncio.run(run(p.parse_args()))
