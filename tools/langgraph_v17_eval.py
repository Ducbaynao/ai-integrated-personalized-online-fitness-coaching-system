"""Paid, synthetic-only collection. This program has no access path to the answer key."""

import argparse
import asyncio
import hashlib
import json
import os
import time
from pathlib import Path

from langgraph_v16_eval import (
    TEXT,
    DialogueRequest,
    PlannerTrace,
    Response,
    configure,
    current,
    dialogue_turn,
    semantic,
)

ROOT = Path(__file__).resolve().parents[1] / "docs/08-ai/v17"
DIGEST = "e760127ac3a469dfbf318f9621d582bd770ee6ddc5ed2ef15e14972d5bd60f66"


async def measure(item, version):
    q = DialogueRequest.model_validate(item["body"])
    q.memory = dict(q.memory or {}, maxCalls=2, timeoutMs=8000)
    row = {
        "id": item["id"],
        "fault": item["fault"],
        "replies": 0,
        "input": 0,
        "output": 0,
        "injected": False,
    }
    current.set(row)
    resp = Response()
    start = time.monotonic()
    d = await dialogue_turn(q, resp)
    h = resp.headers
    assert h["X-Agent-Revision"] == str(version) and h["X-Plan-Version"] == "14"
    row.update(
        ms=round(1000 * (time.monotonic() - start)),
        actual=d.model_dump(mode="json", exclude_none=True),
        mode=h.get("X-Plan-Mode"),
        reason=h.get("X-Plan-Rejection"),
        calls=int(h["X-Edit-Model-Calls"]),
        routeInput=row["input"],
        routeOutput=row["output"],
        routeReplies=row["replies"],
    )
    if not row["calls"] and not item["fault"] and d.action != "BLOCK":
        meter = PlannerTrace()
        probe = await semantic.plan(q, q.memory, meter)
        row.update(probeCalls=meter.calls, probeIntent=probe.intent if probe else None)
    if row["replies"] and row["providerModel"] != TEXT:
        raise RuntimeError("provider model mismatch")
    return row


async def run(args):
    configure(16)
    os.environ["AI_AGENT_V17_ENABLED"] = "true" if args.version == 17 else "false"
    raw = (ROOT / "inputs.json").read_text(encoding="utf8")
    assert hashlib.sha256(raw.encode()).hexdigest() == DIGEST
    suite = json.loads(raw)
    if args.ids:
        suite = [r for r in suite if r["id"] in args.ids]
    assert suite
    for item in suite:
        DialogueRequest.model_validate(item["body"])
    path = ROOT / (args.name + ".json")
    path.open("x").close()
    rows = []
    sem = asyncio.Semaphore(4)

    async def one(item):
        async with sem:
            if len(rows) >= 5 and not any(r["replies"] for r in rows):
                raise RuntimeError("No real replies")
            r = await measure(item, args.version)
            rows.append(r)
            tmp = path.with_suffix(".partial")
            tmp.write_text(
                json.dumps(
                    {
                        "version": args.version,
                        "sha256": DIGEST,
                        "rows": sorted(rows, key=lambda x: x["id"]),
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf8",
            )
            tmp.replace(path)
            print(len(rows), r["id"], r["calls"], r["replies"], flush=True)

    await asyncio.gather(*(one(item) for item in suite))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", required=True, action="store_true")
    p.add_argument("version", type=int, choices=[16, 17])
    p.add_argument("name")
    p.add_argument("--ids", nargs="+")
    asyncio.run(run(p.parse_args()))
