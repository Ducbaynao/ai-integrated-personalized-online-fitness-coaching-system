"""Short provider-only representations. Public responses still use the full plan schemas."""
import re
from collections import Counter
from datetime import date as calendar_date
from datetime import time
from itertools import combinations, permutations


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
    if kind == ["integer", "null"]:
        if value is not None and type(value) is not int:
            raise ValueError("Invalid calorie estimate")
        return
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
        if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", len(value)):
            raise ValueError("Invalid workout volume")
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


def weekly_sessions(dates, sessions):
    """Only fold exact repetitions of the same rolling weekday into week one."""
    targets = set(sessions)
    origins = {d: dates[i % 7] for i, d in enumerate(dates) if d in targets}
    if any(source not in targets for source in origins.values()):
        return {d: d for d in sessions}
    return origins


def dose_fields(candidates):
    dose = {"type": "string", "pattern": "^(-|[1-9]x[1-9][0-9]{0,2}[rs]/[0-9]{1,3})$"}
    return _obj(**{str(i): dose for i in range(1, len(candidates) + 1)})


def session_format(dates, candidates):
    """Exactly one field per offered movement per date, including an explicit skip."""
    session = dose_fields(candidates)
    calendar = _obj(**{d: session for d in dates})
    return {"name": "training_sessions", "strict": True,
            "schema": _obj(summary=_TEXT, start=_TEXT, calendar=calendar)}


def decode_training(raw, fmt, candidates):
    validate(raw, fmt["schema"])
    calendar = {}
    for day, selections in raw["calendar"].items():
        exercises = []
        for index, candidate in enumerate(candidates, 1):
            row = selections[str(index)]
            if row == "-":
                continue
            match = re.fullmatch(r"([1-9])x([1-9][0-9]{0,2})([rs])/([0-9]{1,3})", row)
            if not match:
                raise ValueError("Invalid exercise structure or time")
            sets, count, unit, rest = match.groups()
            exercises.append({"key": candidate.candidateKey, "sets": int(sets),
                              "kind": "REPS" if unit == "r" else "DURATION",
                              "count": int(count), "rest": int(rest)})
        if not exercises:
            raise ValueError("Missing training session")
        if len(exercises) > 8:
            raise ValueError("Too many exercises in one session")
        calendar[day] = exercises
    return {**raw, "calendar": calendar}


def incomplete_sessions(plan, minutes, candidates, muscle_gain, *, minimum=None):
    """Find only the invalid weekday templates for one budgeted repair."""
    failures = {}
    for day, rows in plan["calendar"].items():
        try:
            _, elapsed = _workout_offsets(rows, minutes, candidates, muscle_gain)
            if minimum and elapsed < minimum:
                failures[day] = f"Only {elapsed} min. Need {minimum}-{minutes} min within safety limits."
        except ValueError as error:
            failures[day] = str(error)
    return failures


