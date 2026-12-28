"""Summarize immutable real-run results, retaining first-pass failures."""
import json
import statistics
import re
from pathlib import Path
from collections import Counter

folder = Path(__file__).resolve().parents[1] / "docs/08-ai/v24/e2e"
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

before,after=load("first"),load("fixed")
assert set(before)==set(after)==set(range(100))
report={"first":summary(before),"fixed":summary(after)}
for path in sorted(folder.glob("release*.jsonl")):
    report[path.stem]=summary(load(path.stem))
for label, log_name in [("first","bench24"),("fixed","retest24"),("release","release24"),("releasecheck","check24")]:
    log = folder.parents[3] / "scratch/langgraph-v2" / ("backend-v21-"+log_name+".log")
    if not log.exists() or label not in report:
        continue
    calls={run:int(n) for run,n in re.findall(r"stage=V4_TURN runId=([a-z0-9-]+).*?modelCalls=(\d+)",log.read_text(encoding="utf8",errors="replace"))}
    evidence={i:{k:calls[k] for k in row["runs"] if k in calls} for i,row in load(label).items()}
    report[label]["casesWithModelCall"]=sum(any(r.values()) for r in evidence.values())
    (folder/(label+"-model.json")).write_text(json.dumps(evidence,indent=2),encoding="utf8")
print(report)
(folder/"summary.json").write_text(json.dumps(report,indent=2),encoding="utf8")
