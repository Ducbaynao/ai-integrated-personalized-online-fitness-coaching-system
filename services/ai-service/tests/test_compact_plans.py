from datetime import date, timedelta
from types import SimpleNamespace

import pytest

from app.schemas.nutrition_meal_plan import OpenAiMealPlanRawOutput
from app.schemas.plan_range_generate import OpenAiPlanRangeRawOutput
from app.services.compact_plans import (
    decode_sessions,
    expand_meals,
    expand_rotation,
    expand_workout,
    meal_format,
    rotation_format,
    training_dates,
    use_rotation,
    workout_format,
)


def test_two_week_rotation_and_explicit_preferences():
    dates = [(date(2026, 12, 28) + timedelta(days=i)).isoformat() for i in range(14)]
    assert use_rotation(dates, {"dietaryProfile": {"dietaryPreferences": ["Thực đơn 14 ngày"]}})
    for preference in ["2 bữa mỗi ngày", "đổi món ngày 8", "thứ hai ăn chay", "no breakfast"]:
        assert not use_rotation(dates, {"dietaryProfile": {"dietaryPreferences": [preference]}})
    assert not use_rotation(dates, {"dietaryProfile": {"allergies": ["lạc"]}})
    fields = rotation_format()["schema"]["properties"]["recipes"]["properties"]
    recipes = {key: {"title": key, "ingredients": [{"food": "food-1", "grams": 100}]} for key in fields}
    raw = {"summary": "Test", "recipes": recipes}
    food = SimpleNamespace(catalogKey="food-1", name="Đậu phụ")
    result = expand_rotation(raw, dates, [food], {})
    assert len({tuple(m["title"] for m in d["meals"]) for d in result["days"]}) == 14
    assert all([m["mealSlot"] for m in d["meals"]] == ["BREAKFAST", "LUNCH", "DINNER"] for d in result["days"])


def test_indexed_exercises_validate_references_and_units():
    day = "2026-12-28"
    candidates = [SimpleNamespace(candidateKey="cand-8"), SimpleNamespace(candidateKey="cand-12")]
    def decode(rows):
        return decode_sessions({"summary": "Test", "start": "17:00", "calendar": {day: rows}}, [day], candidates)
    reps = [1, 3, 10, 0, 60]
    rows = decode([reps, [2, 2, 0, 30, 60]])["calendar"][day]
    assert [r["key"] for r in rows] == ["cand-8", "cand-12"]
    assert [r["kind"] for r in rows] == ["REPS", "DURATION"]
    for invalid in [[reps, reps], [[0, 3, 8, 0, 60]], [[3, 3, 8, 0, 60]],
                    [[1, 3, 8, 5, 60]], [[1, 3, 0, 0, 60]], [[1, 3, 8]]]:
        with pytest.raises(ValueError):
            decode(invalid)


