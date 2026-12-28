import asyncio
from datetime import date

import pytest
from pydantic import ValidationError

from app.agent_v2.edit_contracts import EditRequest
from app.agent_v2.edit_graph import edit


@pytest.fixture(autouse=True)
def version(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V5_ENABLED", "true")
    monkeypatch.setenv("AI_AGENT_V6_ENABLED", "true")


def request(text, **extra):
    data = {
        "message": text,
        "today": "2026-12-28",
        "startDate": "2026-12-29",
        "endExclusive": "2027-01-05",
        "workoutDates": ["2027-01-04", "2026-12-30", "2027-01-02"],
    }
    return EditRequest(**(data | extra))


def run(text, **extra):
    decision, usage = asyncio.run(edit(request(text, **extra), allow_model=False))
    assert usage.calls == 0
    return decision


def test_mixed_ordinals_and_reference_use_two_different_dates():
    result = run("Dời buổi tập đầu tiên sang 16h, tiện đổi bữa trưa ngày đầu sang 11h30 nhé.")
    assert result.action == "PATCH"
    assert [(op.kind, op.date, op.time, op.slot) for op in result.operations] == [
        ("MOVE_WORKOUT", date(2026, 12, 30), "16:00", None),
        ("MOVE_MEAL", date(2026, 12, 29), "11:30", "LUNCH"),
    ]
    follow = run("Bữa trưa hôm đó để lúc 12h45 đi.", referenceDate="2026-12-29")
    assert follow.action == "PATCH"
    assert follow.operations[0].date == date(2026, 12, 29)
    assert follow.operations[0].time == "12:45"
    assert follow.operations[0].slot == "LUNCH"


@pytest.mark.parametrize(
    ("phrase", "day"),
    [
        ("thứ hai", "2027-01-02"),
        ("thứ 3", "2027-01-04"),
        ("cuối cùng", "2027-01-04"),
        ("số 1", "2026-12-30"),
    ],
)
def test_order_uses_real_workout_dates(phrase, day):
    result = run(f"Chuyển buổi tập {phrase} sang 5h chiều")
    assert result.action == "PATCH"
    assert result.operations[0].date.isoformat() == day
    assert result.operations[0].time == "17:00"


@pytest.mark.parametrize(
    "text",
    [
        "Dời buổi tập thứ 4 sang 16h",
        "Đừng dời buổi tập đầu sang 16h",
        "Dời buổi tập đầu ngày mai sang 16h",
        "Dời buổi tập đầu sang 16h, rồi thay món ăn",
        "Nếu dời buổi tập đầu sang 16h thì sao?",
        "Dời buổi tập đầu sang 16h nhưng giữ nguyên lịch tập",
    ],
)
def test_unsupported_or_ambiguous_cannot_write(text):
    assert run(text).action != "PATCH"


def test_anchoring_protects_past_days_and_omits_calendar_from_llm():
    assert run("Dời buổi tập đầu sang 16h", today="2026-12-31").action == "ASK"
    assert run("Dời buổi tập đầu sang 16h", workoutDates=[]).action == "ASK"
    assert "workoutDates" not in request("test").model_dump(mode="json")


@pytest.mark.parametrize("dates", [["2027-01-05"], ["20270104"], ["2027-01-01", "2027-01-01"]])
def test_invalid_snapshot_rejected(dates):
    with pytest.raises(ValidationError):
        request("test", workoutDates=dates)


def test_opt_in(monkeypatch):
    monkeypatch.delenv("AI_AGENT_V6_ENABLED")
    with pytest.raises(ValidationError):
        request("test")


def test_swaps_are_separate_from_time_changes(monkeypatch):
    food = run("Thay cơm bằng 150g khoai lang ở bữa trưa ngày đầu")
    assert food.swap.kind == "REPLACE_FOOD" and food.swap.quantity == 150
    assert food.swap.date == date(2026, 12, 29) and not food.operations
    exercise = run("Đổi bài Squat sang Lunge ở buổi tập đầu tiên")
    assert exercise.swap.kind == "REPLACE_EXERCISE"
    assert exercise.swap.date == date(2026, 12, 30)
    monkeypatch.setenv("AI_AGENT_V6_ENABLED", "false")
    legacy = type(food)(action="PASS")
    assert "swap" not in legacy.model_dump()


@pytest.mark.parametrize(
    "text",
    [
        "Mình đâu muốn bỏ lịch tập ngày mai",
        "Mình không thích bỏ tập ngày mai",
        "Hôm nay mình đã nghỉ tập",
        "Đừng nghỉ tập ngày mai",
        "Mai không dời tập sang 17h",
        "Tôi nghĩ mai tập",
        "Ngày mai tôi không đổi bữa trưa sang 12h",
    ],
)
def test_report_and_negation_do_not_patch_draft(text):
    result = run(text, today="2026-12-29")
    assert result.action == "ASK" and not result.operations and result.swap is None


def test_companion_constraint_never_authorizes_a_second_update():
    r = run("Ngày mai nghỉ tập, đừng đổi phần ăn")
    assert [op.kind for op in r.operations] == ["SKIP_WORKOUT"]
    assert run("Ngày mai nghỉ tập, đừng đổi lịch tập").action != "PATCH"


def test_first_day_is_not_a_negation():
    result = run("Ngày đầu dời giờ tập sang 18h, phần ăn giữ nguyên")
    assert result.action == "PATCH" and result.operations[0].time == "18:00"
