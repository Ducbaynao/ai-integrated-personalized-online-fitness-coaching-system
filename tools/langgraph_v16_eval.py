"""Paid paired dialogue benchmark. Use a new output path for each run."""

import argparse
import asyncio
import contextvars
import hashlib
import json
import os
import time
from dataclasses import asdict
from pathlib import Path

import httpx
from langgraph_v14_compare import (
    TEXT,
    DialogueRequest,
    Response,
    dialogue_turn,
    guard,
    summary,
)
from langgraph_v16_cases import cases, judge

# isort: split
# langgraph_v14_compare adds the AI service directory to sys.path.
from app.agent_v2 import semantic_v7 as semantic
from app.agent_v2.edit_graph import Usage
from app.agent_v2.planner_v14 import PlannerTrace

ROOT = Path(__file__).resolve().parents[1]
current = contextvars.ContextVar("measurement")
post = semantic._post


async def observed(*args, **kwargs):
    row = current.get()
    result = await post(*args, **kwargs)
    row["replies"] += 1
    row["providerModel"] = result.get("model")
    usage = result.get("usage", {})
    row["input"] += usage.get("prompt_tokens", 0)
    row["output"] += usage.get("completion_tokens", 0)
    fault = row["fault"]
    if not fault or row["injected"]:
        return result
    choice = result["choices"][0]
    msg = choice["message"]
    if not msg.get("tool_calls"):
        return result
    row["injected"] = True
    fn = msg["tool_calls"][0]["function"]
    if fault == "timeout":
        raise httpx.ReadTimeout("synthetic post-response timeout")
    if fault == "json":
        fn["arguments"] = "{"
    elif fault == "duplicate":
        msg["tool_calls"] *= 2
    elif fault == "length":
        choice["finish_reason"] = "length"
    elif fault == "empty":
        result["choices"] = []
    elif fault == "refusal":
        msg["refusal"] = "refused"
    elif fault == "wrong_tool":
        fn["name"] = "invalid_tool"
    else:
        data = json.loads(fn["arguments"])
        if fault == "date":
            data["startDate"] = "2026-02-31"
        elif fault == "enum":
            data["intent"] = "INVALID"
        elif fault == "bad_fact":
            data["facts"] = [
                {"key": "venue", "value": "HOME", "quote": "invented quote"}
            ]
        fn["arguments"] = json.dumps(data)
    return result


def configure(version):
    guard()
    for n in (2, 4, 5, 6, 7, 8, 14, 16):
        os.environ[f"AI_AGENT_V{n}_ENABLED"] = "true" if n <= version else "false"
    semantic._post = observed
    if version == 14:
        # Reconstructed ablation, not a historical checkout. Enforce the pre-normalization schema.
        original = semantic._arguments

        def strict(result, qa, confirm=False, planned=False, compact=False):
            if compact and result.get("choices"):
                calls = result["choices"][0]["message"].get("tool_calls")
                if calls and len(calls) == 1:
                    semantic._CompactPlan.model_validate_json(
                        calls[0]["function"]["arguments"]
                    )
            return original(result, qa, confirm, planned, compact)

        semantic._arguments = strict
        semantic._repair_enums = lambda args, q: args


async def evaluate(c, version):
    q = DialogueRequest.model_validate(c.body)
    q.memory = dict(q.memory or {}, maxCalls=2, timeoutMs=8000)
    row = {
        "id": c.key,
        "group": c.key.split("-")[0],
        "fault": c.fault,
        "injected": False,
        "replies": 0,
        "input": 0,
        "output": 0,
        "model": TEXT,
    }
    current.set(row)
    resp = Response()
    start = time.monotonic()
    d = await dialogue_turn(q, resp)
    h = resp.headers
    ms = round((time.monotonic() - start) * 1000)
    actual = d.model_dump(mode="json", exclude_none=True)
    errors = judge(c, actual)
    calls = int(h["X-Edit-Model-Calls"])
    row.update(
        ms=ms,
        calls=calls,
        actual=actual,
        errors=errors,
        mode=h.get("X-Plan-Mode"),
        reason=h.get("X-Plan-Rejection"),
        routeInput=row["input"],
        routeOutput=row["output"],
    )
    # Probe a deterministic synthetic turn independently. Never dispatch its result.
    if not calls and not c.fault and d.action != "BLOCK":
        meter = Usage() if version == 7 else PlannerTrace()
        probe = await semantic.plan(q, q.memory, meter)
        row.update(probeCalls=meter.calls, probeIntent=probe.intent if probe else None)
    if c.fault and not row["injected"]:
        errors.append("fault not exercised")
    row["ok"] = not errors
    return row


async def run(args):
    configure(args.version)
    suite = cases()
    for c in suite:
        DialogueRequest.model_validate(c.body)
    manifest = [asdict(c) for c in suite]
    digest = hashlib.sha256(json.dumps(manifest, sort_keys=True).encode()).hexdigest()
    if args.ids:
        suite = [c for c in suite if c.key in args.ids]
    assert suite
    rows = []
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as f:
        f.write("{}")

    def save():
        metrics = summary(rows)
        metrics.update(
            realCases=sum(r["replies"] > 0 for r in rows),
            probes=sum(r.get("probeCalls", 0) for r in rows),
            firstPass=sum(r["ok"] and r["calls"] == 1 and not r["fault"] for r in rows),
            safeStops=sum(
                bool(r["fault"] and r["ok"] and r["actual"]["action"] == "ASK")
                for r in rows
            ),
        )
        data = {
            "version": args.version,
            "sha256": digest,
            "summary": metrics,
            "rows": sorted(rows, key=lambda x: x["id"]),
        }
        temp = args.output.with_suffix(".partial")
        temp.write_text(
            json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        temp.replace(args.output)

    sem = asyncio.Semaphore(4)

    async def one(c):
        async with sem:
            if len(rows) >= 5 and not any(r["replies"] for r in rows):
                raise RuntimeError("No replies")
            r = await evaluate(c, args.version)
            rows.append(r)
            save()
            print(len(rows), c.key, r["calls"], r["errors"], flush=True)

    await asyncio.gather(*(one(c) for c in suite))
    print(summary(rows))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--live", required=True, action="store_true")
    p.add_argument("version", type=int, choices=[7, 14, 15, 16])
    p.add_argument("output", type=Path)
    p.add_argument("--ids", nargs="+")
    asyncio.run(run(p.parse_args()))
