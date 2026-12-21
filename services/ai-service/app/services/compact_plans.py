"""Short provider-only representations. Public responses still use the full plan schemas."""
import re
from collections import Counter
from datetime import date as calendar_date
from datetime import time
from itertools import combinations


def training_dates(dates, context):
    """Use the same rolling weeks as PlanSchedule, including a partial final week."""
    frequency = context["preferences"].get("preferredDaysPerWeek")
    if type(frequency) is not int or not 1 <= frequency <= 7:
        return []
    weekdays = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
    start = calendar_date.fromisoformat(dates[0]).weekday()
    blocked = set(context.get("unavailableWeekdays") or [])
    preferred = set(context.get("preferredWeekdays") or [])
    week = [weekdays[(start + i) % 7] for i in range(7)]
    available = [i for i, day in enumerate(week) if day not in blocked]
    if len(available) < frequency:
        return []

    def rank(offsets):
        gaps = [b - a for a, b in zip(offsets, offsets[1:] + (offsets[0] + 7,))]
        return (sum(week[i] in preferred for i in offsets), -sum(g*g for g in gaps))

    offsets = max(combinations(available, frequency), key=rank)
    return [d for i, d in enumerate(dates) if i % 7 in offsets]

def validate(value, schema):
    """Check the small strict object/array subset used by the two provider formats."""
    kind = schema["type"]
    if type(value) is not {"integer": int, "string": str, "object": dict, "array": list}[kind]:
        raise ValueError("Unexpected plan field type")
    if "enum" in schema and value not in schema["enum"]:
        raise ValueError("Unknown plan reference")
    if kind == "object":
        fields = schema["properties"]
        if value.keys() != fields.keys():
            raise ValueError("Missing or extra plan fields")
        for key, child in fields.items():
            validate(value[key], child)
    elif kind == "array":
        for element in value:
            validate(element, schema["items"])


def _obj(**fields):
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


def _array(item):
    return {"type": "array", "items": item}


_TEXT = {"type": "string"}
_INT = {"type": "integer"}


def indexed_workout_format(sessions):
    calendar = _obj(**{d: _array(_array(_INT)) for d in sessions})
    return {"name": "indexed_sessions", "strict": True, "schema": _obj(summary=_TEXT, start=_TEXT, calendar=calendar)}


def decode_sessions(raw, sessions, candidates):
    validate(raw, indexed_workout_format(sessions)["schema"])
    calendar = {}
    for day, rows in raw["calendar"].items():
        exercises = []
        used = set()
        for index, sets, reps, seconds, rest in rows:
            if not 1 <= index <= len(candidates) or index in used:
                raise ValueError("Unknown or repeated exercise")
            if min(reps, seconds) < 0 or bool(reps) == bool(seconds):
                raise ValueError("Use either repetitions or seconds")
            used.add(index)
            exercises.append({"key": candidates[index - 1].candidateKey, "sets": sets, "rest": rest,
                                  "kind": "REPS" if reps else "DURATION", "count": reps or seconds})
        calendar[day] = exercises
    return {"summary": raw["summary"], "start": raw["start"], "calendar": calendar}


def workout_format(dates, candidates):
    exercise = _obj(key={"type": "string", "enum": [c.candidateKey for c in candidates]},
                    sets=_INT, kind={"type": "string", "enum": ["REPS", "DURATION"]},
                    count=_INT, rest=_INT)
    return {"name": "workout_calendar", "strict": True, "schema": _obj(
        summary=_TEXT, start=_TEXT, calendar=_obj(**{d: _array(exercise) for d in dates}))}


