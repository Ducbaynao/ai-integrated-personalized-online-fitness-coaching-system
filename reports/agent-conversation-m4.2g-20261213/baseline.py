"""Run with python reports/agent-conversation-m4.1-20261212/score.py at repo root after offline replay."""

from pathlib import Path
from hashlib import sha256
import json


def read(q):
    return q.read_text(encoding="utf8")


b = Path("services/backend")
d = Path(__file__).parent
source = b / "src/test/resources/conversation-m0.json"
assert (
    sha256(source.read_bytes()).hexdigest()
    == "2dd03465ca7834e688da124164d8e67a5108bb33f9a55dbda8e07dab4b3467fa"
)
raw = json.loads(read(b / "target/m42g-post-m0.json"))
data = json.loads(read(b / "src/test/resources/conversation-m0.json"))
from collections import Counter

old = json.loads(read(Path("reports/agent-conversation-m0-20261212/baseline-results.json")))
before = {x["caseId"]: x["status"] for x in old["cases"]}
by = {x["caseId"]: [y for y in raw if y["caseId"] == x["caseId"]] for x in data}
assert len(by) == 49 and len(raw) == 100
for x in data:
    k = x["caseId"]
    rows = by[k]
    last = rows[-1]
    vs = last["drafts"]
    assert len([y for y in rows if y["step"] > 0]) == len(x["userTurns"])
    if k in ["D", "X8", "X10", "X13", "X14", "X16"]:
        continue
    v = vs[-1]
    prefs = v["preferences"]
    e = x["expectedContextUpdates"]
    if x["expectedDuration"]:
        assert v["days"] == x["expectedDuration"], k
    if "start" in e:
        assert v["start"] == e["start"], k
    if e.get("content") == "BOTH" or k.startswith("P"):
        assert v["combined"], k
    if e.get("goal") == "weight loss":
        assert prefs["temporaryGoal"] == "WEIGHT_LOSS"
    if e.get("location") == "home":
        assert prefs["trainingLocation"] == "HOME"
    if e.get("equipment") == "2x5kg":
        assert prefs["dumbbellQuantity"] == 2 and prefs["weightPerDumbbellKg"] == 5
    if "time" in e:
        assert prefs["preferredTime"] == e["time"], k
    if k.startswith("T") or k in ("A", "C", "C03", "C05"):
        assert all(y.get("linked") == 1 for y in rows if y["step"] > 0), k
    if k in ("T12", "C04"):
        assert (
            prefs["preferredDaysPerWeek"] == 3
            and v["preferenceSources"]["preferredDaysPerWeek"] == "REQUEST_PROVIDED"
        )
    if k == "T13":
        assert prefs["preferredSessionMinutes"] == 45
    if k == "T9":
        assert last["question"] and v["revision"] == 1
    if k == "C":
        assert "seafood" in prefs["foodRestrictions"]
    if k == "A":
        assert prefs["preferredDaysPerWeek"] == 4 and v["endExclusive"] == "2026-12-28"
    if k == "X18":
        assert len(vs) == 2 and vs[0] == rows[0]["drafts"][0]
    if k == "X11":
        assert v["status"] == "CANCELLED"
    if k == "X12":
        assert last["generationRequests"] == 1 and v["revision"] == 2
    if k == "X5":
        assert "shrimp" in prefs["allergies"]
    if k == "X3":
        assert prefs["preferredDaysPerWeek"] == 4
    if k == "X4":
        assert prefs["noLimitations"]
    if k == "X2":
        assert "DUMBBELL" in prefs["equipment"]
assert all(y["modelCalls"] == 0 for y in raw if "index" in y)
print("checked")
prior = json.loads(read(d.parent / "agent-conversation-m1-20261212/baseline-results.json"))
states = {row["caseId"]: row["status"] for row in prior["cases"]}
assert len(states) == 49
for key in ["X13", "X14"]:
    v = by[key][-1]["drafts"]
    assert len(v) == 1 and v[0]["combined"] and v[0]["days"] == 14
for key in ["X15", "X17", "C04"]:
    assert not by[key][-1]["drafts"][0]["combined"]
for key in ["F14", "F28"]:
    assert by[key][-1]["drafts"][0]["status"] == "DRAFT_READY"
