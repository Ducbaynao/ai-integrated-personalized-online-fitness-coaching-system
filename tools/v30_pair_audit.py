"""Reconstruct paired outcomes from immutable test responses; no live requests."""
from pathlib import Path
import csv,json,datetime as dt,collections
root=Path("scratch/v30")
def get(run,i):
    p=root/run/str(i)
    return json.loads((p/"result.json").read_text(encoding="utf8"))
def audit(run,i):
    p=root/run/str(i)
    r=get(run,i)
    events=[json.loads(x) for x in (p/"trace.jsonl").read_text(encoding="utf8").splitlines()]
    turns=[json.loads(b) for path,_,s,b in events if path.endswith("/turns") and s==200]
    t=next(k for k,x in enumerate(turns) if x.get("attachedMediaId"))
    start=r["job"]["start"]
    apply,=[k for k,(path,_,s,b) in enumerate(events) if path.endswith("/"+r["template"]+"/apply-range") and s==200]
    months={path[-7:]:json.loads(b)["days"] for path,_,s,b in events[apply+1:] if "/planner/months/" in path and s==200}
    selection=next(json.loads(b) for path,_,s,b in events[apply+1:] if path.endswith("/active-selection") and s==200)
    assert selection["templateId"]==r["template"] and selection["appliedStartDate"]==start
    found=[]
    for offset in range(7):
        d=dt.date.fromisoformat(start)+dt.timedelta(days=offset)
        day=months[str(d)[:7]][str(d.day)]
        assert len(day["meals"])==3 and len(day["exercises"])==r["exercises"][offset]
        for x in day["exercises"]:
            if x["name"]=="Pull Up":
                assert int(x["sets"])==int(x["count"])==1
                found.append((str(d),x["time"]))
    assert len(found)==1 and found[0][0]==start
    return found[0][1],turns[t]["recognition"]["resultSource"],turns[t+1]["resultType"]
rows=[]
for i in range(100):
    old="baseretry" if (root/"baseretry"/str(i)).exists() else "basefinal"
    new="rerun" if (root/"rerun"/str(i)).exists() else "release"
    a,b,c=get(old,i),get("release",i),get(new,i)
    assert a["job"]==b["job"]==c["job"] and a["stage"]=="reference"
    clock,source,mid=audit(new,i)
    rows.append(dict(id=i,group=i//20+1,date=c["job"]["start"],turns=" | ".join(c["job"]["turns"]),v29_run=old,v29_stage=a["stage"],v29_reply=a.get("question"),v30_first=b["stage"],v30_final=c["stage"],run=new,extra_date=c["clarified"],vision=source,knowledge=mid if 20<=i<80 else "",pull_up_time=clock,meals=21,ms=c["ms"]))
with (root/"paired.csv").open("w",encoding="utf-8-sig",newline="") as f:
    w=csv.DictWriter(f,fieldnames=rows[0].keys())
    w.writeheader()
    w.writerows(rows)
print(len(rows),collections.Counter(x["knowledge"] for x in rows),audit("photofinal",0))
print([x for x in rows if x["run"]=="rerun"])
