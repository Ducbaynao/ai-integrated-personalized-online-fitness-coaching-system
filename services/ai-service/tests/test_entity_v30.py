import pytest
from test_semantic_v7 import request

from app.agent_v2 import entity_v30 as e


def data():
    return {"images": {"T2":"Kéo xà đơn (pull-up)"},"draftRevision": 5,"workoutDates": ["2026-12-26"],
                "imageQuestion": "Xác nhận ảnh (bản 5) T2 • 2026-12-26 • Pull Up ngoài thư viện"}


def run(msg,action="ADD",memory=None,**fields):
    q=request(context="WORKOUT",message=msg,today="2026-12-25",startDate="2026-12-25",durationDays=7,memory=memory or data())
    return e.check(q,e.read_memory(q),{"action": action,"ref": "T2","specific": False,"equipment": True,"evidence": msg}|fields)


def test_deictic():
    assert run("thêm bài tập này vào thứ 7 cho tôi").operations[0].exercise=="T2"
    assert run("Tôi có xà, thêm nhé","CONFIRM").operations[0].exercise=="OKT2"
    assert run("không có xà","CONFIRM").action=="ASK"
    assert run("tôi muốn thêm vào thứ 7", memory=data()|{"images":{"T2":"Pull Up","T4":"Jump Rope"}}).action=="ASK"
    assert run("thêm nó vào thứ 6").action=="ASK"


def test_stale():
    with pytest.raises(ValueError):
        run("Tôi có xà, thêm nhé","CONFIRM",data()|{"draftRevision":6})
    with pytest.raises(ValueError):
        run("thêm vào thứ 7",ref="T99")
    with pytest.raises(ValueError):
        run("thêm vào thứ 7",evidence="bài đó")


@pytest.mark.parametrize("kind",["READ_WORKOUT","READ_MEAL"])
def test_day_tools(kind):
    q=data()|{"dayTools":{kind[5:]:{"2026-12-26":["Example"]}}}
    assert "Example" in run("Xem thứ 7",kind,q).reply
    assert run("Xem thứ 6",kind,q).action=="ASK"


def test_ambiguous_and_conditions():
    assert run("thêm nó vào buổi thứ 2").action=="ASK"
    assert run("Thêm động tác vừa thấy vào thứ 7").action=="EDIT"
    assert run("Tôi muốn thay bài vào thứ 7").action=="ASK"
    assert run("Tôi đồng ý","CONFIRM").action=="ASK"
    assert run("Tôi có xà nhưng không đồng ý","CONFIRM").action=="ASK"


def test_repair_budget():
    from types import SimpleNamespace
    q=request(context="WORKOUT",message="Thêm vào thứ 7",today="2026-12-25",startDate="2026-12-25",
              durationDays=7,memory=data()|{"maxCalls":2})
    state={"query": q,"data": e.read_memory(q),"proposal": {"action": "ADD","ref": "T999"},"usage": SimpleNamespace(calls=1)}
    state.update(e.evaluate(state))
    assert state["feedback"]=="UNKNOWN_REFERENCE"
    state.update(e.reflect(state))
    assert state["feedback"]["allowed"]==["T2"]
    assert e.evaluate(state)["decision"].action=="ASK"
