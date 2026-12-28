"""Dialogue evidence checks using the same synthetic date as adjacent V6 tests."""

from datetime import date

import pytest

from app.agent_v2.slots_v6 import extract_slots


def parse(text, missing=(), facts=(), days=None):
    return extract_slots(text, date(2026, 12, 22), list(missing), list(facts), days)


@pytest.mark.parametrize(
    ("message", "days", "start", "frequency", "minutes"),
    [
        (
            "Lên lịch tập luyện tại nhà và thực đơn tăng cơ trong 12 ngày kể từ ngày mai cho tôi, 7 buổi/tuần, mỗi buổi 75 phút, chỉ tập tay không, không chấn thương, không dị ứng thực phẩm.",
            12,
            "2026-12-23",
            7,
            75,
        ),
        (
            "Mình muốn tăng cơ. Lên giúp mình cả lịch tập lẫn thực đơn 19 ngày từ ngày mai, tuần tập 3 buổi, mỗi buổi 45 phút, chỉ tập tay không, không chấn thương, không dị ứng thực phẩm.",
            19,
            "2026-12-23",
            3,
            45,
        ),
        (
            "tap va an trong 2 tuan tu ngay mai, 4 ngay/tuan, 1 tieng moi buoi, tang co, bodyweight, khong chan thuong, khong di ung",
            14,
            "2026-12-23",
            4,
            60,
        ),
        (
            "Mình tăng cơ tuần tới, bốn buổi một tuần, nửa tiếng, tập tay không. Không chấn thương và không dị ứng.",
            7,
            "2026-12-28",
            4,
            30,
        ),
    ],
)
def test_full_requests(message, days, start, frequency, minutes):
    reply = parse(message)
    assert reply["question"] is None
    assert (reply["durationDays"], reply["startDate"]) == (days, start)
    patch = reply["slots"]
    assert (patch["preferredDaysPerWeek"], patch["preferredSessionMinutes"]) == (frequency, minutes)
    assert patch["bodyweightOnly"] and patch["noLimitations"] and patch["noAllergiesReported"]
    assert patch["temporaryGoal"] == "MUSCLE_GAIN" and "Tăng cơ" in patch["dietaryPreferences"]


@pytest.mark.parametrize(
    ("message", "days", "start"),
    [
        ("Mười chín ngày từ thứ Hai tuần sau", 19, "2026-12-28"),
        ("23/12 đến 03/01", 12, "2026-12-23"),
        ("2026-12-28 đến 2027-01-01", 5, "2026-12-28"),
        ("kể từ ngày kia, hai tuần", 14, "2026-12-24"),
        ("bắt đầu từ thứ tư", None, "2026-12-23"),
        ("tập mỗi ngày", None, None),
        ("tuần này", 6, "2026-12-22"),
        ("4 buổi một tuần", None, None),
    ],
)
def test_calendar(message, days, start):
    r = parse(message)
    assert r["question"] is None
    assert (r["durationDays"], r["startDate"]) == (days, start)


@pytest.mark.parametrize(
    "message",
    [
        "0 buổi",
        "8 buổi",
        "4 hoặc 5 buổi",
        "7-14 ngày",
        "15 ngày hay 30 ngày",
        "tháng sau",
        "giáo án 1 tháng",
        "91 ngày",
        "31/02",
        "10 phút",
        "200 phút",
        "25h",
        "18h70",
        "tập tay không, có tạ đơn",
        "không ăn được tôm",
        "không rõ dị ứng",
        "dị ứng",
        "không dị ứng, nhưng dị ứng sữa",
        "Tôi có chấn thương",
        "Tôi tập thứ hai nhưng nghỉ thứ hai",
        "buổi tối 8h hoặc 9h",
    ],
)
def test_ambiguous_or_invalid(message):
    assert parse(message)["question"]


def test_typed_answer_does_not_reset_prior_context():
    assert parse("19", ["DURATION"])["durationDays"] == 19
    assert parse("tuần sau", ["START"], days=19)["durationDays"] is None
    assert parse("3", ["preferredDaysPerWeek"])["slots"] == {"preferredDaysPerWeek": 3}
    assert parse("45", ["preferredSessionMinutes"])["slots"] == {"preferredSessionMinutes": 45}
    assert parse("Không", ["limitations"])["slots"] == {"noLimitations": True}
    assert parse("K có", ["allergies"])["slots"] == {"noAllergiesReported": True}
    assert parse("Không", ["limitations", "allergies"])["question"]
    assert parse("Tôm", ["allergies"])["slots"] == {"allergies": ["tôm", "shrimp"]}
    assert parse("Không")["slots"] == {}
    assert parse("4")["slots"] == {}


def test_weekday_constraints():
    assert parse("đổi lại đi, tôi k tập thứ 2 đâu")["slots"] == {"unavailableWeekdays": ["MONDAY"]}
    assert parse("nghỉ t3 với t5")["slots"] == {"unavailableWeekdays": ["TUESDAY", "THURSDAY"]}
    assert parse("tập thứ 3, thứ 5 và chủ nhật, nghỉ t7")["slots"] == {
        "preferredWeekdays": ["TUESDAY", "THURSDAY", "SUNDAY"],
        "unavailableWeekdays": ["SATURDAY"],
    }
    assert parse("rảnh cả tuần")["slots"] == {"availableAllWeek": True}
    assert parse("không rảnh cả tuần")["slots"] == {}


