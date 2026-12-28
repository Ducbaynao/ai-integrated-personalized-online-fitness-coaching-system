import datetime as dt
from types import SimpleNamespace

import pytest

from app.agent_v2.task_v32 import augment, route


def run(message, action, selection="NAME", ref="T7", step="SELECT", repeat=False):
    q = SimpleNamespace(
        context="BOTH",
        message=message,
        startDate=dt.date(2026, 12, 25),
        durationDays=7,
        today=dt.date(2026, 12, 25),
        memory={},
    )
    if step:
        q.memory["imageTask"] = {"step": step, "ref": "T7", "date": "2026-12-26", "repeated": repeat}
    data = augment(
        q, {"entities": {"T7": "squat", "T5": "kéo xô ngồi"}, "workoutDates": ["2026-12-26"]}
    )
    return route(
        q,
        data,
        {"action": action, "ref": ref, "evidence": message, "selection": selection, "equipment": False},
    )


@pytest.mark.parametrize("message,selection", [("ảnh gần nhất", "LATEST"), ("ảnh squat", "NAME")])
def test_resume(message, selection):
    op = run(message, "RESUME", selection, "T5").operations[0]
    assert op.exercise == "T7" and str(op.date) == "2026-12-26"


def test_confirm():
    assert run("Tôi đồng ý", "CONFIRM", step="CONFIRM").operations[0].exercise == "OKT7"
    for text in ["Không đồng ý", "Đồng ý nhưng đổi ngày", "Đồng ý?"]:
        assert run(text, "CONFIRM", step="CONFIRM").action == "ASK"
    assert run("Đồng ý", "CONFIRM", ref="T5", step="CONFIRM").action == "ASK"
    assert run("Đồng ý", "CONFIRM", step=None).action == "ASK"


def test_stop_loop():
    with pytest.raises(ValueError, match="NO_PROGRESS"):
        run("chưa rõ", "ASK")
    assert "tạm dừng" in run("chưa quyết định", "ASK", repeat=True).reply
    assert "hủy" in run("hủy", "CANCEL").reply
    with pytest.raises(ValueError, match="STALE"):
        run("squat", "RESUME", step=None)


@pytest.mark.parametrize("text,kind", [("ảnh squat", "NAME"), ("ảnh gần nhất", "LATEST")])
def test_graph_reflect_and_resume(text, kind, monkeypatch):
    import asyncio
    import json

    from test_semantic_v7 import request

    from app.agent_v2 import entity_v30 as e
    from app.agent_v2.edit_graph import Usage

    monkeypatch.setenv("AI_AGENT_V32_ENABLED", "true")
    monkeypatch.delenv("AI_V30_TRACE_DIR", raising=False)
    memory = {
        "images": {"T5": "kéo xô ngồi", "T10": "squat"},
        "draftRevision": 7,
        "imageTask": {"step": "SELECT", "date": "2026-12-26"},
        "workoutDates": ["2026-12-26"],
        "maxCalls": 2,
    }
    q = request(
        context="BOTH",
        message=text,
        today="2026-12-25",
        startDate="2026-12-25",
        durationDays=7,
        memory=memory,
    )
    seen = []

    async def post(client, endpoint, key, payload):
        schema = payload["response_format"]["json_schema"]["schema"]
        assert set(schema["properties"]) == set(schema["required"])
        body = json.loads(payload["messages"][1]["content"])
        seen.append(body)
        assert body["memory"]["focus"] == "T10"
        result = {
            "action": "ASK" if len(seen) == 1 else "RESUME",
            "selection": "UNRESOLVED" if len(seen) == 1 else kind,
            "evidence": text,
            "specific": True,
            "equipment": False,
            "ref": "T10",
        }
        return {"choices": [{"message": {"content": json.dumps(result)}}]}

    monkeypatch.setattr(e.provider, "_post", post)
    monkeypatch.setattr(e.provider, "_account", lambda *args: None)
    outcome = asyncio.run(e.compiled.ainvoke({"query": q, "usage": Usage()}))
    if kind=="NAME":
        assert len(seen)==1  # Unique literal name resolves without a repair call.
    else:
        assert len(seen) == 2 and seen[-1]["feedback"]["code"] == "NO_PROGRESS"
    op = outcome["decision"].operations[0]
    assert op.exercise == "T10" and str(op.date) == "2026-12-26"


@pytest.mark.parametrize(
    "message,kind,ref",
    [
        ("thêm bài này vào lịch tập ngày thứ 7 cho tôi", "FOCUS", "T5"),
        ("thêm bài tập này vào thứ 7 cho tôi", "FOCUS", "T7"),
        ("thêm bài đó vào thứ 7", "FOCUS", "T10"),
    ],
)
def test_original_request(message, kind, ref):
    q = SimpleNamespace(
        context="BOTH",
        message=message,
        startDate=dt.date(2026, 12, 25),
        durationDays=7,
        today=dt.date(2026, 12, 25),
        memory={},
    )
    entities = {"T5": "kéo xô ngồi"}
    if ref != "T5":
        entities[ref] = "squat"
    data = augment(q, {"entities": entities, "workoutDates": ["2026-12-26"]})
    decision = route(
        q, data, {"action": "ADD", "ref": ref, "evidence": message, "selection": kind, "equipment": False}
    )
    assert decision.operations[0].exercise == ref
    assert str(decision.operations[0].date) == "2026-12-26"


def test_do_not_confirm_changed_task():
    for text in ("Đồng ý vào 10 giờ", "Đồng ý kéo xô ngồi"):
        assert run(text, "CONFIRM", step="CONFIRM").action == "ASK"
    assert run("1", "RESUME", "POSITION", "T7").operations[0].exercise == "T5"
    assert run("3", "RESUME", "POSITION", "T7").action == "ASK"


def test_defer_and_ordinal():
    d = run("Thêm một bài vào thứ 7, mình chưa chọn ảnh nào", "ADD", "FOCUS", step=None)
    assert d.action == "ASK" and "2026-12-26" in d.reply
    op = run("cái thứ hai", "RESUME", "FOCUS", "T5").operations[0]
    assert str(op.date) == "2026-12-26" and op.exercise == "T7"
    assert run("chuyển sang thứ hai", "RESUME").action == "ASK"


def test_calendar_selection_is_not_monday(monkeypatch):
    from test_semantic_v7 import request

    from app.agent_v2 import calendar_v23

    for v in [23, 32]:
        monkeypatch.setenv(f"AI_AGENT_V{v}_ENABLED", "true")
    q = request(
        context="BOTH",
        message="cái thứ hai",
        today="2026-12-25",
        startDate="2026-12-25",
        durationDays=7,
        memory={"imageTask": {"step": "SELECT", "date": "2026-12-26"}},
    )
    op = run(q.message, "ASK", "UNRESOLVED").operations[0]
    assert calendar_v23.enabled(q)
    assert not calendar_v23.problem(q, [op])
    assert calendar_v23.problem(q, [op.model_copy(update={"date": "2026-12-28"})])
    op = run("chọn động tác squat nhé", "CONFIRM").operations[0]
    assert op.exercise == "T7"
