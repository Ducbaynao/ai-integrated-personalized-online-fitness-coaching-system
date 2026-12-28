import datetime as dt
from types import SimpleNamespace

import pytest

from app.agent_v2 import task_v33 as task
from app.agent_v2.patch_render_v6 import render_patch


def query(text, preview=None):
    return SimpleNamespace(
        message=text,
        memory={
            "workoutDates": ["2026-12-26", "2026-12-27"],
            "draftRevision": 7,
            "images": {"T4": "squat"},
            "exercisePreview": preview,
            "maxCalls": 2,
        },
        today=dt.date(2026, 12, 25),
        startDate=dt.date(2026, 12, 25),
        durationDays=7,
        context="BOTH",
    )


def add(*items):
    return {"action": "ADD", "items": list(items), "consent": "", "equipment": ""}


def run(q, proposal):
    return task.check(q, task.recall({"query": q})["data"], proposal)


photo = {"source": "T4", "text": "bài tập này", "day": "thứ 7"}
rope = {"source": "NAME", "text": "nhảy dây", "day": "thứ 7"}
request = "thêm bài tập này và bài nhảy dây vào thứ 7 cho tôi"


def test_minimal_view_and_coverage():
    q = query(request)
    assert task.recall({"query": q})["data"]["images"] == ["T4"]
    result = run(q, add(photo, rope))
    assert [o.exercise for o in result.operations] == ["V33:ADD:T4", "V33:ADD:nhảy dây"]
    with pytest.raises(ValueError, match="INCOMPLETE"):
        run(q, add(photo))
    assert "2 bài tập" in render_patch("PATCH_OK:ADD_EXERCISE|2026-12-26;ADD_EXERCISE|2026-12-26")


def test_reflect_once_then_stop():
    q = query(request)
    state = dict(
        query=q, usage=SimpleNamespace(calls=1), proposal=add(photo), **task.recall({"query": q})
    )
    state.update(task.evaluate(state))
    state.update(task.reflect(state))
    assert state["feedback"]["code"] == "INCOMPLETE"
    assert task.evaluate(state)["decision"].action == "ASK"
    state["proposal"] = add(photo, rope)
    assert len(task.evaluate(state)["decision"].operations) == 2


def test_name_overrides_image():
    q = query("Thêm bài nhảy dây vào thứ 7 cho tôi")
    with pytest.raises(ValueError, match="IMAGE"):
        run(q, add(dict(rope, source="T4")))
    assert run(q, add(rope)).operations[0].exercise == "V33:ADD:nhảy dây"
    with pytest.raises(ValueError):
        run(q, add(dict(rope, day="chủ nhật")))


def test_confirmation_bound_to_preview():
    pending = {
        "receipt": "abc",
        "items": [{"date": "2026-12-26", "name": "Jump Rope", "ref": "nhảy dây"}],
    }
    p = {"action": "CONFIRM", "items": [], "consent": "Đồng ý", "equipment": "tôi có dây nhảy"}
    q = query("Đồng ý thêm, tôi có dây nhảy", pending)
    assert run(q, p).operations[0].exercise == "V33:YES:abc"
    assert run(query("Đồng ý", pending), p).action == "ASK"
    for text in ("Không đồng ý", "Đồng ý vào chủ nhật", "Đồng ý thêm squat", "Đồng ý?"):
        with pytest.raises(ValueError):
            run(query(text, pending), p)
    with pytest.raises(ValueError):
        run(query("Đồng ý"), p)
    assert (
        run(query("Hủy", pending), dict(p, action="CANCEL")).operations[0].exercise == "V33:NO:abc"
    )


def test_multiple_images():
    q = query("Thêm bài tập này vào thứ 7")
    q.memory["images"]["T7"] = "plank"
    with pytest.raises(ValueError):
        run(q, add(photo))
    q.message = "Thêm ảnh thứ hai vào thứ 7"
    with pytest.raises(ValueError):
        run(q, add(dict(photo, text="ảnh thứ hai")))


def test_swapped_dates_rejected():
    q = query("thêm squat vào thứ 7 và nhảy dây vào chủ nhật")
    squat = {"source": "NAME", "text": "squat", "day": "chủ nhật"}
    with pytest.raises(ValueError, match="DATE"):
        run(q, add(squat, rope))
    assert len(run(q, add(dict(squat, day="thứ 7"), dict(rope, day="chủ nhật"))).operations) == 2


def test_image_head_cannot_borrow_other_clause():
    q = query("thêm nhảy dây và động tác trong ảnh vào thứ 7")
    generic = dict(photo, text="động tác")
    assert len(run(q, add(rope, generic)).operations) == 2
    q.message = "thêm động tác và nhảy dây trong ảnh vào thứ 7"
    with pytest.raises(ValueError, match="IMAGE"):
        run(q, add(generic, rope))


def test_feedback_includes_omitted_clause():
    q = query("Thêm nhảy dây cùng bài trong hình vào thứ 7")
    with pytest.raises(ValueError, match="INCOMPLETE"):
        run(q, add(rope))
    feedback = task.reflect({"query": q, "feedback": "IMAGE"})["feedback"]
    assert feedback["evidence"] == ["Thêm nhảy dây", "bài trong hình vào thứ 7"]


def test_repair_prunes_unverified_image_source():
    q = query("Đổi ý rồi, thêm nhảy dây cho 25/11/2028 thôi")
    state = dict(query=q, feedback="IMAGE", **task.recall({"query": q}))
    updated = task.reflect(state)
    assert updated["data"]["images"] == []
    assert q.memory["images"] == {"T4": "squat"}
