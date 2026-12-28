from uuid import uuid4

import pytest

from app.agent.read_plan import evidence_excerpt, read_plan, requests_private_metrics
from app.agent.schemas import AgentRunBinding, AgentTurnRequest


def request(message, role="STUDENT"):
    actor = uuid4()
    return AgentTurnRequest(message=message, binding=AgentRunBinding(
        actorRole=role, actorId=actor, subjectId=actor if role == "STUDENT" else uuid4(), runId=uuid4(), correlationId=uuid4(),
        allowedActions=["get_current_plan", "get_progress_summary", "get_availability", "search_knowledge"]))


@pytest.mark.parametrize("msg", [
    "Giáo án hiện tại, tiến độ 12 ngày vừa rồi và lịch 5 ngày tới",
    "lich 5 ngay toi, giao an va da tap bao nhieu buoi 12 ngay qua?",
])
def test_windows(msg):
    req = request(msg)
    assert {c.toolName: c.arguments for c in read_plan(req)} == {
        "get_current_plan": {}, "get_progress_summary": {"windowDays": 12}, "get_availability": {"days": 5}}
    req.maxToolCalls = 1
    assert read_plan(req) == []


def test_private_part_has_no_tool():
    req = request("Xem lịch 6 ngày tới và cân nặng học viên", "TRAINER")
    assert requests_private_metrics(req)
    assert [c.toolName for c in read_plan(req)] == ["get_availability"]
    req.binding.allowedActions = []
    assert not read_plan(req)


def test_document_and_excerpt():
    assert read_plan(request("Tra tài liệu mã TEST-XX-70"))[0].toolName == "search_knowledge"
    raw = "# Tiêu đề\nTrạng thái: DRAFT\nTham khảo\nGiấc ngủ có ảnh hưởng."
    assert evidence_excerpt(raw, "Giấc ngủ") == "Giấc ngủ có ảnh hưởng."


def test_read_plan_rejects_foreign_student_binding_and_quoted_commands():
    req = request("Xem tiến độ 14 ngày qua và lịch 7 ngày tới")
    req.binding.subjectId = uuid4()
    assert read_plan(req) == []
    assert read_plan(request('Ghi chú “Xem tiến độ 14 ngày qua và lịch 7 ngày tới”')) == []
    assert not requests_private_metrics(request("Theo NIDDK, giấc ngủ tác động đến cân nặng ra sao?", "TRAINER"))


def test_excerpt_stays_in_chunk():
    table = "# Tiêu đề\n| ID | Nội dung |\n| A01 | Thói quen |\n| A02 | 150 phút vận động |"
    excerpt = evidence_excerpt(table, "Vận động 150 phút")
    assert excerpt in table and "150 phút" in excerpt

def test_single_schedule_read_is_scoped():
    req = request("Xem lịch tập 7 ngày tới của học viên này", "TRAINER")
    assert [(c.toolName, c.arguments) for c in read_plan(req)] == [("get_availability", {"days": 7})]
    req.binding.allowedActions = []
    assert not read_plan(req)
    assert not read_plan(request("Xem lịch tập 40 ngày tới"))
    assert not read_plan(request("Xem lịch tập 7 ngày tới của người khác"))


def test_schedule_reply_uses_only_authorized_window(monkeypatch):
    import asyncio

    from pydantic import SecretStr

    from app.agent.model_adapter import OpenAiAgentModelAdapter, settings
    from app.agent.schemas import ToolObservation

    monkeypatch.setattr(settings, "openai_api_key", SecretStr("fake-local"))
    req = request("Xem lịch tập 7 ngày tới của học viên này", "TRAINER")
    adapter = OpenAiAgentModelAdapter()
    obs = ToolObservation(toolName="get_availability", status="OK", summary="private",
                          data={"days": 7, "scheduledCount": 1, "occurrences": [
                              {"localStart": "2026-12-22T18:00:00", "title": "private"}]})
    reply = asyncio.run(adapter.decide_next(req, [obs], 1))
    assert "18:00" in reply.answer and "private" not in reply.answer
    obs.data["days"] = 3
    assert (asyncio.run(adapter.decide_next(req, [obs], 1))).result_type == "INSUFFICIENT_DATA"
    obs.status = "DENIED"
    assert (asyncio.run(adapter.decide_next(req, [obs], 1))).result_type == "BLOCKED"
