"""Replay recorded planner proposals through the checker only. No network calls."""

import json, sys, datetime as dt
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, "services/ai-service")
from app.agent_v2.task_v32 import route

root = Path("scratch/v32")
results = []
for f in sorted((root / "model").glob("*.json")):
    record = json.loads(f.read_text(encoding="utf8"))
    data = record["input"]["memory"]
    text = record["input"]["message"]
    proposal = json.loads(record["output"]["choices"][0]["message"]["content"])
    if proposal["action"] != "ADD" or len(data["entities"]) != 1:
        continue
    start = dt.date.fromisoformat(data["workoutDates"][0])
    q = SimpleNamespace(
        context="BOTH",
        startDate=start,
        durationDays=7,
        message=text,
        today=dt.date(2026, 12, 25),
    )
    decision = route(q, data, proposal)
    op = decision.operations[0] if decision and decision.operations else None
    expected = next(
        (
            day
            for day in data["workoutDates"]
            if dt.date.fromisoformat(day).strftime("%d/%m/%Y") in text
        ),
        str(start),
    )
    ok = bool(op and str(op.date) == expected and op.exercise == data["focus"])
    results.append(dict(file=f.name, text=text, selection=proposal["selection"], ok=ok))
(root / "offline.json").write_text(
    json.dumps(results, ensure_ascii=False, indent=2), encoding="utf8"
)
print(
    len(results),
    sum(r["ok"] for r in results),
    "correct, including",
    sum(r["ok"] and r["selection"] == "UNRESOLVED" for r in results),
    "UNRESOLVED",
)
