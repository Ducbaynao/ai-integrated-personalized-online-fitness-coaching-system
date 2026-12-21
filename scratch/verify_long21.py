from decimal import Decimal as D
from pathlib import Path
import sys,json
from collections import defaultdict, Counter
root=Path(sys.argv[1])
data=lambda name:(root/name).read_text(encoding="utf8")
versions=defaultdict(list)
for r in json.loads(data("versions.json"),parse_float=D):
    versions[r["draft"]].append(r)
turns=[json.loads(s) for s in data("case-results.jsonl").splitlines()]
assert len(turns)==23 and len(versions)==3
verified=set()
keys=["energyKcal","proteinG","carbohydrateG","fatG"]
def check(row,expected):
    assert row["totalsComplete"] and row["totals"]==dict(zip(keys,expected)),(row["totals"],expected)
def menu(p):
    return p["nutritionPlan"]["days"]
def breakfast(p,i):
    return next(m for m in menu(p)[dates[i]]["meals"] if m["mealSlot"]=="BREAKFAST")["time"]
def workout(p,i):
    return p["days"][dates[i]]["exercises"][0]["time"]
for records in versions.values():
    records.sort(key=lambda r:r["rev"])
    assert len(records)>=6
    plans=[r["payload"] for r in records[1:]]
    p=plans[0]
    dates=sorted(p["days"])
    n=len(dates)
    rows=[t for t in turns if t["case_id"]=="LONG"+str(n)]
    assert [r["rev"] for r in records] == list(range(1,len(records)+1))
    assert [((t["response"].get("workflowDraftSummary") or {}).get("revision")) for t in rows] == (
        [1,2,3,4,None,5,6]+([7,8] if n==14 else []))
    assert rows[4]["response"]["resultType"]=="CLARIFICATION_REQUIRED"
    assert rows[0]["response"]["reasonCode"]=="WF_CONTEXT_NEEDS_INPUT"
    if "--slots" in sys.argv:
        assert f"{n}/{n} ngày" in rows[1]["response"]["assistantMessage"]
    print(n,len(plans),[t["latency_ms"] for t in rows],flush=True)
    counts=Counter()
    for i,d in enumerate(dates):
        day=menu(p)[d]
        if p["days"][d]["exercises"]:
            counts["workouts"]+=1
            assert workout(p,i)=="17:00"
            if "--slots" in sys.argv:
                for plan in plans:
                    xs=plan["days"][d]["exercises"]
                    times=[int(x["time"][:2])*60+int(x["time"][3:]) for x in xs]
                    assert [t-times[0] for t in times]==[j*45//len(xs) for j in range(len(xs))]
        total=[0]*4
        assert {m["mealSlot"] for m in day["meals"]} >= {"BREAKFAST","LUNCH","DINNER"}
        for m in day["meals"]:
            meal=[0]*4
            counts["meals"]+=1
            for item in m["items"]:
                counts[item["resolutionStatus"]]+=1
                k=item["catalogFdcId"]-990000
                g=item["quantity"]
                assert 1<=k<=12 and item["computedGrams"]==g and item["catalogRevisionNumber"]==1
                values=[D(x)*g/100 for x in (100+k,k,15,3)]
                assert item["computedNutrients"]==dict(zip(keys,values))
                meal=[a+b for a,b in zip(meal,values)]
            check(m,meal)
            total=[a+b for a,b in zip(total,meal)]
        check(day,total)
        assert day["targetComparison"]["targetMet"] is None
        for q in plans:
            assert q["validationStatus"]=="PASSED"
            if i not in (0,7):
                assert q["days"][d]==p["days"][d]
            if i not in (0,13):
                assert menu(q)[d]["meals"]==day["meals"]
            assert q["preferences"]==p["preferences"] and sorted(menu(q))==sorted(q["days"])==dates
            assert menu(q)[d]["totals"]==day["totals"]
            assert [m["items"] for m in menu(q)[d]["meals"]]==[m["items"] for m in day["meals"]]
    print(counts,flush=True)
    assert counts["workouts"]=={7:3,14:6,3:2}[n]
    assert not rows[4]["response"]["workflowDraftSummary"]
    assert [workout(q,0) for q in plans[:5]]==["17:00","18:00","18:00","16:00","18:00"]
    assert [breakfast(q,0) for q in plans[1:5]]==["07:15","07:45","08:15","07:45"]
    assert plans[2]["days"]==plans[4]["days"] and menu(plans[2])==menu(plans[4])
    if n==14:
        assert workout(plans[5],7)=="18:00" and breakfast(plans[5],13)=="07:30" and breakfast(plans[6],13)=="08:00"
    print("PASS",n)
    verified.add(n)
assert verified=={3,7,14}
assert json.loads(data("db-mutation-check.json"))["row_counts_unchanged_in_checked_tables"]
