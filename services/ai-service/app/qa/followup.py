"""Derived reference hints only. No object IDs, no command authority."""

import re

from app.rules.conversation import fold


def reference(q):
    msg = fold(q.message).strip(" .!?")
    pending = q.temporary
    if re.fullmatch(r"(?:a )?(?:doi (?:thanh|sang) )?\d{1,2}(?:h|:)\d{0,2}", msg):
        if pending.get("meal") and not pending.get("session"):
            return "MEAL_TIME"
        if pending.get("session") and not pending.get("meal"):
            return "SESSION_TIME"
        return "ASK_TARGET"
    if re.fullmatch(r"(?:khong,? )?cai (thu hai|dau tien|con lai)", msg):
        return {"PLAN_CHOICE": "PLAN_OPTION", "DISH_CHOICE": "DISH_OPTION"}.get(
            q.waiting, "ASK_LIST"
        )
    if re.fullmatch("thoi bo di|huy(?: yeu cau)?", msg):
        return "CANCEL"
    if re.fullmatch("nhu truoc|van vay|dung roi", msg):
        return "RETAIN" if q.pending and pending else "ASK_REFERENCE"
    if re.fullmatch("chi buoi do(?: thoi)?|giu nguyen gio|doi sang hom sau", msg):
        return (
            "LIMIT"
            if q.reference == "SELECTED" and q.scope in ("SESSION", "MEAL", "DAY")
            else "ASK_TARGET"
        )
    if re.fullmatch("them mot buoi nua|it hon mot chut", msg):
        return (
            "ASK_QUANTITY" if "it hon" in msg or not pending.get("frequency") else "FREQUENCY_DELTA"
        )
    if msg == "cai vua tao":
        return "MOST_RECENT" if q.drafts != "NONE" else "ASK_LIST"
    return "NONE"