def workout_guidance(minutes, candidates):
    # A worked example for a short session anchors longer sessions to the same duration.
    # Give a soft time budget instead. The validator always recomputes actual duration.
    target = min(len({c.exerciseName for c in candidates}), max(2, min(8, round(minutes / 7))))
    lower = max(10, minutes * 3 // 4)
    available = len({c.exerciseName for c in candidates})
    minimum = min(available, 4 if minutes >= 40 else 3 if minutes >= 25 else 2)
    return (
        f"Select at least {minimum} different movements on EVERY training date, including recovery days. "
        f"For a regular session aim for {lower}-{minutes} minutes of actual work and rest, "
        f"around {target} distinct movements where appropriate. "
        "Check total time by summing sets * work seconds plus (sets - 1) * rest seconds per movement, "
        "adding 60 seconds per transition. Give safety, limitations and recovery priority over this target. "
        "Alternate upper and lower emphasis on adjacent days. Use complementary movement patterns, "
        "rotate accessories, avoid identical sessions. For MUSCLE_GAIN prioritize resistance work "
        "(push, pull, squat, hinge, lunge), compounds before accessories, at most one mobility drill. "
        "Respect limitations, experience, equipment and continuity. Use easier recovery days when needed. "
        "Estimate 3 seconds per rep, rest between sets and 60 seconds between exercises. "
        f"Every session MUST last at least 10 and at most {minutes} minutes INCLUDING recovery days. "
        "Keep intensity lower on recovery days while providing a complete session. "
        "Never pad with extra rest or excessive sets. Use preferredTime or local HH:mm. "
        "Brief Vietnamese summary describing split and recovery. "
    )


def _workout_offsets(rows, minutes, candidates, muscle_gain, phases=False):
    by_key = {c.candidateKey: c for c in candidates}
    selected = [by_key[row["key"]] for row in rows]
    if len({c.exerciseName for c in selected}) != len(rows):
        raise ValueError("Unknown or repeated exercise")
    if muscle_gain and minutes >= 45:
        strength = {"PUSH", "PULL", "HINGE", "SQUAT", "LUNGE", "ISOLATION"}
        available = {c.exerciseName for c in candidates if c.movementPattern in strength}
        if sum(c.movementPattern in strength for c in selected) < min(2, len(available)):
            raise ValueError("Include resistance exercises for muscle gain")
    from app.services.session_time import timeline
    for row in rows:
        sets, count, rest = row["sets"], row["count"], row["rest"]
        if not 1 <= sets <= 20 or not 0 <= rest <= 600 or not 1 <= count <= (200 if row["kind"] == "REPS" else 3600):
            raise ValueError("Invalid workout volume")
    offsets, elapsed = timeline(rows, phases)
    if elapsed > minutes * 60:
        raise ValueError("Exercise and rest exceed allotted time")
    if elapsed < 600:
        raise ValueError("Session must provide at least ten minutes of work and rest")
    return offsets, (elapsed + 59) // 60


def expand_workout(raw, fmt, minutes, dates, preferred_time=None, *, v2_candidates=None, muscle_gain=False, recovery=(), phases=False):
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
        duration = minutes
        offsets = None
        if rows and v2_candidates:
            offsets, duration = _workout_offsets(rows, minutes, v2_candidates, muscle_gain and date not in recovery, phases)
        for n, e in enumerate(rows):
            # Allocate suggested slots, not a claim about actual exercise duration.
            if offsets is not None:
                offset = offsets[n]
            else:
                offset = n * minutes // len(rows)
                seconds = ((n + 1) * minutes // len(rows) - offset) * 60
                required = (e["sets"] - 1) * e["rest"] + e["sets"] * (e["count"] if e["kind"] == "DURATION" else 1)
                if required > seconds:
                    raise ValueError("Exercise and rest exceed allotted time")
            slot = time(*divmod(first + offset, 60)).strftime("%H:%M")
            exercises.append({"sequenceNumber": n + 1, "candidateKey": e["key"], "sets": e["sets"], "kind": e["kind"],
                                  "count": e["count"], "restSeconds": e["rest"], "time": slot})
        if phases and exercises:
            from app.services.session_time import WARM, COOL
            exercises[0]["notes"] = WARM
            exercises[-1]["notes"] = COOL
        days.append({"date": date, "isRestDay": not rows, "exercises": exercises,
                         "estimatedDurationMinutes": duration if rows else None})
    plan = {"days": sorted(days, key=lambda d: d["date"]), "summary": raw["summary"]}
    if v2_candidates:
        plan["assumptions"] = [
            ("Thời lượng ước tính gồm 3 giây mỗi lần lặp hoặc thời gian giữ động tác, "
             "nghỉ giữa các hiệp và 1 phút chuyển bài.")
        ]
        if phases:
            plan["assumptions"].append("Gồm 8 phút khởi động trước bài đầu và 5 phút thả lỏng sau bài cuối. Thời gian trống không tính vào buổi tập.")
        if recovery:
            plan["assumptions"].append("Buổi phục hồi nhẹ, ưu tiên kỹ thuật và không tập nặng: " + ", ".join(sorted(recovery)))
        patterns = {c.candidateKey: c.movementPattern for c in v2_candidates}
        labels = {"PUSH": "Đẩy", "PULL": "Kéo", "SQUAT": "Chân", "LUNGE": "Chân",
                  "HINGE": "Hông", "CORE_STABILITY": "Ổn định thân mình", "CARRY": "Mang tạ"}
        for day in days:
            tags = dict.fromkeys(labels.get(patterns[e["candidateKey"]]) for e in day["exercises"])
            focus = [tag for tag in tags if tag]
            if focus:
                day["focus"] = " · ".join(focus[:3])
    return plan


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


def _ingredient(estimate):
    if estimate:
        return _obj(food=_TEXT, grams=_INT, aiKcalPer100g={"type": ["integer", "null"]})
    return _obj(food=_TEXT, grams=_INT)


def full_meal_format(*, short=False):
    # Require a main dish plus sides, without supplying nutrient values or scaling portions.
    fmt = rotation_format(estimate=True)
    component = {"type": "string", "pattern": r"^[1-9][0-9]{0,3}\|([0-9]{1,3}|[?])\|[^|]+$"}
    recipe = _obj(title=_TEXT, staple=component, protein=component,
                  vegetableOrFruit=component, fatSource=component)
    if short:
        recipe = _obj(title=_TEXT, s=component, p=component, v=component, f=component)
    slots = fmt["schema"]["properties"]["recipes"]["properties"]
    for slot in slots:
        slots[slot] = recipe
    return fmt


def unpack_full_meals(raw, fmt):
    validate(raw, fmt["schema"])
    def portion(value):
        match = re.fullmatch(r"([1-9][0-9]{0,3})\|([0-9]{1,3}|[?])\|([^|\r\n]+)", value.strip())
        if not match:
            raise ValueError("Invalid meal component")
        grams, density, food = match.groups()
        return {"food": food.strip(), "grams": int(grams),
                "aiKcalPer100g": None if density == "?" else int(density)}

    fields = fmt["schema"]["properties"]["recipes"]["properties"]["BREAKFAST0"]["properties"]
    keys = ("s","p","v","f") if "s" in fields else ("staple", "protein", "vegetableOrFruit", "fatSource")
    return {"summary": raw["summary"], "recipes": {
        slot: {"title": recipe["title"], "ingredients": [
            portion(recipe[key]) for key in keys
        ]} for slot, recipe in raw["recipes"].items()
    }}


def rotation_format(*, packed=False, estimate=False):
    ingredient = _TEXT if packed else _ingredient(estimate)
    recipe = _obj(title=_TEXT, ingredients=_array(ingredient))
    slots = {f"{slot}{i}": recipe for slot in ("BREAKFAST", "LUNCH", "DINNER") for i in range(3)}
    return {"name": "menu_rotation", "strict": True, "schema": _obj(summary=_TEXT, recipes=_obj(**slots))}


def unpack_portion(value):
    """One provider token sequence per portion. Reject ambiguous amounts instead of guessing."""
    match = re.fullmatch(r"([1-9][0-9]{0,3})\|([^\d|\r\n,;]+)", value.strip())
    if not match or not match[2].strip():
        raise ValueError("Invalid packed portion")
    return {"food": match[2].strip(), "grams": int(match[1])}


def _pair_rotation(calendar, recipes):
    """Change slot permutations only. Retain the same three recipes per slot and their portions."""
    def ingredients(recipe):
        return {item["food"].strip().casefold() for item in recipe["ingredients"] if item["grams"] >= 30}

    foods = [ingredients(recipe) for recipe in recipes]
    # Keep the breakfast sequence. Rotate lunches and dinners to reduce same-day overlap.
    best = calendar
    best_score = None
    for lunch in permutations((4, 5, 6)):
        for dinner in permutations((7, 8, 9)):
            trial = {d: [b, lunch[l - 4], dinner[r - 7]] for d, (b, l, r) in calendar.items()}
            overlap = 0
            repeated = 0
            for refs in trial.values():
                for a, b in combinations(refs, 2):
                    repeated += recipes[a - 1]["title"].casefold() == recipes[b - 1]["title"].casefold()
                    overlap += len(foods[a - 1] & foods[b - 1])
            # Prefer pairings that avoid the full-day low-energy guard. No recipe edits.
            low_days = 0
            if all(isinstance(i.get("aiKcalPer100g"), int) for r in recipes for i in r["ingredients"]):
                energy = [sum(i["grams"] * i["aiKcalPer100g"] for i in r["ingredients"]) for r in recipes]
                low_days = sum(sum(energy[i - 1] for i in refs) < 1000 * 100 for refs in trial.values())
            score = low_days, repeated, overlap
            if best_score is None or score < best_score:
                best_score = score
                best = trial
    return best


def expand_rotation(raw, dates, candidates, day_types, *, packed=False, pair_varied=False, estimate=False):
    validate(raw, rotation_format(packed=packed, estimate=estimate)["schema"])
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
    if pair_varied:
        calendar = _pair_rotation(calendar, recipes)
    return expand_meals({"summary": raw["summary"], "recipes": recipes, "calendar": calendar},
                        meal_format(dates, estimate=estimate), candidates, day_types)


def meal_format(dates, *, estimate=False):
    recipe = _obj(slot={"type": "string", "enum": ["BREAKFAST", "LUNCH", "DINNER", "SNACK"]},
                  title=_TEXT, ingredients=_array(_ingredient(estimate)))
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
            density = ingredient.get("aiKcalPer100g")
            if type(density) is int and 0 <= density <= 900:
                items[-1]["aiKcalPer100g"] = density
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


def check_portion_units(parsed):
    """Flag likely piece counts in the main ingredient. Never infer a weight."""
    for day in parsed["days"]:
        for meal in day["meals"]:
            first = meal["items"][0]
            if first["quantity"] <= 4 and first["foodNameQuery"].casefold() in meal["title"].casefold():
                raise ValueError("Check grams for main ingredient")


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
