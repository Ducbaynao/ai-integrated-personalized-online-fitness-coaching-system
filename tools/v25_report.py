"""Summarize immutable real-run results, retaining first-pass failures."""
import json
import statistics
import re
from pathlib import Path
from collections import Counter

folder = Path(__file__).resolve().parents[1] / "docs/08-ai/v25/e2e"
jobs = json.loads((folder / "inputs.json").read_bytes())

def load(label):
    lines = (folder / (label + ".jsonl")).read_text(encoding="utf8").splitlines()
    rows = {r["id"]:r for line in lines if (r:=json.loads(line))}
    assert len(rows)==len(lines)
    for i,r in rows.items():
        if r["ok"]:
            assert r["stage"]=="verified" and r["selection"] and r["template"]
            assert len(r["exercises"])==7 and r["meals"]==21
            assert sum(bool(x) for x in r["exercises"]) == jobs[i]["frequency"]
    return rows

def summary(rows):
    times=sorted(r["ms"] for r in rows.values())
    return dict(total=len(rows),passed=sum(r["ok"] for r in rows.values()),
                stages=dict(Counter(r["stage"] for r in rows.values())),
                failed=sorted(i for i,r in rows.items() if not r["ok"]),
                meanMs=round(statistics.mean(times)),medianMs=statistics.median(times),
                p95Ms=times[(95*len(times)-1)//100])

before,after=load("v24"),load("v25")
assert set(before)==set(after)==set(range(100))
report={"v24":summary(before),"v25":summary(after)}
for path in sorted(folder.glob("retry*.jsonl")):
    report[path.stem]=summary(load(path.stem))
for label, log_name in [("v24","base25"),("v25","eval25"),("retry25","eval25"),("retry24","base25")]:
    log = folder.parents[3] / "scratch/langgraph-v2" / ("backend-v21-"+log_name+".log")
    if not log.exists() or label not in report:
        continue
    calls={run:int(n) for run,n in re.findall(r"stage=V4_TURN runId=([a-z0-9-]+).*?modelCalls=(\d+)",log.read_text(encoding="utf8",errors="replace"))}
    evidence={i:{k:calls[k] for k in row["runs"] if k in calls} for i,row in load(label).items()}
    report[label]["casesWithModelCall"]=sum(any(r.values()) for r in evidence.values())
    (folder/(label+"-model.json")).write_text(json.dumps(evidence,indent=2),encoding="utf8")
report["initialPaired"] = {
    "gained":sorted(i for i in before if not before[i]["ok"] and after[i]["ok"]),
    "lost":sorted(i for i in before if before[i]["ok"] and not after[i]["ok"]),
    "bothFailed":sorted(i for i in before if not before[i]["ok"] and not after[i]["ok"])
}
for label,rows,start in [("24",before,85),("25",after,5)]:
    retry=load("retry"+label)
    assert set(retry)==set(range(start,100))
    assert not any(rows[i]["ok"] for i in retry)
    rows.update(retry)
    report["resumed"+label]=summary(rows)
    evidence={}
    for prefix in ["v","retry"]:
        evidence.update(json.loads((folder/(prefix+label+"-model.json")).read_bytes()))
    report["resumed"+label]["casesWithModelCall"]=sum(any(r.values()) for r in evidence.values())
report["paired"]={
    "gained":sorted(i for i in before if not before[i]["ok"] and after[i]["ok"]),
    "lost":sorted(i for i in before if before[i]["ok"] and not after[i]["ok"]),
    "bothFailed":sorted(i for i in before if not before[i]["ok"] and not after[i]["ok"])
}
(folder/"paired.json").write_text(json.dumps([dict(input=jobs[i],v24=before[i],v25=after[i]) for i in range(100)],ensure_ascii=False,indent=2),encoding="utf8")
print(report["resumed24"],report["resumed25"],report["paired"])
(folder/"summary.json").write_text(json.dumps(report,indent=2),encoding="utf8")
