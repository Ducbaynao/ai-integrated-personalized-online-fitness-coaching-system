"""Summarize paired runs without replacing first-attempt failures."""
import json
from pathlib import Path
from statistics import median

root = Path("scratch/v28")
def rows(name):
    data = [json.loads(p.read_text(encoding="utf8")) for p in (root/name).glob("*/result.json")]
    return {r["id"]:r for r in data}

def summary(data):
    complete = [i for i,r in data.items() if r["ok"] and r["stage"]=="verified" and r.get("meals")==21]
    return dict(n=len(data),verified=len(complete),groups=[sum(i//20==g for i in complete) for g in range(5)],
                failed=sorted(set(data)-set(complete)),median_ms=median(r["ms"] for r in data.values()) if data else None)

base,main=rows("baseline"),rows("main")
assert all(base[i]["job"]==main[i]["job"] for i in base.keys() & main.keys())
result={"V27":summary(base),"V28":summary(main)}
merged=dict(main)
final={}
for folder in sorted(root.glob("retest*"),key=lambda p:(p.name.startswith("retest-recovery"),p.name)):
    if folder.is_dir():
        retry=rows(folder.name)
        assert all(main[i]["job"]==r["job"] for i,r in retry.items())
        result[folder.name]=summary(retry)
        merged.update(retry)
        if folder.name in ("retest1","retest2"):
            assert not final.keys() & retry.keys()
            final.update(retry)
result["V28_final"]=summary(final)
if len(final)==len(base)==100:
    import csv
    with (root/"paired.csv").open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f)
        w.writerow(["id","start","goal","message","turns","v27","v28_initial","v28_final","v27_ms","v28_final_ms","v28_question"])
        for i in range(100):
            j=base[i]["job"]
            w.writerow([i,j["start"],j["goal"],j["message"]," | ".join(j["turns"]),base[i]["stage"],main[i]["stage"],final[i]["stage"],base[i]["ms"],final[i]["ms"],final[i]["question"]])

result["V28_latest_per_case"]=summary(merged)
print(json.dumps(result))
(root/"comparison.json").write_text(json.dumps(result,indent=2),encoding="utf8")

