import asyncio

import pytest
from test_semantic_v7 import request

from app.agent_v2 import dialogue_v7
from app.agent_v2.planner_v14 import PlannerTrace


@pytest.mark.parametrize("text,kind",[
    ("đổi lịch tập từ thứ 3 tuần sau sang thứ 4 tuần sau", "MOVE_WORKOUT_DAY"),
    ("đổi lịch tập của thứ 3 tuần sau sang thứ 4 tuần sau", "MOVE_WORKOUT_DAY"),
    ("hoán đổi buổi tập ngày 29/12/2026 và ngày 30/12/2026","SWAP_WORKOUT_DAY"),
    ("chuyển lịch tập từ ngày 29/12/2026 sang ngày 30/12/2026","MOVE_WORKOUT_DAY"),
    ("đổi lịch tập từ thứ 3 tuần sau sang thứ 3 tuần sau", None),
    ("đổi lịch tập từ thứ 3 tuần sau sang thứ 7 tuần sau", None),
])
def test_day_pair(monkeypatch,text,kind):
    for v in (23,24,25,26,27):
        monkeypatch.setenv(f"AI_AGENT_V{v}_ENABLED","true")
    q=request(context="BOTH",message=text,today="2026-12-25",startDate="2026-12-25",durationDays=7)
    d,u=asyncio.run(dialogue_v7.dialogue(q,usage=PlannerTrace()))
    assert u.calls==0
    if not kind:
        assert d.action=="ASK" and not d.operations
    else:
        assert d.action=="EDIT"
        op,=d.operations
        assert (op.kind,str(op.date),str(op.destination))==(kind,"2026-12-29","2026-12-30")

