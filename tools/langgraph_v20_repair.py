"""Controlled fault after a real first response, unmodified live retry; no domain writes."""

import argparse
import asyncio
import json
import logging
import os
from pathlib import Path

from langgraph_v14_compare import DialogueRequest, guard

# isort: split
# langgraph_v14_compare installs the service import path.
from app.agent_v2 import semantic_v7
from app.agent_v2.planner_v14 import PlannerTrace


async def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("name")
    args = parser.parse_args()
    guard()
    for v in (2, 4, 5, 6, 7, 8, 14, 16, 17, 18, 19, 20):
        os.environ[f"AI_AGENT_V{v}_ENABLED"] = "true"
    out = (
        Path(__file__).resolve().parents[1] / "docs/08-ai/v20" / (args.name + ".jsonl")
    )
    original = semantic_v7._post
    handler = logging.FileHandler(out.with_suffix(".log"), mode="x", encoding="utf8")
    handler.addFilter(lambda record: record.getMessage().startswith("stage="))
    semantic_v7._LOG.addHandler(handler)
    semantic_v7._LOG.setLevel(logging.INFO)
    with out.open("x", encoding="utf8") as f:
        for fault in ["quote", "contradiction", "repeat"]:
            row = {"fault": fault, "providerReplies": 0}
            q = DialogueRequest(
                message="Tăng cơ",
                today="2026-12-23",
                role="STUDENT",
                media="NONE",
                context="WORKOUT",
                pendingScope="BOTH",
                collecting=True,
                missing=[
                    "temporaryGoal",
                    "preferredDaysPerWeek",
                    "equipment",
                    "ASK_GOAL",
                ],
                durationDays=7,
                startDate="2026-12-24",
                allowModel=True,
                canRemember=True,
            )

            async def inject(client, url, key, payload, row=row, fault=fault):
                if row["providerReplies"]:
                    row["feedbackSent"] = (
                        "Validation feedback:" in payload["messages"][0]["content"]
                    )
                r = await original(client, url, key, payload)
                row["providerReplies"] += 1
                row["model"] = r["model"]
                if row["providerReplies"] == 1 or fault == "repeat":
                    fn = r["choices"][0]["message"]["tool_calls"][0]["function"]
                    fn["arguments"] = json.dumps(
                        {
                            "intent": "CONTINUE",
                            "tasks": [],
                            "evidence": "Tăng",
                            "durationDays": None,
                            "startDate": None,
                            "operations": [],
                            "swap": None,
                            "question": None,
                            "mealsAfterWorkout": False,
                            "facts": [
                                {
                                    "key": "temporaryGoal",
                                    "quote": "Tăng cơ"
                                    if fault == "contradiction"
                                    else "sai trích dẫn",
                                    "value": "WEIGHT_LOSS"
                                    if fault == "contradiction"
                                    else "MUSCLE_GAIN",
                                }
                            ],
                        }
                    )
                else:
                    data = json.loads(
                        r["choices"][0]["message"]["tool_calls"][0]["function"][
                            "arguments"
                        ]
                    )
                    row["retryIntent"] = data.get("intent")
                    row["retryCalendar"] = bool(
                        data.get("startDate") or data.get("durationDays")
                    )
                return r

            semantic_v7._post = inject
            trace = PlannerTrace()
            try:
                p = await semantic_v7.plan(q, {"maxCalls": 2, "timeoutMs": 8000}, trace)
            finally:
                semantic_v7._post = original
            row.update(
                turn=trace.turn_id,
                calls=trace.calls,
                mode=trace.mode,
                stop=trace.stop_reason,
                failures=trace.failures,
                intent=p.intent if p else None,
                goal=p.slots.get("temporaryGoal") if p else None,
            )
            row["ok"] = bool(
                row.get("feedbackSent")
                and (
                    trace.stop_reason == "REPEATED_FAILURE"
                    if fault == "repeat"
                    else row["goal"] == "MUSCLE_GAIN"
                    and row["intent"] == "CONTINUE"
                    and trace.mode != "REJECTED"
                )
            )
            print(row, flush=True)
            f.write(json.dumps(row) + "\n")


if __name__ == "__main__":
    asyncio.run(run())
