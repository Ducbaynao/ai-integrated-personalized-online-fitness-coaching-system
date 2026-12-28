"""Checks on the effective draft decision, after authorization and before dispatch."""

import os
import re

from app.agent_v2 import dialogue_v6 as v6
from app.agent_v2.draft import fold
from app.agent_v2.planner_v14 import PlannerTrace


def enabled(trace):
    return (
        isinstance(trace, PlannerTrace) and os.getenv("AI_AGENT_V16_ENABLED", "").lower() == "true"
    )


def evidence_schema(schema, message):
    # Bound output to source spans. Keep free-text facts and their citations independent.
    words = list(dict.fromkeys(re.findall(r"[\wÀ-ỹ]+", message)))
    if words and len(words) <= 70 and all(len(word) <= 80 for word in words):
        schema["properties"]["evidence"]["enum"] = words


def check_decision(state):
    q, d, trace = state["query"], state["decision"], state["usage"]
    if not enabled(trace) or d.action not in {"CREATE", "CONTINUE", "ADD"}:
        return {}
    fields = v6._calendar(q)
    trusted = fields["slots"]
    if fields.get("question"):
        trace.mode = "REJECTED"
        trace.failures.append("CONFLICTING_FIELDS")
        return {"decision": v6.ask(fields["question"]), "source": "quality_v16"}
    slots = dict(d.slots)
    if (os.getenv("AI_AGENT_V31_ENABLED") == "true" and q.collecting and "ASK_ALLERGY" in q.missing
            and ("allergies" in trusted or "noAllergiesReported" in trusted)):
        # A dietary answer cannot silently change a validated workout through
        # inferred defaults. Keep explicitly parsed changes from this turn.
        for key in ("preferredDaysPerWeek", "preferredSessionMinutes", "temporaryGoal"):
            if key in trusted:
                slots[key] = trusted[key]
            else:
                slots.pop(key, None)
    text = fold(q.message)
    # Do not add unrequested restrictions from a merely present but irrelevant quote.
    for key in (
        "bodyweightOnly",
        "allowBodyweight",
        "availableAllWeek",
        "preferredWeekdays",
        "unavailableWeekdays",
        "trainingLocation",
        "equipment",
        "preferredTime",
    ):
        if key in slots and key not in trusted:
            slots.pop(key)
    if d.scope == "MEALS":
        slots.pop("trainingLocation", None)
        if re.search(r"\bdan gym\b", text):
            for key in ("dietaryPreferences", "foodRestrictions"):
                values = [s for s in slots.get(key, []) if fold(s) != "dan gym"]
                if values:
                    slots[key] = values
                else:
                    slots.pop(key, None)
    for key in ("allergies", "limitations", "noAllergiesReported", "noLimitations"):
        if key in trusted:
            slots[key] = trusted[key]
        else:
            slots.pop(key, None)
    from app.agent_v2 import planner_v17
    if planner_v17.enabled(trace):
        planner_v17.refine_slots(q,d.scope,slots,trusted)
        from app.agent_v2 import memory_v18
        if memory_v18.enabled(trace):
            memory_v18.restore_goal(d.scope, slots, trusted)
            if d.scope in {"BOTH", "MEALS"} and (notes := memory_v18.food_notes(q.message)):
                slots["dietaryPreferences"] = list(dict.fromkeys(
                    [*slots.get("dietaryPreferences", []), *notes]
                ))
    if slots == d.slots:
        return {}
    return {"decision": d.model_copy(update={"slots": slots}), "source": "quality_v16"}


def safety_create(q):
    """Only resolve a complete positive request after an explicit supported safety declaration."""
    if q.context != "EMPTY" or q.collecting:
        return None
    match = re.fullmatch(
        r"(?:minh|toi|em) (?:bi )?(di ung|dau) ([a-z ]{1,28}),\s*"
        r"(?:hay |vui long )?(?:giup (?:minh|toi|em) )?(?:lap|len|tao|soan|xay dung) "
        r"(lich tap|thuc don) (?:trong )?([1-9]\d?) ngay[.! ]*",
        fold(q.message),
    )
    if (
        not match
        or int(match[4]) > 90
        or re.search(r"\b(khong|dung|tranh|neu|chua|va|hoac)\b", match[2])
    ):
        return None
    fields = v6._calendar(q)
    key = "allergies" if match[1] == "di ung" else "limitations"
    if (
        fields.get("question")
        or not fields["slots"].get(key)
        or fields.get("durationDays") != int(match[4])
    ):
        return None
    scope = "MEALS" if match[3] == "thuc don" else "WORKOUT"
    if (scope == "MEALS") != (key == "allergies"):
        return None
    return v6.Decision(
        action="CREATE",
        scope=scope,
        slots=fields["slots"],
        durationDays=int(match[4]),
        startDate=q.today,
    )


def numeric_answer(q):
    wanted = {"preferredDaysPerWeek", "preferredSessionMinutes"}
    if not (
        q.active and q.collecting and q.scope in {"BOTH", "WORKOUT"} and wanted <= set(q.missing)
    ):
        return None
    if not re.fullmatch(
        r"(?:(?:minh|toi|em) )?(?:sap xep duoc |tap duoc |tap )?[1-7] buoi(?:/tuan| moi tuan),? "
        r"(?:moi buoi )?\d{2,3} phut(?:/buoi| moi buoi)?[.! ]*",
        fold(q.message),
    ):
        return None
    fields = v6._calendar(q)
    if set(fields["slots"]) == wanted and not fields.get("question"):
        return v6.Decision(action="CONTINUE", scope=q.scope, slots=fields["slots"])


def explicit_move(q):
    return (
        q.active
        and not q.collecting
        and bool(
            re.fullmatch(
                r"(?:(?:giup|cho) (?:toi|minh|em) )?(?:doi|chuyen|doi gio|chuyen gio) "
                r"(?:buoi tap|tap|bua (?:trua|sang|toi|phu)) ngay \d{1,2}/\d{1,2}/\d{4} "
                r"(?:qua|sang|thanh) (?:[01]?\d|2[0-3])(?:h|:)[0-5]\d(?: nhe| nha)?[.! ]*",
                fold(q.message),
            )
        )
    )


def simple_short_menu(dates, context):
    """Use a compact nine-recipe rotation only for an unrestricted 3–6 day request."""
    profile = context.get("dietaryProfile") or {}
    return (
        3 <= len(dates) <= 6
        and profile.get("noAllergiesReported") is True
        and not any(value for key, value in profile.items() if key != "noAllergiesReported")
        and not any(
            value for key, value in context.items() if key not in {"mealGoal", "dietaryProfile"}
        )
    )
