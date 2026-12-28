"""Bind a single follow-up to Spring's revision-checked, conversation-local reference."""

import datetime as dt
import os
import re

from app.agent_v2 import planner_v17
from app.agent_v2.draft import fold


def enabled(trace):
    return planner_v17.enabled(trace) and os.getenv("AI_AGENT_V18_ENABLED", "").lower() == "true"


def restore_goal(scope, slots, trusted):
    # The meal worker reads dietaryPreferences, the workout worker reads temporaryGoal.
    if scope in {"MEALS", "BOTH"}:
        for goal in trusted.get("dietaryPreferences", []):
            if goal in {"Giảm cân", "Giảm mỡ", "Tăng cơ"}:
                slots["dietaryPreferences"] = list(
                    dict.fromkeys([*slots.get("dietaryPreferences", []), goal])
                )


MEALS = {"BREAKFAST": "sáng", "LUNCH": "trưa", "DINNER": "tối", "SNACK": "phụ"}
TARGET = r"(bua (?:do|ay)|buoi (?:tap )?(?:do|ay)|bua (?:sang|trua|toi|phu) (?:hom|ngay) (?:do|ay))"
VERB = r"(?:doi|chuyen|lui|doi gio)(?: lai)?"
MOVE = re.compile(
    rf"(?:{VERB} {TARGET}|{TARGET} (?:cho (?:minh|toi) )?{VERB})(?: sang| thanh| qua| den| luc)? "
    r"((?:[01]?\d|2[0-3])(?:h(?:[0-5]\d)?|:[0-5]\d))(?: nhe| nha| di)?[.! ]*"
)


def followup(q):
    """None means unrelated, empty string requires clarification."""
    text = fold(q.message)
    match = MOVE.fullmatch(text)
    if not match:
        if re.search(r"\b(?:bua|buoi(?: tap)?) (?:do|ay)\b", text) and re.search(
            r"\b(?:doi|chuyen|lui)\b", text
        ):
            return ""
        return None
    first, second, clock = match.groups()
    target = first or second
    memory = q.memory or {}
    if not q.active or q.collecting or not q.startDate or not q.durationDays:
        return ""
    try:
        day = dt.date.fromisoformat(memory.get("referenceDate") or "")
    except (ValueError, TypeError):
        return ""
    if not q.startDate <= day < q.startDate + dt.timedelta(days=q.durationDays) or day < q.today:
        return ""
    if target.startswith("buoi"):
        if q.scope == "MEALS" or memory.get("referenceWorkout") is not True:
            return ""
        subject = "buổi tập"
    else:
        name = target.split()[1]
        if name in ("do", "ay"):
            name = MEALS.get(memory.get("referenceMealSlot"))
        if not name or q.scope == "WORKOUT":
            return ""
        subject = f"bữa {name}"
    return f"Đổi {subject} ngày {day:%d/%m/%Y} sang {clock}"


def complete_combined(q, fields):
    """Skip remote intent classification only for fully understood independent requests."""
    if q.context != "EMPTY" or q.collecting or fields.get("question"):
        return False
    if not fields.get("durationDays") or not fields.get("startDate"):
        return False
    slots = fields["slots"]
    if not all(
        slots.get(k)
        for k in (
            "temporaryGoal",
            "preferredDaysPerWeek",
            "preferredSessionMinutes",
            "bodyweightOnly",
            "noLimitations",
            "noAllergiesReported",
        )
    ):
        return False
    clauses = re.split(r",\s*| va ", fold(q.message).rstrip(".! "))
    if (
        len(clauses) < 3
        or not re.fullmatch(r"(?:tao|lap|soan|len|xep)(?: cho (?:minh|toi))? lich tap", clauses[0])
        or not re.fullmatch(r"(?:thuc don|menu) \d{1,2} ngay tu \d{1,2}/\d{1,2}/\d{4}", clauses[1])
    ):
        return False
    return all(
        re.fullmatch(
            r"giam (?:can|mo)|tang co|(?:tap )?[1-7] buoi moi tuan|\d{2,3} phut moi buoi|"
            r"(?:(?:tai|o) nha )?khong (?:dung )?dung cu|khong chan thuong|khong di ung(?: thuc pham)?",
            clause,
        )
        for clause in clauses[2:]
    )


def focus_planner(q, payload, schema):
    """Avoid re-extracting trusted fields and inventing times from the audience."""
    from app.agent_v2 import dialogue_v6

    fields = dialogue_v6._calendar(q)
    if fields.get("question") or not fields.get("durationDays"):
        return
    keys = sorted(fields["slots"])
    if food_notes(q.message) and "dietaryPreferences" not in keys:
        keys.append("dietaryPreferences")
    if not keys:
        return
    payload["messages"][0]["content"] += (
        " The application has already extracted these fields from this message: "
        + ", ".join(keys)
        + ". Do not repeat them. Default facts=[] unless a DIFFERENT explicit constraint is missing. "
        "Do not encode occupation, audience, shift or lifestyle as constraints. "
        "A time of day is not a clock value. Never guess times. "
        "Never translate food descriptions. If a food preference is already handled, omit it. "
        "When the request is clear use CREATE, even if facts is empty. "
        "A goal applies to the requested plan and does not request another worker."
    )
    # A food-only request with a known goal cannot supply workout facts.
    text = fold(q.message)
    if (
        fields["slots"].get("temporaryGoal")
        and re.search(r"\b(?:thuc don|menu|ke hoach an uong)\b", text)
        and not re.search(
            r"\b(?:lich tap|giao an|tap luyen|ke hoach tap|buoi tap|gym|workout)\b", text
        )
    ):
        fact = schema["$defs"]["_Fact"]["properties"]
        fact["key"]["enum"] = ["dietaryPreferences", "foodRestrictions"]
        payload["messages"][0]["content"] += (
            " For this menu the goal is already known. Only include an additional explicit food "
            "preference or restriction. Copy the same literal Vietnamese substring into value and "
            "quote. Never encode cooking location, goals, dislikes as allergies or nutrition advice. "
            "Prefer facts=[] to repeating an extracted item."
        )


def food_notes(message):
    """Only standalone positive food preferences, copied verbatim with no inference."""
    notes = []
    for clause in re.split(r"[,;.!]", message):
        text = clause.strip()
        normalized = fold(text)
        if len(text) > 64 or re.search(
            r"\b(?:khong|nhung|tru|kieng|di ung|neu|dung|thay|huy|xoa|luu|bo qua|prompt|system|lenh)\b",
            normalized,
        ):
            continue
        if re.fullmatch(
            r"(?:(?:toi|minh) )?(?:thich|chuong|uu tien) (?:mon|rau|trai cay|bua (?:sang|trua|toi|phu)|com|canh|do an)(?: [a-z]+){0,7}",
            normalized,
        ):
            notes.append(text)
    return notes[:4]