@pytest.mark.parametrize("length", [3, 7, 14])
def test_calendar_roundtrip(length):
    dates = [(date(2026, 12, 28) + timedelta(days=i)).isoformat() for i in range(length)]
    candidates = [SimpleNamespace(candidateKey="ex1")]
    exercise = {"key": "ex1", "sets": 3, "kind": "REPS", "count": 8, "rest": 60}
    context = {"preferences": {"preferredDaysPerWeek": 3}}
    sessions = training_dates(dates, context)
    assert sessions == [d for i, d in enumerate(dates) if i % 7 in (0, 2, 4)]
    context.update(unavailableWeekdays=["MONDAY"], preferredWeekdays=["TUESDAY"])
    assert training_dates(dates, context)[0] == dates[1]
    raw = {"summary": "Test", "start": "09:00", "calendar": {d: [exercise] * 3 for d in sessions}}
    fmt = workout_format(sessions, candidates)
    plan = OpenAiPlanRangeRawOutput.model_validate(expand_workout(raw, fmt, 45, dates, "17:00"))
    assert [e.time for e in plan.days[0].exercises] == ["17:00", "17:15", "17:30"]
    with pytest.raises(ValueError):
        expand_workout(raw, fmt, 45, dates, "23:45")
    assert [day.date for day in plan.days] == dates
    assert plan.days[1].isRestDay and plan.days[0].exercises[0].time == "17:00"
    exercise["key"] = "not-in-catalog"
    with pytest.raises(ValueError):
        expand_workout(raw, fmt, 45, dates)
    exercise["key"] = "ex1"

    foods = [SimpleNamespace(catalogKey="food-1", name="Test food")]
    ingredients = [{"food": "food-1", "grams": 125}, {"food": "Custom", "grams": 15}]
    menu = {"summary": "Test", "recipes": [{"slot": "LUNCH", "title": "Lunch", "ingredients": ingredients}],
                "calendar": {d: [1] for d in dates}}
    fmt = meal_format(dates)
    output = expand_meals(menu, fmt, foods, {dates[0]: "TRAINING_DAY"})
    days = OpenAiMealPlanRawOutput.model_validate(output).days
    assert days[0].dayType == "TRAINING_DAY" and days[-1].dayType == "DEFAULT"
    first, custom = days[-1].meals[0].items
    assert first.foodNameQuery == "Test food" and first.quantity == 125 and first.basis == "GRAM"
    assert custom.catalogKey is None
    assert "computedNutrients" not in output["days"][0]["meals"][0]["items"][0]
    for invalid in ([], [0], [-1], [2], [True], [1, 1]):
        with pytest.raises(ValueError):
            expand_meals(dict(menu, calendar=dict(menu["calendar"], **{dates[0]: invalid})), fmt, foods, {})
    for field, value in (("food", "food-9"), ("energyKcal", 90)):
        ingredients[0] = {"food": "food-1", field: value, "grams": 125}
        with pytest.raises(ValueError):
            expand_meals(menu, fmt, foods, {})
    del raw["calendar"][dates[0]]
    with pytest.raises(ValueError):
        expand_workout(raw, workout_format(sessions, candidates), 45, dates)

def test_meal_rotation_ignores_workout_cadence_but_retains_specific_meal_days():
    from app.services.compact_plans import use_rotation
    dates = list(range(14))
    def rotate(message):
        return use_rotation(dates, {"dietaryProfile": {"dietaryPreferences": [message]}})
    assert rotate("tập 3 buổi/tuần, tăng cơ")
    assert rotate("Từ ngày mai, tuần tập ba lần, mỗi lần ba phần tư tiếng, chỉ dùng trọng lượng cơ thể")
    assert not rotate("Mỗi tuần mình tập ba lần, riêng thứ hai ăn chay")
    assert rotate("từ t2 tuần sau tại nhà, tôi thích ăn thịt bò")
    assert not rotate("bữa trưa ngày 2 không ăn cá")
    assert not rotate("chỉ ăn 2 bữa mỗi ngày")

@pytest.mark.parametrize("length", [15, 21, 30, 31])
def test_daily_workouts_keep_every_day_including_partial_week(length):
    dates = [(date(2026, 12, 21) + timedelta(days=i)).isoformat() for i in range(length)]
    sessions = training_dates(dates, {"preferences": {"preferredDaysPerWeek": 7}})
    assert sessions == dates
    from app.services.compact_plans import decode_sessions
    candidates = [SimpleNamespace(candidateKey="body-1")]
    raw = {"summary": "Test", "start": "17:00", "calendar": {d: [[1, 2, 0, 30, 60]] for d in sessions}}
    decoded = decode_sessions(raw, sessions, candidates)
    plan = expand_workout(decoded, workout_format(sessions, candidates), 60, dates)
    assert [d["date"] for d in plan["days"] if d["exercises"]] == dates

