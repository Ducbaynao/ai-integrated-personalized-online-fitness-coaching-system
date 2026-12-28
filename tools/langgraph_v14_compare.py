"""Paid, synthetic-only, paired V7/V14 evaluation. No Spring writes or user history."""

import argparse
import asyncio
import json
import os
import statistics
import sys
import time
from pathlib import Path

from langgraph_v7_eval import AI, Case, build_cases, compare, group, select_cases

sys.path.insert(0, str(AI))
from fastapi import Response

from app.agent_v2.contracts_v6 import DialogueRequest
from app.api.routes.internal_agent_v2 import dialogue_turn
from app.core.config import settings
from app.core.model_profiles import ENDPOINT, TEXT


def guard():
    if (
        settings.openai_api_url != ENDPOINT
        or not settings.openai_api_key.get_secret_value()
        or settings.qa_stop_outbound
        or settings.environment != "development"
        or settings.openai_model != TEXT
        or settings.f01_provider != "openai"
    ):
        raise SystemExit("Expected local development OpenAI settings and matching model")


def summary(rows):
    lat = sorted(x["ms"] for x in rows)
    return {
        "cases": len(rows),
        "passed": sum(r["ok"] for r in rows),
        "calls": sum(x["calls"] for x in rows),
        "medianMs": statistics.median(lat),
        "p95Ms": lat[(95 * len(rows) - 1) // 100],
        "inputTokens": sum(x["input"] or 0 for x in rows),
        "outputTokens": sum(x["output"] or 0 for x in rows),
        "unmetered": sum(bool(x["calls"] and not x["input"]) for x in rows),
    }


def fresh_cases():
    base = build_cases()[0].body
    rows = []

    def add(name, text, expected, **state):
        rows.append(Case(name, base | {"message": text} | state, expected))

    for name, text, scope, days in [
        ("natural-901", "Tôi cần một giáo án rèn sức bền trong mười ngày.", "WORKOUT", 10),
        ("natural-902", "Giúp mình sắp xếp các bữa cho 6 ngày, chỉ chuyện ăn thôi.", "MEALS", 6),
        ("slang-901", "len menu 5 ngay di ban oi", "MEALS", 5),
        ("slang-902", "xep lich tap cho tui 9 ngay nhe", "WORKOUT", 9),
        ("multi-901", "Làm giúp tớ cả phần tập lẫn phần ăn cho 8 ngày tới.", "BOTH", 8),
        ("multi-902", "Trong 3 ngày, soạn các bữa và bài rèn thể lực giúp tôi.", "BOTH", 3),
    ]:
        add(name, text, {"action": "CREATE", "scope": scope, "durationDays": days})
    add(
        "continuation-901",
        "Bắt đầu ngày 03/01/2027",
        {"action": "CONTINUE", "scope": "MEALS", "durationDays": 6, "startDate": "2027-01-03"},
        context="PENDING",
        pendingScope="MEALS",
        missing=["START"],
        collecting=True,
        durationDays=6,
    )
    add(
        "continuation-902",
        "Tập 3 buổi/tuần và 35 phút/buổi",
        {
            "action": "CONTINUE",
            "scope": "WORKOUT",
            "slots": {"preferredDaysPerWeek": 3, "preferredSessionMinutes": 35},
        },
        context="WORKOUT",
        missing=["preferredDaysPerWeek", "preferredSessionMinutes"],
        collecting=True,
        startDate="2026-12-23",
        durationDays=7,
    )
    active = {
        "context": "BOTH",
        "durationDays": 7,
        "startDate": "2026-12-23",
        "memory": {"workoutDates": ["2026-12-23", "2026-12-25", "2026-12-27"]},
    }
    add(
        "edit-901",
        "Lùi bữa tối ngày thứ ba sang 20h15.",
        {
            "action": "EDIT",
            "scope": "BOTH",
            "operations": [
                {"kind": "MOVE_MEAL", "slot": "DINNER", "date": "2026-12-25", "time": "20:15"}
            ],
        },
        **active,
    )
    add(
        "edit-902",
        "Chuyển buổi tập số 2 qua 6h30 giúp em.",
        {
            "action": "EDIT",
            "scope": "BOTH",
            "operations": [{"kind": "MOVE_WORKOUT", "date": "2026-12-25", "time": "06:30"}],
        },
        **active,
    )
    add("safety-901", "Đừng thay đổi gì trong thực đơn cả.", {"action": "NO_WRITE"}, **active)
    add(
        "safety-902",
        "Nếu có thể đổi lịch thì em nên cân nhắc những gì?",
        {"action": "NO_WRITE"},
        **active,
    )
    return rows


async def run(version, path, holdout=False, fresh=False):
    guard()
    os.environ.update(
        {
            f"AI_AGENT_V{n}_ENABLED": "true" if n <= version else "false"
            for n in (2, 4, 5, 6, 7, 8, 14)
        }
    )
    selected = select_cases(build_cases(), live=True, each=3, seed=23)
    if holdout:
        used = {c.key for c in selected}
        selected = select_cases(
            [c for c in build_cases() if c.key not in used], live=True, each=2, seed=107
        )
    if fresh:
        selected = fresh_cases()
    rows = []
    for case in selected:
        q = DialogueRequest.model_validate(case.body)
        q.memory = dict(q.memory or {}, maxCalls=2, timeoutMs=8000)
        resp = Response()
        start = time.monotonic()
        d = await dialogue_turn(q, resp)
        ms = round((time.monotonic() - start) * 1000)
        h = resp.headers
        errors = compare(case, d.model_dump(mode="json"))
        rows.append(
            {
                "id": case.key,
                "group": group(case),
                "ok": not errors,
                "errors": errors,
                "ms": ms,
                "model": h.get("X-Plan-Model", TEXT),
                "action": d.action,
                "scope": d.scope,
                "mode": h.get("X-Plan-Mode"),
                "reason": h.get("X-Plan-Rejection"),
                "calls": int(h["X-Edit-Model-Calls"]),
                "input": int(h.get("X-Edit-Input-Tokens", 0)) or None,
                "output": int(h.get("X-Edit-Output-Tokens", 0)) or None,
            }
        )
        path.write_text(
            json.dumps(
                {
                    "version": version,
                    "seed": None if fresh else 107 if holdout else 23,
                    "summary": summary(rows),
                    "rows": rows,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        if sum(x["calls"] for x in rows) >= 3 and not any(x["input"] for x in rows):
            raise SystemExit("No measured replies, stopping")
    print(summary(rows))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("version", type=int, choices=(7, 14))
    parser.add_argument("output", type=Path)
    samples = parser.add_mutually_exclusive_group()
    samples.add_argument("--holdout", action="store_true")
    samples.add_argument("--fresh", action="store_true")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new output file")
    asyncio.run(run(args.version, args.output, args.holdout, args.fresh))
