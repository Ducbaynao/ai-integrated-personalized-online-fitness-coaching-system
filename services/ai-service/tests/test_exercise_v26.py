import pytest
from test_semantic_v7 import request

from app.agent_v2.exercise_v26 import grounded
from app.agent_v2.patch_render_v6 import render_patch


def check(message, **overrides):
    q = request(context="BOTH", message=message, startDate="2026-12-24", durationDays=7)
    return grounded(q, {"kind": "ADD_SESSION", "date": "thứ 6", "exercise": "nhảy dây", "sets": None, "time": "10:00"} | overrides)


def test_separate():
    decision = check("hãy thêm bài nhảy dây vào 10 giờ ngày thứ 6")
    op = decision.operations[0]
    assert str(op.date) == "2026-12-25" and op.time == "10:00"
    assert "10:00" in render_patch("PATCH_OK:ADD_SESSION|2026-12-25|10:00")


@pytest.mark.parametrize("msg", ["đừng thêm bài nhảy dây vào 10 giờ ngày thứ 6",
    "thêm bài nhảy dây vào 11 giờ ngày thứ 6", "thêm bài nhảy dây vào 10 giờ ngày thứ 5",
    "thêm bài nhảy dây vào 10 giờ ngày thứ 6 và bỏ tập", "thêm bài nhảy dây"])
def test_no_invented_change(msg):
    assert not check(msg)