def test_no_silent_clearance_from_negated_or_partial_safety_facts():
    for phrase in [
        "Tôi không dị ứng cá",
        "không dị ứng tôm",
        "không chắc là không dị ứng",
        "không bị dị ứng với sữa",
        "nếu tôi không bị dị ứng",
    ]:
        assert "noAllergiesReported" not in parse(phrase)["slots"]
    assert "noLimitations" not in parse("Tôi không bị chấn thương vai")["slots"]
    patch = parse(
        "Không chấn thương nhưng đau đầu gối khi squat, dị ứng tôm và sữa, kiêng thịt bò"
    )["slots"]
    assert patch["limitations"] == ["đau đầu gối khi squat"] and "noLimitations" not in patch
    assert patch["allergies"] == ["tôm", "shrimp", "sữa", "milk"]
    assert patch["foodRestrictions"] == ["thịt bò", "beef"]
    assert "noAllergiesReported" not in patch


def test_equipment_and_natural_clock():
    patch = parse(
        "Tôi tập ở nhà lúc 5h30 chiều, có 1 cặp tạ đơn mỗi quả 5,5kg, ghế tập, không có tạ đòn"
    )["slots"]
    assert patch["preferredTime"] == "17:30"
    assert patch["trainingLocation"] == "HOME"
    assert patch["dumbbellQuantity"] == 2 and patch["weightPerDumbbellKg"] == 5.5
    assert set(patch["equipment"]) == {"DUMBBELL", "BENCH"}
    assert patch["excludedEquipment"] == ["BARBELL"]
    assert "preferredTime" not in parse("ăn sáng lúc 7h")["slots"]


def test_model_cannot_invent_consent_or_values():
    facts = [
        {"field": k, "value": v, "quote": q}
        for k, v, q in [
            ("noLimitations", "true", "mình"),
            ("allergies", "NONE", "mình"),
            ("sessions", "7", "4 buổi"),
            ("food", "PREFERENCE", "thịt gà"),
            ("venue", "GYM", "ở nhà"),
        ]
    ]
    patch = parse("mình tập ở nhà 4 buổi", facts=facts)["slots"]
    assert patch == {"trainingLocation": "HOME", "preferredDaysPerWeek": 4}


@pytest.mark.parametrize(
    "phrase",
    [
        "Tôi không muốn tăng cơ hay giảm cân",
        "Tôi muốn tăng cơ hoặc giảm cân",
        "Mình nên giảm mỡ hay giữ cân?",
    ],
)
def test_goal_alternatives_do_not_imply_last_choice(phrase):
    data = parse(phrase)
    assert data["question"]
    assert not {"temporaryGoal", "dietaryPreferences"} & data["slots"].keys()


@pytest.mark.parametrize(
    "phrase",
    [
        "Trước đây tăng cơ, giờ muốn giữ cân",
        "Tăng cơ, bây giờ tôi muốn giữ cân",
        "Không phải tăng cơ mà là giữ cân",
    ],
)
def test_current_goal_overrides_old_training_enum(phrase):
    slots = parse(phrase)["slots"]
    assert slots["dietaryPreferences"] == ["Giữ cân"]
    assert "temporaryGoal" not in slots


@pytest.mark.parametrize(
    "phrase",
    [
        "Không dị ứng, trừ tôm",
        "Không dị ứng thực phẩm, ngoại trừ sữa",
        "Không dị ứng nhưng không ăn được lạc",
        "Ngoài hải sản thì tôi không dị ứng",
    ],
)
def test_allergy_exceptions_are_not_clearance(phrase):
    data = parse(phrase)
    assert "noAllergiesReported" not in data["slots"]
    assert data["question"]


@pytest.mark.parametrize(
    "phrase",
    [
        "Không chấn thương, nhưng tôi bị thoát vị đĩa đệm",
        "Tôi vừa phẫu thuật, không chấn thương",
        "Không chấn thương nhưng không thể chạy",
    ],
)
def test_denial_with_unresolved_limitation(phrase):
    data = parse(phrase)
    assert "noLimitations" not in data["slots"]
    assert data["question"]


@pytest.mark.parametrize(
    "fields",
    [
        ["allergies", "equipment"],
        ["limitations", "preferredDaysPerWeek"],
        ["ASK_ALLERGY", "limitations"],
    ],
)
def test_bare_denial_requires_one_unambiguous_question(fields):
    data = parse("Không", fields)
    assert data["question"]
    assert not data["slots"]


def test_multiple_allergy_keys_are_one_question():
    assert parse("Không", ["ASK_ALLERGY", "WF_UNKNOWN_ALLERGIES"])["slots"] == {
        "noAllergiesReported": True
    }
