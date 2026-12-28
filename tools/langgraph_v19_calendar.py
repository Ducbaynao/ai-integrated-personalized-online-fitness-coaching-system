"""Compare the synthetic Expo user's selected month with the actual final draft."""
import json
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parents[1]/"docs/08-ai/v19/expo"
sql="""select json_build_object('version',r.version,'month',r.month,'template',r.source_template_id,
'status',s.status,'start',s.applied_start_date,'endExclusive',s.applied_end_exclusive,
'days',r.days->'days') from fitness.monthly_planner_revisions r
join fitness.monthly_planner_months m on m.revision_id=r.id
join fitness.monthly_planner_selections s on s.id=r.selection_id
join fitness.users u on u.id=r.student_id
where u.email='s-dom1@synthetic.fit.local' and r.month='2027-03-01'
and r.source_template_id='12494416-4d56-32d5-9ba6-3656d9c6738c'"""
row=json.loads(subprocess.check_output(["docker","exec","gymstar-langgraph-dev","psql","-X","-U","preview","-d","gymstar_v2","-At","-c",sql],encoding="utf8"))
drafts=json.loads((root/"16544ab1-f88d-48df-93b4-b3b9c4526c8b.json").read_text(encoding="utf8"))
assert len({d["nonTimeDigest"] for d in drafts})==1 and len(drafts)==4
draft=drafts[-1]
assert row["status"]=="ACTIVE" and row["start"]=="2027-03-15" and row["endExclusive"]=="2027-03-22"
days=row.pop("days")
row["calendar"]={}
for n in range(15,22):
    day=days[str(n)]
    key=f"2027-03-{n}"
    meals=[m["time"] for m in day["meals"]]
    workout=[e.get("time") for e in day.get("exercises",[])]
    print(n,meals,workout)
    assert meals==[draft["meals"][key][slot] for slot in ("BREAKFAST","LUNCH","DINNER")]
    assert workout==draft["workouts"].get(key,[0,[]])[1]
    row["calendar"][key]={"meals":meals,"exercises":workout}
(root/"calendar.json").write_text(json.dumps(row,indent=2)+"\n",encoding="utf8")
