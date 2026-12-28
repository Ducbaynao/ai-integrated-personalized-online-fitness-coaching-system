"""Read-only usage totals for synthetic benchmark conversations, never user accounts."""
from pathlib import Path
import json, subprocess, sys, uuid, csv
root=Path("scratch/v364")
out=root/"scores"
out.mkdir(exist_ok=True)
for label in sys.argv[1:]:
    if not label.isalnum():
        raise ValueError(label)
    is_old=label=="frozen"
    folder=(Path("scratch/v35") if is_old else root)/label
    database="gymstar_release35" if is_old else "gymstar_eval364"
    ids={}
    for path in folder.glob("*/result.json"):
        d=json.loads(path.read_text(encoding="utf8"))
        if d.get("cid"):
            ids[str(uuid.UUID(d["cid"]))]=int(d["id"])
    if not ids:
        continue
    values=",".join(f"({i},'{cid}'::uuid)" for cid,i in ids.items())
    sql=f"""WITH cases(i,cid) AS (VALUES {values}), 
      links AS (
       SELECT i, ai_run_id FROM cases JOIN fitness.ai_conversation_turns t ON t.conversation_id=cases.cid
       UNION
       SELECT i, ai_run_id FROM cases JOIN fitness.ai_workflow_drafts d ON d.conversation_id=cases.cid
       JOIN fitness.ai_workflow_draft_revisions v ON v.draft_id=d.id)
      SELECT i, count(id), count(input_token_count), coalesce(sum(input_token_count),0),
        coalesce(sum(output_token_count),0) FROM links l LEFT JOIN fitness.ai_runs r ON l.ai_run_id=r.id
        GROUP BY i ORDER BY i;"""
    r=subprocess.run(["docker","exec","-i","gymstar-langgraph-dev","psql","-v","ON_ERROR_STOP=1","-U",
          "preview","-d",database,"-At"],input=sql,text=True,capture_output=True)
    if r.returncode:
        raise ValueError(r.stderr[:400])
    results=[list(map(int,line.split("|"))) for line in r.stdout.splitlines()]
    with (out/(label+"_usage.csv")).open("w",newline="") as f:
        w=csv.writer(f)
        w.writerow(["id","runs","metered","input","output"])
        w.writerows(results)
    print(label,len(results),[sum(x[i] for x in results) for i in range(1,5)])
