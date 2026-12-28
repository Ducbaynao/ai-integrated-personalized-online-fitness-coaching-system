"""Read only the synthetic V25 fixtures and match revision IDs to E2E assertions."""
import json
import subprocess
from pathlib import Path

out = Path(__file__).resolve().parents[1]/"docs/08-ai/v25/e2e"
pairs = json.loads((out/"paired.json").read_bytes())
audit = {}
for label, db in [("v24","gymstar_base25"),("v25","gymstar_eval25"),("android","gymstar_fault25")]:
    sql = """SELECT json_agg(json_build_object('template',source_template_id,
              'selection',selection_id,'month',month,'version',version,'created',created_at))
              FROM fitness.monthly_planner_revisions WHERE source_template_id IS NOT NULL"""
    data = json.loads(subprocess.check_output(["docker","exec","gymstar-langgraph-dev","psql",
        "-U","preview","-d",db,"-Atc",sql]))
    by_id = {row["template"]:row for row in data}
    if label != "android":
        for case in pairs:
            row = case[label]
            if row["ok"]:
                item = by_id[row["template"]]
                assert item["selection"] == row["selection"] and item["version"] == row["version"]
                assert item["month"][:7] == case["input"]["start"][:7]
                item["caseId"] = row["id"]
    else:
        assert sorted(x["month"][:7] for x in data) == ["2029-04","2029-05","2029-07"]
    audit[label] = data
    print(label,len(data))
(out/"saved-revisions.json").write_text(json.dumps(audit,indent=2),encoding="utf8")
