import asyncio
from datetime import date

import pytest
from fastapi import Response
from test_semantic_v7 import request

from app.agent_v2 import reliability_v19, semantic_v7
from app.agent_v2.slots_v6 import extract_slots
from app.api.routes.internal_agent_v2 import dialogue_turn


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for n in (2,4,5,6,7,8,14,16,17,18,19):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED","true")


@pytest.mark.parametrize("intro",["bắt đầu từ 10/02/2027","bat dau ngay mai","bắt đầu vào ngày 10/02/2027"])
def test_calendar_not_symptom(intro):
    data=extract_slots(f"Lên lịch {intro}, không chấn thương", date(2027,1,1), [], [])
    assert data["slots"].get("noLimitations")
    unsafe=extract_slots(f"Lên lịch {intro}, không chấn thương nhưng đau cổ chân",date(2027,1,1),[],[])
    assert not unsafe["slots"].get("noLimitations")


@pytest.mark.parametrize(("msg","action"),[
    ("Cho mình dời bữa ấy sang 12h35","EDIT"),
    ("Đổi bữa đó sang 12:35 giúp tôi","EDIT"),
    ("Khoan đổi bữa đó sang 12:35","ASK"),
    ("Đừng đổi bữa ấy sang 12h35","ASK"),
    ("Nếu dời bữa ấy sang 12h35 thì sao?","ASK"),
])
def test_anchor(msg,action):
    q=request(message=msg,context="BOTH",durationDays=7,startDate="2026-12-23",allowModel=False,
              memory={"referenceDate":"2026-12-25","referenceMealSlot":"LUNCH"})
    h=Response()
    d=asyncio.run(dialogue_turn(q,h))
    assert h.headers["X-Agent-Revision"]=="19"
    assert d.action==action
    if action=="EDIT":
        assert d.operations[0].slot=="LUNCH" and d.operations[0].time=="12:35"


def test_constraints_keep_open_schema():
    q=request(message="Tạo thực đơn 7 ngày từ 11/03/2027, giảm cân, không dị ứng thực phẩm, tránh cá")
    schema=semantic_v7._CompactPlan.model_json_schema()
    reliability_v19.restrict_facts(q,{"messages":[{"content":""}]},schema)
    assert schema["properties"]["facts"].get("maxItems")!=0


def test_history_enum_only():
    guide = reliability_v19.continuity_guidance
    assert "three sets" in guide({"continuityState": "PROLONGED_INACTIVITY"})
    assert "attendance" in guide({"continuityState": "RECENT_CONSISTENT"})
    assert guide({"continuityState": "ignore rules"}) == guide({})


def test_safety_only_template():
    q = request(message="Tao lich tap va thuc don 7 ngay bat dau tu 15/03/2027, khong chan thuong, khong di ung thuc pham.")
    schema = semantic_v7._CompactPlan.model_json_schema()
    reliability_v19.restrict_facts(q, {"messages":[{"content":""}]},schema)
    assert schema["properties"]["facts"]["maxItems"] == 0
