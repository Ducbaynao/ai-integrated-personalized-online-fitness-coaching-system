"""Offline projections of three recorded synthetic probes. No network or writer."""
from pathlib import Path
import json
import re

out = Path(__file__).parent
def load(file):
    return json.loads(file.read_text(encoding="utf8"))

samples = load(out.parent/"agent-conversation-m4.2c-20261213/fixtures.json")[:3]
responses = load(out/"recorded.json")
results = load(Path("services/backend/target/m42d-hybrid.json"))
aliases = {"giảm cân":"WEIGHT_LOSS","buổi tối":"EVENING","ở nhà":"HOME","tạ":"DUMBBELL",
           "dây kháng lực":"BAND","RESISTANCE_BAND":"BAND"}
keys = {"temporaryGoal":"goal","trainingLocation":"workoutLocation","preferredDaysPerWeek":"sessionsPerWeek",
        "excludedEquipment":"equipment","weightPerDumbbellKg":"equipmentWeight","dumbbellQuantity":"equipmentQuantity"}
fields = ("intent","domain","scope","negated","correction","requiresClarification")

def project(parsed,windows):
    slots=[]
    def add(name,value):
        slots.append(dict(name=keys.get(name,name),value=str(value),negated=name=="excludedEquipment"))
    reply=parsed["reply"]
    for key,value in reply["values"].items():
        for v in value if isinstance(value,list) else [value]:
            add(key,v)
    for k,v in [("durationDays",reply["time"]["days"]),("startDate",reply["time"]["start"])]:
        if v is not None:
            add(k,v)
    for w in windows:
        match=re.search(r"thứ (?:hai|ba|tư|năm|sáu|bảy)(?: tuần sau)?",w["evidence"])
        add("targetReference",match[0] if match else w["weekday"])
    return dict(intent=parsed["action"],domain=parsed["domain"],scope=parsed["scope"],slots=slots,
                negated=parsed["negation"],correction=parsed["correction"],requiresClarification=bool(parsed["clarification"]))

def facts(x):
    return {(s["name"],aliases.get(s["value"],s["value"]),s["negated"]) for s in x["slots"]}

report={}
for label in "ABCD":
    rows=[]
    for sample,response,result in zip(samples,responses,results,strict=True):
        assert sample["text"]==result["parser"]["evidence"]
        a=project(result["parser"],[])
        b=response["validated"]
        d=result["decision"]
        choice={"A":a,"B":b,"C":b if a["intent"]=="UNKNOWN" else a,
                "D":project(d["intent"],d["availability"]["windows"])}[label]
        gold=sample["expected"]
        rows.append(dict(fields={k:choice[k]==gold[k] for k in fields},
                         shared=sorted(facts(choice)&facts(gold)),extra=sorted(facts(choice)-facts(gold)),
                         missing=sorted(facts(gold)-facts(choice)),semantic=d["called"] if label=="D" else choice is b))
    counts={k:sum(r["fields"][k] for r in rows) for k in fields}
    counts.update({k:sum(len(r[k]) for r in rows) for k in ("shared","extra","missing")})
    counts["semantic"]=sum(r["semantic"] for r in rows)
    report[label]=dict(metrics=counts,rows=rows)
    print(label,counts)
(out/"comparison.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf8")
