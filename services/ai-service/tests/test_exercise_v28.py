import asyncio

import pytest
from test_semantic_v7 import request

from app.agent_v2.exercise_v28 import applies, pending_for, plan, validate


@pytest.fixture(autouse=True)
def enabled(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V28_ENABLED","true")
    monkeypatch.setenv("AI_AGENT_V26_ENABLED","true")


def query(msg, pending=None):
    return request(context="BOTH",message=msg,startDate="2026-12-25",today="2026-12-25",
                   durationDays=6,memory={"pendingExercise":pending} if pending else {})


def proposal(**kwargs):
    return {"kind": "ADD_EXERCISE","date": "thứ 6","exercise": "nhảy dây","sets": None,
                "time": None,"amount": None,"unit": None} | kwargs


def test_suffix():
    q=query("thêm bài nhảy dây vào thứ 6 cho tôi")
    assert applies(q)
    assert validate(q,None,proposal()).operations[0].date==q.startDate
    for p in [proposal(date="thứ 5"),proposal(sets=2),proposal(exercise="plank"),proposal(time="10:00")]:
        assert not validate(q,None,p)


def test_dose():
    q=query("thêm bài nhảy dây vào thứ 6 tuần này 4 hiệp")
    assert validate(q,None,proposal(date="thứ 6 tuần này",sets=4))
    assert not validate(q,None,proposal(date="thứ 6 tuần này",sets=3))


@pytest.mark.parametrize("msg,expected",[
    ("nhảy dây 25/6/2026 20:00 5 hiệp","25/6/2026"),
    ("tạo thêm lịch tập vào thứ 4 tuần sau","30/12/2026"),
    ("đừng thêm bài nhảy dây vào thứ 6","chưa sửa"),
    ("thêm bài nhảy dây","ngày nào")])
def test_safe(msg,expected):
    q=query(msg)
    assert applies(q)
    assert expected in asyncio.run(plan(q,None)).reply


def test_pending():
    q=query("Nhảy dây lúc 10:00 nhé","tạo thêm lịch tập vào thứ 4 tuần sau")
    assert applies(q)
    op=validate(q,pending_for(q),proposal(date="thứ 4 tuần sau",time="10:00")).operations[0]
    assert str(op.date)=="2026-12-30"
    assert not pending_for(query("thêm nhảy dây vào thứ 6",q.message))

@pytest.mark.parametrize("msg",[
    "Bạn thêm bài nhảy dây lúc 11:00 ngày 25/12/2026, 2 hiệp mỗi hiệp 20 giây",
    "Ngày 25/12/2026 lúc 11 giờ, thêm nhảy dây 2 hiệp, 20 giây mỗi hiệp nhé",
    "Bổ sung nhảy dây 2 hiệp x 20 giây vào 11:00 ngày 25/12/2026"])
def test_clock_and_dose(msg):
    q=query(msg)
    op=validate(q,None,{"kind": "ADD_EXERCISE","exercise": "nhảy dây"}).operations[0]
    assert (op.kind,op.time,op.sets,op.amount,op.unit)==("ADD_SESSION","11:00",2,20,"DURATION")
