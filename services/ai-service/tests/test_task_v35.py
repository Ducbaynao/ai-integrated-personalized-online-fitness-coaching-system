import pytest
from test_task_v34 import agent, check, plan, query


@pytest.fixture(autouse=True)
def enabled(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V35_ENABLED", "true")


@pytest.mark.parametrize("answer",["thứ 7 ngày 26/12/2026 trong kế hoạch", "ngày 26", "thứ 7"])
def test_rest(answer):
    task=check(query("Tôi muốn nghỉ tập"),plan("REST_DAY")).slots["exerciseTask"]
    assert task["missing"]=="REST_DATE"
    confirm=check(query(answer,task),plan("RESUME")).slots["exerciseTask"]
    assert confirm["date"]=="2026-12-26"
    assert check(query("hủy",confirm),plan("RESUME")).slots["exerciseTask"]["missing"]=="CLEAR"
    assert check(query("đồng ý",confirm),plan("RESUME")).operations[0].kind=="SKIP_WORKOUT"


def test_goal():
    with pytest.raises(ValueError,match="GOAL_MISMATCH"):
        check(query("thứ 7 tôi bận nghỉ nhé"),plan("CANCEL"))
    q=query("thứ 7 tôi bận nghỉ nhé")
    assert check(q,plan("REST_DAY")).slots["exerciseTask"]["date"]=="2026-12-26"


@pytest.mark.parametrize("text",["thứ 7 tôi không nghỉ", "hủy riêng buổi chiều thứ 7","nghỉ thứ 7?"])
def test_no_broadening(text):
    assert not check(query(text),plan("REST_DAY")).slots

def test_single_cancel():
    q=query("Hủy buổi 18h thứ 7")
    q.memory["sessionStarts"]={"2026-12-26":["07:00","18:00"]}
    task=check(q,plan("SESSION_ONLY")).slots["exerciseTask"]
    q.message="đồng ý"
    q.memory["waitingExercise"]=task
    op=check(q,plan("RESUME")).operations[0]
    assert op.kind=="CANCEL_SESSION" and op.time=="18:00"
    q.memory["sessionStarts"]={}
    assert not check(q,plan("RESUME")).operations

def test_negation():
    assert check(query("Tạm dừng tập thứ 7"),plan("REST_DAY")).slots["exerciseTask"]["missing"]=="REST_CONFIRM"
    assert not check(query("Đừng nghỉ tập thứ 7"),plan("REST_DAY")).slots

def test_no_consent_without_preview(monkeypatch):
    import asyncio
    async def capture(state, *, prompt, fields_spec, evidence):
        assert fields_spec["consent"]["enum"]==[""]
        assert fields_spec["equipment"]["enum"]==[""]
        assert "CONFIRM" not in fields_spec["action"]["enum"]
        assert "REST_DAY" not in fields_spec["action"]["enum"]
        assert "SESSION_ONLY" not in fields_spec["action"]["enum"]
        assert "CANCEL" not in fields_spec["action"]["enum"]
        return {}
    monkeypatch.setattr(agent.prior,"propose",capture)
    state={"query":query("Thêm nhảy dây cho mình vào thứ 7")}
    state.update(agent.recall(state))
    asyncio.run(agent.propose(state))
