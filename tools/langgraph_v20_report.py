"""Read-only offline adjudication of Expo transcript + sandbox database snapshot."""

import argparse
import json
import statistics
from datetime import date, timedelta
from uuid import UUID

from langgraph_preview import ROOT, sql

out = ROOT / "docs/08-ai/v20"


def save(name, data):
    (out / name).write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
    )


def snapshot(rows):
    ids = ",".join("'" + str(UUID(r["cid"])) + "'" for r in rows if r.get("cid"))
    raw = sql(f"""
    select json_build_object('cid',t.conversation_id,'idx',t.turn_index,'run',t.ai_run_id,
      'day',(t.created_at at time zone 'Asia/Ho_Chi_Minh')::date,
      'steps',(select json_agg(s) from jsonb_array_elements(t.steps_json::jsonb) s
               where s->>'action' in ('PLANNER','PLAN_ATTEMPT','PLAN_CHECK')),
      'period',r.resolved_period_json->>'startDate','days',r.resolved_period_json->'totalDays',
      'combined',r.payload_json->'combinedRequested','goal',r.payload_json->'preferences'->>'temporaryGoal',
      'preferences',r.payload_json->'preferences'->'dietaryPreferences',
      'rev',r.revision, 'draft',d.id)
    from fitness.ai_conversation_turns t
    left join fitness.ai_workflow_drafts d on d.conversation_id=t.conversation_id
    left join fitness.ai_workflow_draft_revisions r on r.draft_id=d.id and r.revision=t.turn_index
    where t.conversation_id in ({ids}) order by t.conversation_id,t.turn_index;
    """)
    return [json.loads(x) for x in raw.splitlines()]


def evaluate(label, refresh):
    rows = [
        json.loads(x)
        for x in (out / (label + ".jsonl")).read_text(encoding="utf8").splitlines()
    ]
    jobs = {
        x["id"]: x
        for x in json.loads(
            (
                out / ("extra.json" if label.startswith("probe") else "inputs.json")
            ).read_text(encoding="utf8")
        )
    }
    assert len({r["id"] for r in rows}) == len(rows)
    name = label + "-db.json"
    if refresh:
        save(name, snapshot(rows))
    db = json.loads((out / name).read_text(encoding="utf8"))
    index = {(x["cid"], x["idx"]): x for x in db}
    marks = []
    for row in rows:
        job = jobs[row["id"]]
        ts = row["turns"]
        first, second = [index.get((row.get("cid"), i), {}) for i in (1, 2)]
        start = (
            (date.fromisoformat(first["day"]) + timedelta(days=1)).isoformat()
            if job["start"] == "ngày mai" and first
            else "-".join(job["start"].split("/")[::-1])
        )

        def valid(d, start=start, job=job):
            return (
                d.get("combined")
                and d.get("period") == start
                and d.get("days") == job["days"]
            )

        opened = bool(
            ts
            and ts[0].get("step") == "ASK_GOAL"
            and valid(first)
            and not first["goal"]
        )
        goal = second.get("goal") == job["goal"]
        labelGoal = "Tăng cơ" if job["goal"] == "MUSCLE_GAIN" else "Giảm cân"
        both = labelGoal in (second.get("preferences") or [])
        advanced = bool(
            len(ts) == 2
            and all(
                t.get("draft") == first.get("draft") == second.get("draft")
                and t.get("count") == 1
                and t.get("phase") == "NEEDS_INPUT"
                and t.get("rev") == i
                for i, t in enumerate(ts, 1)
            )
            and ts[1].get("step") == "ASK_WORKOUT"
            and valid(second)
        )
        steps = [
            s
            for d in (first, second)
            for s in d.get("steps") or []
            if s["action"] == "PLANNER"
        ]
        marks.append(
            {
                "id": row["id"],
                "ok": opened and advanced and goal and both,
                "opened": opened,
                "advanced": advanced,
                "goal": goal,
                "nutritionLabel": both,
                "wrongFallback": any(
                    "chưa chỉnh bản nháp" in t.get("answer", "") for t in ts
                ),
                "ms": sum(t["ms"] for t in ts),
                "replyMs": ts[1]["ms"] if len(ts) > 1 else None,
                "calls": sum(s.get("modelCalls", 0) for s in steps),
                "metered": any(s.get("outputTokens") for s in steps),
                "unmetered": sum(
                    1
                    for s in steps
                    if s.get("modelCalls") and not s.get("outputTokens")
                ),
                "inputTokens": sum(s.get("inputTokens") or 0 for s in steps),
                "outputTokens": sum(s.get("outputTokens") or 0 for s in steps),
            }
        )
    marks.sort(key=lambda x: x["id"])
    save(label + "-checks.json", marks)
    m = {
        k: sum(x[k] for x in marks)
        for k in (
            "ok",
            "opened",
            "advanced",
            "goal",
            "nutritionLabel",
            "wrongFallback",
            "calls",
            "metered",
            "unmetered",
            "inputTokens",
            "outputTokens",
        )
    }
    m.update(
        cases=len(rows),
        turns=sum(len(r["turns"]) for r in rows),
        dbTurns=len(db),
        failures=[x["id"] for x in marks if not x["ok"]],
    )
    for key in ("ms", "replyMs"):
        values = sorted(x[key] for x in marks if x[key] != None)
        if values:
            m[key] = {
                "n": len(values),
                "median": statistics.median(values),
                "p95": values[(95 * len(values) - 1) // 100],
            }
    return m


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("labels", nargs="+")
    p.add_argument("--snapshot", action="store_true")
    args = p.parse_args()
    result = {k: evaluate(k, args.snapshot) for k in args.labels}
    print(json.dumps(result))
    save("results.json", result)
