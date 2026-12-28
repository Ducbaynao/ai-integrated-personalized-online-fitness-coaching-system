"""Export only synthetic Expo chat metrics, checksums and times from the preview DB."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path
from uuid import UUID


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def export(run):
    sql = f"""
    SELECT json_build_object('run',r.id,'turn',t.turn_index,'result',t.result_type,
        'reason',t.reason_code,'ms',r.latency_ms,'input',r.input_token_count,
        'output',r.output_token_count,'steps',(select json_agg(json_build_array(
        e->>'action', e->>'model', e->>'status')) from jsonb_array_elements(t.steps_json) e),
        'revision',d.revision,'payload',d.payload_json)
    FROM fitness.ai_conversation_turns t JOIN fitness.ai_runs r ON r.id=t.ai_run_id
    JOIN fitness.users u ON u.id=r.requested_by
    LEFT JOIN fitness.ai_workflow_draft_revisions d
    ON d.draft_id=t.workflow_draft_id AND d.ai_run_id=t.ai_run_id
    WHERE u.email='s-dom1@synthetic.fit.local' AND t.conversation_id=(
      SELECT conversation_id FROM fitness.ai_conversation_turns WHERE ai_run_id='{UUID(run)}')
    ORDER BY t.turn_index"""
    rows = subprocess.check_output(
        [
            "docker",
            "exec",
            "gymstar-langgraph-dev",
            "psql",
            "-X",
            "-U",
            "preview",
            "-d",
            "gymstar_v2",
            "-At",
            "-c",
            sql,
        ],
        encoding="utf8",
    )
    for line in rows.splitlines():
        row = json.loads(line)
        p = row.pop("payload") or {}
        if p:
            w = p.get("days", {})
            m = p.get("nutritionPlan", {}).get("days", {})
            row["preferences"] = {
                k: p.get("preferences", {}).get(k)
                for k in (
                    "preferredDaysPerWeek",
                    "preferredSessionMinutes",
                    "temporaryGoal",
                    "preferredTime",
                    "trainingLocation",
                    "bodyweightOnly",
                    "dietaryPreferences",
                )
            }
            row["remembered"] = [
                k
                for k, v in p.get("preferenceSources", {}).items()
                if v == "USER_REMEMBERED"
            ]
            row["workouts"] = {
                k: [
                    v.get("estimatedDurationMinutes"),
                    [i.get("time") for i in v["exercises"]],
                ]
                for k, v in w.items()
                if v.get("exercises")
            }
            row["meals"] = {
                k: {
                    i["mealSlot"]: i.get("time") or i.get("suggestedTime")
                    for i in v.get("meals", [])
                }
                for k, v in m.items()
            }
            row["energy"] = {}
            for day,data in m.items():
                items = [i for meal in data.get("meals", []) for i in meal.get("items", [])]
                known = [i for i in items if i.get("basis")=="GRAM" and i.get("aiKcalPer100g") is not None and i.get("quantity")]
                row["energy"][day] = {
                    "ingredients":len(items),
                    "estimated":len(known),
                    "kcal":round(sum(i["quantity"]*i["aiKcalPer100g"]/100 for i in known)) if known and len(known)==len(items) else None,
                    "verified": p.get("nutritionPlan",{}).get("fullyValidated") is True,
                }
            row["daysDigest"] = digest([w, m])
            for day in w.values():
                for item in day.get("exercises", []):
                    item.pop("time", None)
            for day in m.values():
                for item in day.get("meals", []):
                    for key in ("time", "timeStatus", "suggestedTime"):
                        item.pop(key, None)
            row["nonTimeDigest"] = digest([w, m])
        yield row


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        rows = list(export(arg))
        if not rows:
            raise SystemExit("No synthetic conversation")
        path = Path(__file__).resolve().parents[1] / "docs/08-ai/v19/expo"
        path.mkdir(parents=True, exist_ok=True)
        (path / f"{UUID(arg)}.json").write_text(
            json.dumps(rows, indent=2) + "\n", encoding="utf8"
        )
        for r in rows:
            print(
                r["turn"],
                r["result"],
                r["ms"],
                r["revision"],
                r.get("daysDigest", "")[:7],
                r.get("nonTimeDigest", "")[:7],
                r.get("remembered"),
            )
