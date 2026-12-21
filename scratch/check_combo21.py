"""Verify the seven API turns and the saved draft history without provider calls."""
import json
from pathlib import Path
import sys

root = Path(sys.argv[1])
read = lambda name: (root / name).read_text(encoding='utf8')
history = json.loads(read("versions.json"))
turns = [json.loads(line) for line in read("case-results.jsonl").splitlines()]
assert [row["rev"] for row in history] == list(range(1,len(history)+1))
assert len({row["draft"] for row in history}) == 1
offset=len(history)-5
assert [((row["response"].get("workflowDraftSummary") or {}).get("revision")) for row in turns[-6:]] == [
    offset+1,offset+2,offset+3,None,offset+4,offset+5]
assert turns[-3]["response"]["resultType"] == "CLARIFICATION_REQUIRED"
plans = [row["payload"] for row in history[-5:]]
if offset > 1 and history[offset-1]["payload"].get("days"):
    assert history[offset-1]["payload"]["days"] == plans[0]["days"]
    print("Workout unchanged after meal retry")
prefs = plans[0]["preferences"]
assert prefs["temporaryGoal"] == "MUSCLE_GAIN" and prefs["equipment"] == ["DUMBBELL"]
assert prefs["preferredDaysPerWeek"] == 3 and prefs["preferredSessionMinutes"] == 45
assert prefs["noAllergiesReported"] and prefs["noLimitations"]
dates = sorted(plans[0]["days"])
assert len(dates) == 3
def meals(plan):
    return plan["nutritionPlan"]["days"]
for i, plan in enumerate(plans):
    assert plan["preferences"] == prefs
    assert plan["validatedRevision"] == plan["nutritionPlan"]["validatedRevision"] == i+offset+1
    assert sorted(plan["days"]) == sorted(meals(plan)) == dates
    assert plan["combinedRequested"] and plan["validationStatus"] == "PASSED"
    assert plan["nutritionPlan"]["mealGoal"] == "Tăng cơ"
    assert plan["nutritionPlan"]["dietaryProfile"]["allergyStatus"] == "NONE_DECLARED_EXPLICITLY"
    assert plan["nutritionPlan"]["dietaryProfile"] == plans[0]["nutritionPlan"]["dietaryProfile"]
    for day in dates:
        assert meals(plan)[day]["meals"]
        assert [m["items"] for m in meals(plan)[day]["meals"]] == [m["items"] for m in meals(plans[0])[day]["meals"]]
        if day != dates[0]:
            assert plan["days"][day] == plans[0]["days"][day]
            assert meals(plan)[day]["meals"] == meals(plans[0])[day]["meals"]
    breakfast = next(m for m in meals(plan)[dates[0]]["meals"] if m["mealSlot"] == "BREAKFAST")
    time = breakfast.get("time") or breakfast.get("suggestedTime")
    start = plan["days"][dates[0]]["exercises"][0]["time"]
    print(i+offset+1,start,time,plan["nutritionPlan"]["validationStatus"])
    if i:
        assert time == [None,"07:15","07:45","08:15","07:45"][i]
        assert start == [None,"18:00","18:00","16:00","18:00"][i]
assert plans[2]["days"] == plans[4]["days"]
assert meals(plans[2]) == meals(plans[4])
assert json.loads(read("db-mutation-check.json"))["row_counts_unchanged_in_checked_tables"]
print("PASS")
