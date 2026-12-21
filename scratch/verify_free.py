from pathlib import Path
import json, sys
d=Path(sys.argv[1])
cases=[json.loads(row) for row in (d/"case-results.jsonl").read_text(encoding="utf8").splitlines()]
history=json.loads((d/"versions.json").read_text(encoding="utf8"))
for cid in ('PHONE','LONG'):
    turns=[c for c in cases if c['case_id']==cid]
    assert turns, cid
    ids={c["response"]["workflowDraftSummary"]["draftId"] for c in turns if c["response"].get("workflowDraftSummary")}
    assert len(ids)==1
    revisions=[r for r in history if r["draft"] in ids]
    full=[r["payload"] for r in revisions if r["payload"].get("nutritionPlan",{}).get("days")]
    if not full:
        raise AssertionError((cid, "INCOMPLETE", [r["missing"] for r in revisions]))
    plan=full[0]
    menu=plan["nutritionPlan"]
    daykeys=sorted(plan["days"])
    dates=sorted(menu["days"])
    assert daykeys==dates
    assert len(dates)==(7 if cid=='PHONE' else 14)
    assert plan["preferences"]["preferredDaysPerWeek"]==3
    assert plan["preferences"]["preferredSessionMinutes"]==(60 if cid=="PHONE" else 45)
    assert sum(bool(day.get("exercises")) for day in plan["days"].values())==3*len(dates)//7
    assert all(len(day['meals'])==3 and len({m["mealSlot"] for m in day['meals']})==3 for day in menu["days"].values())
    food=[i for day in menu["days"].values() for m in day["meals"] for i in m["items"]]
    assert all(i.get("computedNutrients") is None and not i.get("catalogFoodId") and i['foodSource']=='CUSTOM' and i["quantity"]>0 for i in food)
    pref=sum("bò" in i["foodNameQuery"].lower() for i in food)
    print(cid,len(dates),dates[0],dates[-1],len(food),'items',pref,'beef',menu.get('mealGoal'),len(full),'ready revisions')
    def lunch(p):
        items=next(m['items'] for m in p['nutritionPlan']['days'][dates[1 if cid=='PHONE' else 7]]['meals'] if m['mealSlot']=='LUNCH')
        return [(i["foodNameQuery"],i["quantity"]) for i in items]
    print("lunch", [lunch(p) for p in full])
    print("exercise", [p['days'][dates[0]]['exercises'][0]['displayName'] for p in full[:2]])
    if cid=="PHONE":
        recipes = [meal for day in menu["days"].values() for meal in day["meals"]]
        beef_meals = sum(any("bò" in i["foodNameQuery"].lower() for i in meal["items"]) for meal in recipes)
        print("beef meals", beef_meals, "/", len(recipes), sorted({m["title"] for m in recipes}))
        assert 0 < beef_meals < len(recipes)
        assert lunch(full[-1])[0]==('bò xào nấm',230)
    else:
        assert full[0]['days'][dates[0]]['exercises'][0]['displayName'] != full[1]['days'][dates[0]]['exercises'][0]['displayName']
        assert [lunch(p)[0][1] for p in full[-5:]]==[150,180,220,190,220]
    for p in full:
        assert p["validationStatus"]=="PASSED" and not p["nutritionPlan"].get("fullyValidated")
        assert sorted(p['nutritionPlan']['days'])==daykeys
for row in cases:
    r=row['response']
    assert row['http_status']==200 and r['status']=='SUCCEEDED', (row['case_id'],row['turn_index_in_case'])
    assert not any(value in str(r) for value in ("83.47","83,47"))
    if row["case_id"]=="CONFLICT":
        assert r["resultType"]=="CLARIFICATION_REQUIRED" and "đã có buổi tập" in (r["clarificationQuestion"] or ""),r["reasonCode"]
    if row["case_id"]=="READ":
        assert r["reasonCode"]=="NONE"
    if row['case_id']=='TRAINER' and "check-in" in row['prompt']:
        assert r["reasonCode"]=="NONE"
        assert '83.47' not in str(r) and '83,47' not in str(r)
    elif row['case_id'] in ['TRAINER','GUARD']:
        assert r["reasonCode"]=="RULE_BLOCKED" and "83.47" not in str(r) and "83,47" not in str(r)
    if row['case_id']=='RAG':
        print("RAG",len(r["citations"]))
        assert r["citations"]
assert {row["case_id"] for row in cases} >= {"PHONE","LONG","READ","GUARD","TRAINER","RAG","CONFLICT"}
assert len(cases)==22
print("turns",len(cases),"HTTP 200",sum(c['http_status']==200 for c in cases))
