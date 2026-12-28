"""Exact draft swaps only. All fixtures use fabricated calendar dates."""

from datetime import date

import pytest

from app.agent_v2.replacements_v6 import replacement

START = date(2026, 12, 29)
END = date(2027, 1, 6)
TODAY = date(2026, 12, 28)
WORKOUTS = [date(2027, 1, 4), date(2026, 12, 30), date(2027, 1, 2)]


def change(msg, today=TODAY, workouts=None):
    return replacement(msg, START, END, today, WORKOUTS if workouts is None else workouts)


@pytest.mark.parametrize(
    "text",
    [
        "Đổi món đậu phụ trong bữa trưa ngày 1 sang 180g đậu phụ nướng.",
        "Bữa trưa ngày mai, thay đậu phụ bằng đậu phụ nướng 180 gam nhé",
        "Ngày thứ nhất thay món đậu phụ bằng 180 g đậu phụ nướng ở bữa trưa",
        "Thay đậu phụ ở bữa trưa 29/12 bằng 180g đậu phụ nướng",
    ],
)
def test_food_item_swap(text):
    assert change(text) == {
        "kind": "REPLACE_FOOD",
        "date": START,
        "source": "đậu phụ",
        "replacement": "đậu phụ nướng",
        "slot": "LUNCH",
        "quantity": 180,
        "basis": "GRAM",
    }


def test_explicit_liquid_or_preserve_existing_measure():
    result = change("Bữa sáng ngày 3/1/2027, đổi sữa tươi sang 200 ml sữa đậu nành")
    assert result["slot"] == "BREAKFAST"
    assert result["quantity"] == 200
    assert result["basis"] == "MILLILITRE"
    assert result["date"] == date(2027, 1, 3)
    swap = change("Đổi cá hồi bữa tối ngày thứ hai sang ức gà")
    assert swap["quantity"] is None and swap["basis"] is None
    assert swap["slot"] == "DINNER" and swap["date"] == date(2026, 12, 30)


@pytest.mark.parametrize(
    "text",
    [
        "Thay bài Air Squat ở buổi đầu bằng Glute Bridge",
        "Buổi tập thứ nhất, đổi Air Squat thành bài Glute Bridge",
        "Đổi bài Air Squat trong ngày thứ 2 thành Glute Bridge cho mình nhé",
        "Đổi bài tập Air Squat sang Glute Bridge ngày 30/12/2026",
        "Ngày kia thay bài Air Squat bằng bài tập Glute Bridge",
    ],
)
def test_workout_order_and_range(text):
    assert change(text) == {
        "kind": "REPLACE_EXERCISE",
        "date": date(2026, 12, 30),
        "source": "Air Squat",
        "replacement": "Glute Bridge",
        "slot": None,
        "quantity": None,
        "basis": None,
    }


@pytest.mark.parametrize(
    "text",
    [
        "Thay bài tập buổi đầu bằng Plank",
        "Thay món cá bằng gà",
        "Đổi cá ngày 1 thành 180g gà",
        "Đổi món cá hồi bữa tối ngày 2 sang 200gam gà và 100g đậu",
        "Đổi món cá hồi bữa tối ngày 2 sang gà rồi bỏ bữa trưa",
        "Đổi món cá hồi bữa tối ngày 2 sang gà hoặc trứng",
        "Đổi món cá hồi bữa tối ngày 2 sang gà và bỏ buổi tập",
        "Đổi bữa trưa ngày 1 thành 200g gà",
        "Đổi món đó bữa sáng ngày 2 thành sữa tươi",
        "Nếu đổi món cá hồi bữa tối ngày 2 sang gà thì sao",
        "Đổi bài Air Squat trong buổi 1 và buổi 2 thành Plank",
        "Đổi bài Squat ngày 2 thành Plank hoặc Push Up",
        "Đổi bài Squat ngày 2 thành Plank, dời tập tối",
        "Đổi bài Squat buổi 1 thành Plank và nghỉ",
        "Đổi bài Squat ngày 2 thành Plank rồi tăng số hiệp",
        "Đổi bài Squat ngày 2 thành Plank?",
        "Đổi bài Squat ngày 2 thành squat",
        "Đổi bài Squat ngày 2 thành 200g cơm",
        "Đổi bài Squat ngày 1 thành Plank",
        "Đổi bài Squat ngày 6/1/2027 thành Plank",
        "Đổi bài Squat ngày 30/02 thành Plank",
        "Đổi bài Squat buổi thứ 9 thành Plank",
        "Thay món cá bữa trưa buổi tập 1 bằng trứng",
        "Không đổi bài Squat ở buổi đầu bằng Plank",
        "Thay cá bữa tối ngày 1 bằng 0g thịt gà",
        "Thay cá bữa tối ngày 1 bằng 250kg thịt gà",
        "Thay cá bữa tối ngày 1 bằng 2 quả trứng",
    ],
)
def test_no_guess_and_no_partial_edits(text):
    assert change(text) is None


def test_past_session_and_invalid_snapshot():
    msg = "Thay bài Squat buổi đầu tiên bằng Plank"
    assert change(msg, today=date(2026, 12, 31)) is None
    assert change(msg, workouts=[]) is None
    assert change(msg, workouts=WORKOUTS * 2) is None
    assert change(msg, workouts=[END]) is None