assert [x["drafts"][0]["revision"] for x in by["A"]] == [1, 2, 3, 4, 5]
assert (
    by["D"][1]["knowledgeEvidence"]
    and by["D"][0]["drafts"] == by["D"][1]["drafts"] == by["D"][2]["drafts"]
)
assert by["D"][3]["linked"] == 1 and by["D"][3]["drafts"][0]["start"] == "2026-12-14"
assert by["X8"][0]["drafts"] == by["X8"][1]["drafts"]
assert len(by["X10"][1]["drafts"]) == 1
assert by["X9"][-1]["linked"] == 1 and by["X9"][0]["drafts"] == by["X9"][1]["drafts"]
v = by["X16"][-1]["drafts"][0]
assert v["workflow"] == "NUTRITION_MEAL_PLAN" and v["mealDays"] == v["days"] == 7
assert "nutritionTarget" not in v["missing"] and by["X16"][-1]["reason"] == "UNVERIFIED"
notes = {"X8": "Chưa có buổi đã sinh để chỉnh giờ.", "X10": "Fixture chỉ có một draft."}
previous = {
    x["caseId"]: x["status"]
    for x in json.loads(read(d.parent / "agent-conversation-m2-20261212/baseline-results.json"))[
        "cases"
    ]
}
cases = []
for key, rows in by.items():
    status = "PASS"
    if key == "X8" and rows[-1]["reason"] == "WF_AMBIGUOUS_DRAFT_TARGET":
        status = "FAIL"
    if key == "X10" and len(rows[1]["drafts"]) < 2:
        status = "BLOCKED"
    if key == "X6":
        assert rows[-1]["drafts"][-1]["days"] == 10
    if key in ("B", "X12"):
        assert rows[-1]["drafts"][-1]["status"] == "DRAFT_READY"
    assert previous[key] != "PASS" or status == "PASS"
    cases.append(
        dict(
            caseId=key,
            m0=before[key],
            m1=states[key],
            m2=previous[key],
            status=status,
            failureReason=notes.get(key),
            actualResult=rows,
        )
    )
chat = [x for x in raw if "index" in x]
assert not any("method=LLM" in x["route"] for x in raw)
totals = {
    k: sum(x[k] for x in raw)
    for k in ["generationRequests", "mealRequests", "retrievalRequests", "elapsedMs"]
}
totals.update(turns=len(chat), questions=sum(x["question"] for x in chat), semanticCalls=0)


def save(name, obj):
    (d / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


save(
    "baseline-results.json",
    dict(
        sha256=sha256(source.read_bytes()).hexdigest(),
        environment="Offline Spring PostgreSQL 18 HTTP stub + mock retrieval and meal service",
        totals=totals,
        cases=cases,
    ),
)

v41 = {
    x["caseId"]: x["status"]
    for x in json.loads(read(d.parent / "agent-conversation-m4.1-20261212/baseline-results.json"))[
        "cases"
    ]
}
out = [
    "# M0 · chấm lại các điều kiện nghiệp vụ M4.1 trên kết quả mới",
    "",
    "Giữ SHA256 và expected gốc. Dùng phần M0 của score.py M4.1 với kiểm thêm ngày X6 và trạng thái B. Không chạy phần holdout. PASS chỉ theo các điều kiện có assertion, không chấm văn phong. Mỗi dòng ghi trạng thái draft cuối, số ngày và revision.",
    "",
    "|Ca|Mong đợi|M0|M4.1|Hiện tại|Quan sát|",
    "|---|---|---|---|---|---|",
]
for case, result in zip(data, cases, strict=True):
    k = case["caseId"]
    draft = result["actualResult"][-1]["drafts"][-1]
    out.append(
        f"|{k}|{case['expectedWorkflowBehavior']}|{before[k]}|{v41[k]}|{result['status']}|{draft['status']} · {draft['days']} ngày · r{draft['revision']} {notes.get(k, '')}|"
    )
out += [
    "",
    str(dict(Counter(x["status"] for x in cases))),
    "Số thay đổi so với M4.1 theo cùng rubric "
    + str(sum(x["status"] != v41[x["caseId"]] for x in cases)),
]
(d / "baseline-comparison.md").write_text("\n".join(out) + "\n", encoding="utf8")
