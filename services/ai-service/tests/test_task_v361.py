import datetime as dt
from types import SimpleNamespace

import pytest

from app.agent_v2 import task_v36 as agent


@pytest.fixture()
def q(monkeypatch):
    for v in (33, 34, 35, 36, 361):
        monkeypatch.setenv(f"AI_AGENT_V{v}_ENABLED", "true")
    return SimpleNamespace(
        role="STUDENT", media="NONE", context="BOTH", collecting=False,
        message="có", today=dt.date(2026,12,25), startDate=dt.date(2026,12,26), durationDays=7,
        memory={"draftRevision": 8, "workoutDates": ["2026-12-26"],
                    "exercisePreview": {"receipt": "abc","items": [
                        {"date": "2026-12-27","name": "Push Up","ref": "T7"}]},
                    "images": {"T7":"Push Up"}, "restDays": {"2026-12-27":True}})


def decide(q, act="CONFIRM", quote=None):
    state=agent.recall({"query":q})
    if "decision" in state:
        return state["decision"]
    return agent.check(q,state["data"],{"dialogueAct": act, "scope": "WHOLE",
                                          "consent": quote or q.message})


def test_new_session_on_skipped_day(q):
    assert agent.applies(q)
    op, = decide(q).operations
    assert str(op.date)=="2026-12-27"
    assert op.exercise=="V33:YES:abc"
    assert "receipt" not in str(agent.recall({"query":q}))
    q.message="thôi"
    assert decide(q,"DECLINE").operations[0].exercise=="V33:NO:abc"


@pytest.mark.parametrize("day", ["2026-12-25","2027-01-02"])
def test_outside_draft(q, day):
    q.memory["exercisePreview"]["items"][0]["date"]=day
    assert decide(q).action=="ASK"


def test_equipment_and_partial_consent(q):
    q.memory["exercisePreview"]["items"][0]["name"]="Jump Rope"
    assert decide(q).action=="ASK"
    q.message="Đồng ý thêm, tôi có dây nhảy"
    assert decide(q,quote="Đồng ý").action=="EDIT"
    q.message="có nhưng thay bằng squat"
    with pytest.raises(ValueError):
        decide(q)
    q.message="có thêm plank"
    assert decide(q,quote="có").action=="ASK"


def test_no_untrusted_history_or_receipts(q):
    q.memory["recentTurns"]=["secret"]
    view=agent.context(q)
    assert view["pendingTask"]=="ADD_CONFIRM"
    assert "secret" not in str(view) and "abc" not in str(view)
    assert view["calendar"][0]["weekday"]==6
    q.collecting=True
    assert not agent.applies(q)
    assert agent.context(q)["phase"]=="COLLECTING"


def test_competing_tasks(q):
    q.memory["waitingExercise"]={"missing": "REST_CONFIRM","date": "2026-12-26"}
    assert decide(q).action=="ASK"


@pytest.mark.parametrize("message,expected", [
    ("Đồng ý thêm, tôi có dây nhảy.", "EDIT"),
    ("Tôi đã có dây nhảy rồi, đồng ý!", "EDIT"),
    ("Đồng ý", "ASK"), ("Tôi có dây nhảy", "ASK"),
    ("Tôi có dây", "ASK"), ("Tôi có dây nhảy chưa?", "ASK"),
    ("Thêm squat, tôi có dây nhảy", "ASK"),
])
def test_gear_clause(q, message, expected):
    q.message = message
    items=q.memory["exercisePreview"]["items"]
    items[0]["name"]="Jump Rope"
    clause, _ = agent.evidence(message, items)
    try:
        result = decide(q, quote=clause)
    except ValueError:
        assert "?" in message and expected == "ASK"
    else:
        assert result.action == expected


def test_gear_schema(monkeypatch, q):
    import asyncio
    q.message="Đồng ý thêm, tôi có dây nhảy"
    q.memory["exercisePreview"]["items"][0]["name"]="Jump Rope"
    async def fake(state, **kwargs):
        assert kwargs["fields_spec"]["consent"]["enum"] == ["","dong y them"]
        assert state["data"]["missingGear"] == []
        assert "receipt" not in state["data"]
        return {"proposal":{}}
    monkeypatch.setattr(agent.base,"propose",fake)
    asyncio.run(agent.propose({"query":q, **agent.recall({"query":q})}))


@pytest.mark.parametrize("message,act,expected", [
    ("Đồng ý thêm, tôi có dây nhảy","CONFIRM","EDIT"),
    ("Tôi đã có dây nhảy rồi, đồng ý!","CONFIRM","EDIT"),
    ("Tôi đồng ý, tôi có dây nhảy.","CONFIRM","EDIT"),
    ("Tôi có dây nhảy","CONFIRM","ASK"),
    ("Đồng ý thêm, tôi chưa có dây nhảy","CONFIRM","ASK"),
    ("Đồng ý thêm, tôi có dây nhảy","PARTIAL","ASK"),
    ("có","CONFIRM","ASK"),
])
def test_checked_add_graph(monkeypatch, q, message, act, expected):
    import asyncio
    q.message = message
    q.memory["maxCalls"] = 3
    q.memory["exercisePreview"]["items"][0]["name"] = "Jump Rope"
    async def fake(state, **kwargs):
        state["usage"].calls += 1
        choices = kwargs["fields_spec"]["consent"]["enum"]
        return {"proposal":{"dialogueAct": act, "scope": "WHOLE", "consent": choices[-1]}}
    monkeypatch.setattr(agent.base,"propose",fake)
    usage = SimpleNamespace(calls=0)
    result=asyncio.run(agent.compiled.ainvoke({"query":q,"usage":usage}))["decision"]
    assert result.action == expected and usage.calls <= 2
    if expected=="EDIT":
        assert result.operations[0].exercise=="V33:YES:abc"
    else:
        assert not result.operations