def expand_workout(raw, fmt, minutes, dates, preferred_time=None):
    validate(raw, fmt["schema"])
    start = time.fromisoformat(preferred_time or raw["start"])
    first = start.hour * 60 + start.minute
    if first + minutes > 1440:
        raise ValueError("Session crosses local midnight")
    days = []
    for date in dates:
        rows = raw["calendar"].get(date, [])
        if not rows and date in raw["calendar"]:
            raise ValueError("Missing training session")
        exercises = []
        for n, e in enumerate(rows):
            # Allocate suggested slots, not a claim about actual exercise duration.
            offset = n * minutes // len(rows)
            seconds = ((n + 1) * minutes // len(rows) - offset) * 60
            required = (e["sets"] - 1) * e["rest"] + e["sets"] * (e["count"] if e["kind"] == "DURATION" else 1)
            if required > seconds:
                raise ValueError("Exercise and rest exceed allotted time")
            slot = time(*divmod(first + offset, 60)).strftime("%H:%M")
            exercises.append({"sequenceNumber": n + 1, "candidateKey": e["key"], "sets": e["sets"], "kind": e["kind"],
                                  "count": e["count"], "restSeconds": e["rest"], "time": slot})
        days.append({"date": date, "isRestDay": not rows, "exercises": exercises,
                         "estimatedDurationMinutes": minutes if rows else None})
    return {"days": sorted(days, key=lambda d: d["date"]), "summary": raw["summary"]}


def use_rotation(dates, context):
    # Preserve model scheduling when the user specifies meal slots, timing, or day-specific rules.
    profile = context.get("dietaryProfile") or {}
    if len(dates) < 7 or profile.get("allergies"):
        return False
    # A global food exclusion applies to every recipe and needs no generated calendar.
    prefs = " ".join(str(p) for key in ("dietaryPreferences", "foodRestrictions")
                     for p in (profile.get(key) or [])).casefold()
    prefs = re.sub(r"\b(?:trong |cho )?(?:\d+|một|hai|ba) tuần\b(?! (?:sau|tới|này))", "", prefs)
    # Time constraints on the workout are not instructions for specific meals.
    prefs = re.sub(
        r"\b(?:(?:mỗi|một) )?tuần (?:mình |tôi )?(?:tập|(?:ghé|tới|đến) (?:phòng (?:gym|tạ|tập)|gym)) "
        r"(?:[1-7]|một|hai|ba|bốn|năm|sáu|bảy) (?:buổi|lần|bận)\b", "", prefs
    )
    prefs = re.sub(r"\b\d+\s*buổi\s*(?:/|mỗi|một)?\s*tuần\b", "", prefs)
    prefs = re.sub(r"\b(?:t[2-7]|thứ (?:[2-7]|hai|ba|tư|năm|sáu|bảy)) tuần sau\b", "", prefs)
    prefs = re.sub(r"\b(?:cả|suốt) tuần\b(?! (?:sau|tới|này))", "", prefs)
    return not re.search(r"\b(bữa|sáng|trưa|tối|phụ|nhịn|chay|thứ|tuần|riêng|ngày tập|ngày nghỉ|"
                         r"ngày \d+|cuối|đầu|nghỉ|t[2-7]|chủ nhật|lặp|giống nhau|cố định|meal|breakfast|"
                         r"lunch|dinner|snack|week|monday|fasting|repeat|same|every)\b", prefs)


def rotation_format(*, packed=False):
    ingredient = _TEXT if packed else _obj(food=_TEXT, grams=_INT)
    recipe = _obj(title=_TEXT, ingredients=_array(ingredient))
    slots = {f"{slot}{i}": recipe for slot in ("BREAKFAST", "LUNCH", "DINNER") for i in range(3)}
    return {"name": "menu_rotation", "strict": True, "schema": _obj(summary=_TEXT, recipes=_obj(**slots))}


def unpack_portion(value):
    """One provider token sequence per portion. Reject ambiguous amounts instead of guessing."""
    match = re.fullmatch(r"([1-9][0-9]{0,3})\|([^\d|\r\n,;]+)", value.strip())
    if not match or not match[2].strip():
        raise ValueError("Invalid packed portion")
    return {"food": match[2].strip(), "grams": int(match[1])}


def expand_rotation(raw, dates, candidates, day_types, *, packed=False):
    validate(raw, rotation_format(packed=packed)["schema"])
    recipes = []
    for slot in ("BREAKFAST", "LUNCH", "DINNER"):
        for i in range(3):
            recipe = raw["recipes"][f"{slot}{i}"]
            ingredients = recipe["ingredients"]
            if packed:
                ingredients = [unpack_portion(item) for item in ingredients]
            recipes.append({"slot": slot, "title": recipe["title"], "ingredients": ingredients})
    # Cycle all three choices in each slot while varying pairings every three days.
    calendar = {d: [1 + i % 3, 4 + (i + i // 3) % 3, 7 + (i + i // 9) % 3]
                for i, d in enumerate(dates)}
    return expand_meals({"summary": raw["summary"], "recipes": recipes, "calendar": calendar},
                        meal_format(dates), candidates, day_types)


def meal_format(dates):
    recipe = _obj(slot={"type": "string", "enum": ["BREAKFAST", "LUNCH", "DINNER", "SNACK"]},
                  title=_TEXT, ingredients=_array(_obj(food=_TEXT, grams=_INT)))
    return {"name": "menu_calendar", "strict": True, "schema": _obj(
        summary=_TEXT, recipes=_array(recipe), calendar=_obj(**{d: _array(_INT) for d in dates}))}


def expand_meals(raw, fmt, candidates, day_types):
    validate(raw, fmt["schema"])
    names = {c.catalogKey: c.name for c in candidates}
    recipes = {}
    for idx, recipe in enumerate(raw["recipes"], 1):
        items = []
        for n, ingredient in enumerate(recipe["ingredients"], 1):
            food = ingredient["food"].strip()
            if not food or (food.lower().startswith("food-") and food not in names):
                raise ValueError("Invalid food reference")
            items.append({"sequenceNumber": n, "catalogKey": food if food in names else None,
                              "foodNameQuery": names.get(food, food), "quantity": ingredient["grams"], "basis": "GRAM"})
        if not items:
            raise ValueError("Empty recipe")
        recipes[idx] = {"mealSlot": recipe["slot"], "title": recipe["title"], "items": items}
    days = []
    for date, refs in sorted(raw["calendar"].items()):
        if not refs or any(i not in recipes for i in refs):
            raise ValueError("Invalid recipe reference")
        meals = [recipes[i] for i in refs]
        if any(count > 1 and slot != "SNACK" for slot, count in Counter(m["mealSlot"] for m in meals).items()):
            raise ValueError("Duplicate meal slot")
        days.append({"date": date, "dayType": day_types.get(date, "DEFAULT"), "meals": meals})
    return {"days": days, "summary": raw["summary"]}


def vary_repeated_days(parsed, context):
    """Re-pair existing meals only for unrestricted dates. Never change portion or day type."""
    days = parsed["days"]
    profile = context.get("dietaryProfile") or {}
    notes = " ".join(str(p) for key in ("dietaryPreferences", "foodRestrictions")
                     for p in (profile.get(key) or [])).casefold()
    if len(days) < 4 or re.search(
        r"\b(?:bữa|thứ|ngày (?:\d+|tập|nghỉ)|lặp|giống nhau|cố định|cuối tuần|đầu tuần|"
        r"ngày nào cũng|t[2-7]|chủ nhật|hôm|tuần (?:đầu|sau|\d+)|sáng|trưa|tối|repeat|day|every|monday)\b", notes
    ):
        return
    groups = {}
    for day in days:
        meals = day["meals"]
        if len(meals) == 3 and {m["mealSlot"] for m in meals} == {"BREAKFAST", "LUNCH", "DINNER"}:
            groups.setdefault(day["dayType"], []).append(meals)
    for group in groups.values():
        def signature(meals):
            return tuple(sorted((m["mealSlot"], m["title"].strip().casefold()) for m in meals))
        counts = Counter(signature(meals) for meals in group)
        for i, meals in enumerate(group):
            previous = signature(meals)
            if counts[previous] < 2:
                continue
            for other in group[i+1:] + group[:i]:
                second = signature(other)
                if second == previous:
                    continue
                for slot in ("LUNCH", "DINNER", "BREAKFAST"):
                    left = next(idx for idx, m in enumerate(meals) if m["mealSlot"] == slot)
                    right = next(idx for idx, m in enumerate(other) if m["mealSlot"] == slot)
                    meals[left], other[right] = other[right], meals[left]
                    first_pair, second_pair = signature(meals), signature(other)
                    if counts[first_pair] == counts[second_pair] == 0 and first_pair != second_pair:
                        counts[previous] -= 1
                        counts[second] -= 1
                        counts.update([first_pair, second_pair])
                        break
                    meals[left], other[right] = other[right], meals[left]
                else:
                    continue
                break


def check_menu(parsed, context):
    """Check generated names and explicit meat limits without assigning nutrition values."""
    profile = context.get("dietaryProfile") or {}
    notes = " ".join(profile.get("dietaryPreferences") or []).casefold()
    exclusive = re.search(r"\bchỉ ăn (?:thịt )?(bò|gà|heo|lợn|vịt)\b(?!\s*(?:và|hoặc|/))", notes)
    meat = re.compile(r"\b(?:bò|gà|heo|lợn|vịt|cừu|beef|pork|chicken|duck|lamb|tôm|mực|cua|cá|hải sản|fish|shrimp)\b")
    normalized = {"lợn": "heo", "pork": "heo", "beef": "bò", "chicken": "gà", "duck": "vịt"}
    excluded = {
        term.strip().casefold()
        for key in ("foodRestrictions", "allergies")
        for term in (profile.get(key) or [])
        if isinstance(term, str) and 2 <= len(term.strip()) <= 80
    }
    forbidden = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, sorted(excluded))) + r")(?!\w)") if excluded else None
    conflicts = []
    for day in parsed["days"]:
        for meal in day["meals"]:
            ingredients = [item["foodNameQuery"].casefold() for item in meal["items"] if item.get("foodNameQuery")]
            title = (meal.get("title") or "").casefold()
            if forbidden and any(forbidden.search(value) for value in [title, *ingredients]):
                raise ValueError("Excluded ingredient")
            if not ingredients:
                continue
            # Animal-derived names do not imply meat, e.g. cow's milk, chickpeas or eggs.
            words = re.sub(r"\b(?:sữa|bơ|trứng|đậu|lòng đỏ trứng|lòng trắng trứng) (?:bò|gà|vịt)\b",
                           "", " ; ".join(ingredients))
            words = words.replace("cà chua", "").replace("rau diếp cá", "").replace("rau càng cua", "")
            kinds = {normalized.get(k, k) for k in meat.findall(words)}
            if exclusive and kinds - {normalized.get(exclusive[1], exclusive[1])}:
                conflicts.append("meat")
            if re.fullmatch(r"(?:smoothie|sinh tố) (?:thịt )?bò", title) and "bò" not in kinds:
                meal["title"] = "Sinh tố " + " và ".join(ingredients[:2])
    if conflicts:
        raise ValueError("Incompatible meat choice")
    vary_repeated_days(parsed, context)
    return parsed
