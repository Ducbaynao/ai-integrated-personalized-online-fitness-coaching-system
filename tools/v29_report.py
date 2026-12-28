"""Read-only audit of response traces; never send credentials or call the model."""
import csv,json,statistics
from pathlib import Path
root=Path("scratch/v29")

def audit(folder):
    results={}
    for p in (root/folder).glob("*/result.json"):
        r=json.loads(p.read_text(encoding="utf8"))
        j=r["job"]
        ok=r["stage"]=="verified" and r["ok"] and r.get("meals")==21
        if ok:
            events=[json.loads(line) for line in p.with_name("trace.jsonl").read_text(encoding="utf8").splitlines()]
            drafts=[json.loads(body)[0] for path,_,status,body in events if path.endswith("/drafts") and status==200]
            orig,skip,ask,end=drafts[-4:]
            assert orig["revision"]+1==skip["revision"]==ask["revision"]==end["revision"]-1
            assert ask["payload"]==skip["payload"]
            key=j["start"]
            old=orig["payload"]["days"][key]["exercises"]
            current=end["payload"]["days"][key]["exercises"]
            assert not skip["payload"]["days"][key]["exercises"]
            assert [x["displayName"] for x in current].count("Nhảy dây")==1
            def core(rows):
                return [{k:x.get(k) for k in ("displayName","catalogVariationId","sets","kind","count","restSeconds","sessionId")} for x in rows if x["displayName"]!="Nhảy dây"]
            assert core(current)==([] if j["solo"] else core(old))
            assert any(path.endswith("/apply-range") and status==200 for path,_,status,_ in events)
        results[j["id"]]=dict(id=j["id"],group=1+j["id"]//20,solo=j["solo"],start=j["start"],
            messages=" | ".join(j["turns"]),stage=r["stage"],ok=ok,ms=r["ms"],question=r.get("question"),cid=r.get("cid"))
    return results

sets={f:audit(f) for f in ["main","sunday2","sunday3","retry"] if (root/f).exists()}
summary={}
for f,data in sets.items():
    summary[f]=dict(n=len(data),passed=sum(x["ok"] for x in data.values()),failed=[i for i,x in data.items() if not x["ok"]],
        groups=[sum(x["ok"] for x in data.values() if x["group"]==g) for g in range(1,6)],
        median_ms=statistics.median(x["ms"] for x in data.values()) if data else None)
print(summary)
(root/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf8")
with (root/"cases.csv").open("w",encoding="utf-8-sig",newline="") as fh:
    w=csv.DictWriter(fh,fieldnames=["run",*next(iter(sets["main"].values())).keys()])
    w.writeheader()
    for run,data in sets.items():
        for i in sorted(data):w.writerow(dict(run=run,**data[i]))
