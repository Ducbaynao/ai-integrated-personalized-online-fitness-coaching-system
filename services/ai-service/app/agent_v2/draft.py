"""Extra instructions and checks for the existing single draft function call."""

import os
import re
import unicodedata
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.api.routes.internal_intent import DraftQuery, PlanFact


def enabled() -> bool:
    return os.getenv("AI_AGENT_V2_ENABLED", "").strip().lower() == "true"


SCOPE_HINT = """
Read informal, unaccented replies in context. "cả 2 nha", "combo luôn", "tập lẫn ăn"
select both. "tập thôi, khỏi menu" means WORKOUT. "mỗi phần ăn" means MEALS.
These shortcuts only resolve an explicit scope question. Do not choose for the user."""

DRAFT_HINT = """
Read all clauses together, including unaccented Vietnamese and casual wording.
Use the user's intended deliverables, not just the first keyword. Examples:
- "xếp cho mình tập 3 bữa/tuần, ăn sao cho lên cơ luôn nha" requests both.
- "cho xin cái menu 5 bữa, mình tập gym" asks for MEALS only. Gym is background.
- "làm quả lịch tập, t ăn chay" asks for WORKOUT only. A diet is not a menu request.
- "2 tuần tới lo cả tập lẫn ăn cho mình" requests both and duration 14.
- "tiện lo nốt phần tập" with MEALS already present requests only WORKOUT.
- A goal, a food preference or someone's usual routine alone never starts a plan.
Use continue_plan for answers within pending scope, never silently expand or restart it.
For "lên cơ"/"build cơ" use GAIN, "xuống ký"/"giảm cân" LOSE, "giữ dáng" MAINTAIN.
Do not translate weight gain into muscle gain. Do not treat a workout venue as equipment.
Use the shortest exact quote that includes the relevant unit or goal. A weekly frequency,
a count of dishes, free days, or a time of day is never the plan duration.
If the user corrects a value, use only the explicit replacement, not the rejected value.
If present options conflict ask for clarification. No goals inferred from weight or diet."""

_EVIDENCE = {
    "goal": {
        "GAIN": r"(?:tang|len|build|phat trien) co(?: bap)?|muscle gain",
        "LOSE": r"giam (?:can|ky|ki)|xuong (?:can|ky|ki)|weight loss",
        "MAINTAIN": r"giu (?:can|dang)|duy tri (?:can nang|voc dang)|maintain weight",
        "BALANCED": r"an can bang|dinh duong can bang|balanced diet",
        "ENDURANCE": r"(?:tang|cai thien|ren) suc ben|endurance",
    },
    "venue": {"HOME": r"nha|home|can ho|chung cu", "GYM": r"gym|phong tap|phong ta|the hinh"},
    "equipment": {
        "DUMBBELL": r"ta tay|dumbbells?",
        "BARBELL": r"ta thanh|thanh don|barbells?",
        "BENCH": r"ghe tap|ghe day ta|bench",
        "CABLE_MACHINE": r"may cap|cap keo|cable machine",
        "RESISTANCE_BAND": r"day (?:khang luc|chun|thun)|resistance bands?",
        "BODYWEIGHT": r"tay khong|body ?weight|trong luong co the|tu than|khong dung cu",
    },
}

_NUMBERS = {"mot": 1, "hai": 2, "ba": 3, "bon": 4, "nam": 5, "sau": 6, "bay": 7}
_NEGATIVE = r"(?:khong|ko|chua|k|khoi|tranh|khong phai|khong chac)(?: co| muon| can| dung)?"


def fold(value: str) -> str:
    plain = unicodedata.normalize("NFD", value.casefold().replace("đ", "d"))
    return " ".join("".join(c for c in plain if not unicodedata.combining(c)).split())


def _number_supported(field: str, quote: str, value: int) -> bool:
    if field == "sessions" and quote in {"tap moi ngay", "tap hang ngay", "daily"}:
        return value == 7
    if field == "minutes" and quote in {"nua gio", "nua tieng"}:
        return value == 30
    if len(re.findall(r"\d+", quote)) > 1 or re.search(r"\b(?:hoac|toi da|it nhat)\b", quote):
        return False
    match = re.search(r"\b(\d+|mot|hai|ba|bon|nam|sau|bay)\s*([a-z]+)\b", quote)
    if not match:
        return False
    number, unit = match.groups()
    n = int(number) if number.isdigit() else _NUMBERS[number]
    if field == "duration":
        return (unit in {"ngay", "day", "days"} and n == value) or (
            unit in {"tuan", "week", "weeks"} and 7 * n == value
        )
    if field == "minutes":
        return (unit in {"phut", "p", "m", "min", "minutes"} and n == value) or (
            unit in {"h", "tieng", "gio", "hour", "hours"} and n * 60 == value
        )
    return unit in {"buoi", "lan", "sessions", "workouts"} and n == value


def _supported(fact: "PlanFact", query: "DraftQuery") -> bool:
    if fact.field in query.known:
        return False
    quote = fold(fact.quote)
    before, _, after = query.message.partition(fact.quote)
    prefix = fold(before)
    if re.search(rf"\b{_NEGATIVE}$", prefix) or re.search(r"\bđừng\s*$", before, re.IGNORECASE):
        return False
    if re.search(r"\bđừng\b", fact.quote, re.IGNORECASE):
        return False
    if re.search(rf"\b{_NEGATIVE}\b", quote) and quote != "khong dung cu":
        return False
    if fact.field in _EVIDENCE:
        # Diacritics distinguish two different kinds of weights.
        if fact.field == "equipment" and "ta don" in quote:
            label = {"DUMBBELL": "tạ đơn", "BARBELL": "tạ đòn"}.get(fact.value)
            return bool(label and label in unicodedata.normalize("NFC", fact.quote.casefold()))
        pattern = _EVIDENCE[fact.field][fact.value]
        return bool(re.search(rf"\b(?:{pattern})\b", quote))
    if fact.field in {"duration", "minutes", "sessions"}:
        if re.search(r"\d\s*(?:[-–/]|den|hoac)$", prefix) or re.match(r"\s*[-–]\s*\d", after):
            return False
        if fact.field == "duration" and re.match(r"\s*(?:/|moi |mot )tuan\b", fold(after)):
            return False
        return _number_supported(fact.field, quote, int(fact.value))
    if fact.field == "food":
        return not re.search(r"\b(?:di ung|allerg\w*|kieng|tranh)\b", quote)
    return True  # Spring independently verifies availability against the full message.


def supported_facts(facts: list["PlanFact"], query: "DraftQuery") -> list["PlanFact"]:
    accepted = [fact for fact in facts if _supported(fact, query)]
    # Never pick a winner from two conflicting scalar claims.
    return [
        fact
        for fact in accepted
        if fact.field in {"food", "equipment"}
        or all(other.field != fact.field or other.value == fact.value for other in accepted)
    ]