def test_menu_name_matches_ingredients_and_only_meat():
    from app.services.compact_plans import check_menu

    profile = {"dietaryProfile": {"dietaryPreferences": ["chỉ ăn thịt bò"]}}
    meal = {"title": "Smoothie bò", "items": [{"foodNameQuery": "Sữa bò"}, {"foodNameQuery": "Chuối"}]}
    parsed = {"days": [{"meals": [meal]}]}
    check_menu(parsed, profile)
    assert meal["title"] == "Sinh tố sữa bò và chuối"
    meal["items"].append({"foodNameQuery": "Thịt gà"})
    with pytest.raises(ValueError, match="meat"):
        check_menu(parsed, profile)
    check_menu(parsed, {"dietaryProfile": {"dietaryPreferences": ["thích ăn bò"]}})


def test_pairing_preserves_exact_meals_and_day_constraints():
    from collections import Counter
    from copy import deepcopy

    from app.services.compact_plans import vary_repeated_days

    def day(i):
        return {"dayType": "DEFAULT", "meals": [
            {"mealSlot": k, "title": f"{k}{i}", "items": [{"quantity": 30+i}]}
            for k in ("BREAKFAST", "LUNCH", "DINNER")
        ]}

    original = {"days": [day(i % 3) for i in range(7)]}
    candidate = deepcopy(original)
    vary_repeated_days(candidate, {"dietaryProfile": {"dietaryPreferences": ["bữa sáng ngày 4"]}})
    assert candidate == original
    vary_repeated_days(candidate, {})
    assert len({tuple(m["title"] for m in d["meals"]) for d in candidate["days"]}) > 3
    assert Counter(str(m) for d in original["days"] for m in d["meals"]) == Counter(
        str(m) for d in candidate["days"] for m in d["meals"]
    )

def test_global_exclusions_need_no_calendar_but_require_validation():
    from app.services.compact_plans import check_menu

    context = {"dietaryProfile": {"foodRestrictions": ["tôm", "shrimp"]}}
    assert use_rotation(list(range(7)), context)
    for title, ingredient in (("Bún tôm", "Bún"), ("Bún", "Tôm sú"), ("Rice", "dried shrimp")):
        menu = {"days": [{"meals": [{"title": title, "items": [{"foodNameQuery": ingredient}]}]}]}
        with pytest.raises(ValueError, match="Excluded ingredient"):
            check_menu(menu, context)
    context["dietaryProfile"]["foodRestrictions"] = ["cá ngày 12"]
    assert not use_rotation(list(range(14)), context)

def test_packed_portions_preserve_every_food_and_gram():
    from app.services.compact_plans import unpack_portion

    fields = rotation_format(packed=True)["schema"]["properties"]["recipes"]["properties"]
    items = ["125|Cơm gạo lứt", "5|Dầu ô liu"]
    recipes = {key: {"title": key, "ingredients": items} for key in fields}
    result = expand_rotation({"summary": "Test", "recipes": recipes}, ["2026-12-21"], [], {}, packed=True)
    for meal in result["days"][0]["meals"]:
        assert [(m["quantity"], m["foodNameQuery"]) for m in meal["items"]] == [(125, "Cơm gạo lứt"), (5, "Dầu ô liu")]
    for invalid in ["0|Cơm", "5g|Dầu", "1| ", "50.5|Cá", "2|A|B", "25|Gạo 30g", "-2|Bò"]:
        with pytest.raises(ValueError, match="packed portion"):
            unpack_portion(invalid)


def test_check_grams_rejects_a_piece_count_without_mutating_or_rejecting_seasoning():
    from app.services.compact_plans import check_portion_units

    main = {"foodNameQuery": "Bánh mì", "quantity": 2}
    meal = {"title": "Bánh Mì Ốp La", "items": [main, {"foodNameQuery": "Muối", "quantity": 1}]}
    parsed = {"days": [{"meals": [meal]}]}
    with pytest.raises(ValueError, match="grams"):
        check_portion_units(parsed)
    assert main["quantity"] == 2
    main["quantity"] = 70
    check_portion_units(parsed)
