"""V19 handling of explicit local fields and verified reference edits."""
import os
import re

from app.agent_v2 import memory_v18
from app.agent_v2.draft import fold


def enabled(trace):
    return memory_v18.enabled(trace) and os.getenv("AI_AGENT_V19_ENABLED","").lower()=="true"


def restrict_facts(q, payload, schema):
    from app.agent_v2 import dialogue_v6
    fields = dialogue_v6._calendar(q)
    slots = fields["slots"]
    if fields.get("question") or not fields.get("durationDays") or not fields.get("startDate"):
        return
    # Safety declarations belong to the local parser. A simple dated request
    # should leave optional preferences absent for Spring to fill with consent.
    if (slots.get("noLimitations") and slots.get("noAllergiesReported")
        and re.fullmatch(
            r"(?:tao|soan|lap|len|xep)(?: cho (?:minh|toi))? lich tap (?:va|kem) (?:thuc don|menu) "
            r"(?:trong )?\d{1,2} ngay (?:bat dau )?tu \d{1,2}/\d{1,2}/\d{4}, "
            r"khong (?:co )?chan thuong(?:,| va) khong (?:co )?di ung(?: thuc pham)?[.! ]*",
            fold(q.message),
        )):
        schema["properties"]["facts"]["maxItems"] = 0
        payload["messages"][0]["content"] += " Safety already handled. Return facts=[] and both requested tasks."
        return
    if not slots.get("temporaryGoal"):
        return
    # Keep the model responsible for intent and ordering. Never strip unparsed
    # schedule constraints, exclusions, allergies or equipment from the schema.
    text = fold(q.message)
    if re.search(r"\b(?:tru|tranh|kieng|chi|han che|khong an|khong thich|khong tap|khong the|thu [a-z0-9]+|chu nhat|ta don|may tap|di ung (?!thuc pham)|bat buoc|an chay|kcal|calo)\b|\d[:h]\d", text):
        return
    workout = bool(re.search(r"\b(?:lich tap|giao an|ke hoach tap|tap luyen)\b",text))
    food = bool(re.search(r"\b(?:thuc don|menu|ke hoach an uong)\b",text))
    if not (workout or food):
        return
    if workout and not all(slots.get(k) for k in ("preferredDaysPerWeek","preferredSessionMinutes","noLimitations","trainingLocation","bodyweightOnly")):
        return
    if food and not slots.get("noAllergiesReported"):
        return
    if any(word in text for word in ("thich ","chuong ","uu tien ")) and not memory_v18.food_notes(q.message):
        return
    schema["properties"]["facts"]["maxItems"]=0
    payload["messages"][0]["content"] += (
        " All structured preferences in this request are read locally. Return facts=[] only."
        " Keep requested tasks, duration and calendar date. A combined menu and training request needs both tasks."
    )


def followup(q):
    text = fold(q.message)
    if re.search(r"\b(?:bua|buoi(?: tap)?) (?:do|ay)\b",text):
        if re.search(r"\b(?:khoan|dung|khong|neu|gia su|chua|hay la|hoac)\b|\?",text):
            return ""
        text = re.sub(r"^(?:cho|giup) (?:minh|toi|em) ","",text)
        text = re.sub(r" (?:giup|cho) (?:minh|toi|em)[.! ]*$","",text)
        # "dời" and "đổi" both fold to doi.
        result=memory_v18.followup(q.model_copy(update={"message":text}))
        return result if result is not None else ""
    return memory_v18.followup(q)


def continuity_guidance(context):
    """Use only the authorization-filtered continuity enum, never free text."""
    state = context.get("continuityState")
    if state == "PROLONGED_INACTIVITY":
        return (
            " Spring reports a prolonged training gap. Respect its re-entry limits of "
            "at most three sessions per rolling week and three sets per exercise. "
            "Do not reuse previous loads or imply readiness. "
        )
    if state == "RECENT_CONSISTENT":
        return (
            " Recent consistency is documented. Keep a familiar pattern where supported "
            "and vary emphasis for recovery. Do not infer progress or increase loads from attendance. "
        )
    if state == "CONFIRMED_NEW":
        return " The student is new. Choose simple movements from supplied candidates only. "
    return " Training history is unavailable or restricted. Never assume prior fitness or progress. "
