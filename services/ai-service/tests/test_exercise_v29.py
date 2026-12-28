import asyncio

import pytest
from test_semantic_v7 import request

from app.agent_v2 import exercise_v29 as rest
from app.agent_v2.exercise_v28 import validate


def query(text, status="USER_SKIPPED"):
    return request(context="BOTH",message=text,startDate="2026-12-25",today="2026-12-25",
                   durationDays=7,memory={"restDays":{"2026-12-27":status},
                     "pendingRest":"hãy thêm bài nhảy dây vào chủ nhật"})


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V29_ENABLED","true")


@pytest.mark.parametrize("text",["1","2","chỉ nhảy dây","Khôi phục buổi cũ và thêm bài"])
def test_resume(monkeypatch,text):
    async def extract(q,usage):
        assert "chủ nhật" in q.message
        return validate(q,None,{"kind": "ADD_EXERCISE","exercise": "nhảy dây"})
    monkeypatch.setattr(rest,"plan",extract)
    assert str(asyncio.run(rest.resume(query(text),None)).operations[0].date)=="2026-12-27"
    assert asyncio.run(rest.resume(query(text,"REST"),None)).action=="ASK"


def test_guard(monkeypatch):
    assert not rest.followup(query("2 và đổi thứ 5"))
    assert not rest.followup(query("1").model_copy(update={"collecting":True}))
    assert not rest.followup(query("1").model_copy(update={"memory":{}}))
    assert asyncio.run(rest.resume(query("hủy"),None)).action=="ASK"
    monkeypatch.delenv("AI_AGENT_V29_ENABLED")
    assert not rest.followup(query("1"))


def test_skip_guard(monkeypatch):
    from app.agent_v2.calendar_v23 import problem
    monkeypatch.setenv("AI_AGENT_V23_ENABLED","true")
    q=request(context="BOTH",message="tôi muốn nghỉ tập ngày chủ nhật",startDate="2026-12-27",
              today="2026-12-25",durationDays=7)
    ops=rest.skip(q).operations
    assert str(ops[0].date)=="2026-12-27"
    assert not problem(q,ops)
    assert problem(q,[ops[0].model_copy(update={"date":"2027-01-01"})])=="SKIP_DATE_MISMATCH"
    assert not rest.skip(q.model_copy(update={"message":"tôi không muốn nghỉ tập ngày chủ nhật"}))
    assert not rest.skip(q.model_copy(update={"message":"tôi muốn bỏ buổi tập thứ 3"}))
