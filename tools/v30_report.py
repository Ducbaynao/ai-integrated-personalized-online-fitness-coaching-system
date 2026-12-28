"""Audit synthetic test traces, separate assisted turns and first attempts."""
import csv,json,statistics,collections
from pathlib import Path
root=Path("scratch/v30")
def read(label):
    rows={}
    for result in sorted((root/label).glob("*/result.json")):
        r=json.loads(result.read_text(encoding="utf8"))
        j=r["job"]
        events=[json.loads(line) for line in result.with_name("trace.jsonl").read_text(encoding="utf8").splitlines()]
        turns=[json.loads(body) for path,_,status,body in events if path.endswith('/turns') and status==200]
        vision=next((t["recognition"] or {} for t in turns if t.get("attachedMediaId")), {})
        ok=r["ok"] and r["stage"]=="verified" and r["meals"]==21
        if ok:
            assert vision.get("decision")=="SUPPORTED"
            snapshots=[json.loads(body)[0] for path,_,status,body in events if path.endswith("/drafts") and status==200]
            a,z=snapshots[-2:]
            assert a["revision"]+1==z["revision"]
            date=j["start"]
            def core(day):
                return [{k:x.get(k) for k in ("displayName","sets","kind","count","catalogVariationId","sessionId","restSeconds")} for x in day["exercises"] if x["displayName"]!="Pull Up"]
            assert core(a["payload"]["days"][date])==core(z["payload"]["days"][date])
            assert any(path.endswith("/apply-range") and status==200 for path,_,status,_ in events)
        rows[j["id"]]=dict(id=j["id"],start=j["start"],group=j["id"]//20+1,ok=ok,
            turns=" | ".join(j["turns"]),clarified=r.get("clarified",False),vision=vision.get("resultSource"),stage=r["stage"],
            intermediate="/".join(t["resultType"] for t in turns[4:-2]) if ok else "",ms=r["ms"],response=r.get("question"),cid=r.get("cid"))
    return rows

data={name:read(name) for name in ["basefinal","baseretry","release","photofinal","rerun"] if (root/name).exists()}
summary={}
for target,first,second in [("V29","basefinal","baseretry"),("V30","release","rerun")]:
    data[target]=data[first]|data.get(second,{})
for name,rows in data.items():
    if not rows:continue
    for i,r in rows.items():
        if name!="photofinal" and i in data["basefinal"]:
            base=data["basefinal"][i]
            assert (r["turns"],r["start"])==(base["turns"],base["start"])
    summary[name]=dict(n=len(rows),verified=sum(r["ok"] for r in rows.values()),
        by_group=[sum(r["ok"] for r in rows.values() if r["group"]==g) for g in range(1,6)],
        failed=sorted(i for i,r in rows.items() if not r["ok"]),
        clarification_success=sum(r["ok"] and r["clarified"] for r in rows.values()),
        stage=collections.Counter(r["stage"] for r in rows.values()),
        recognition_source=collections.Counter(r["vision"] for r in rows.values()),
        median_ms=statistics.median(r["ms"] for r in rows.values()))
print(summary)
(root/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf8")
with (root/"cases.csv").open("w",encoding="utf-8-sig",newline="") as f:
    w=csv.DictWriter(f,fieldnames=["run",*next(iter(data["basefinal"].values())).keys()])
    w.writeheader()
    for run,rows in data.items():
        for i in sorted(rows):w.writerow(dict(run=run,**rows[i]))

