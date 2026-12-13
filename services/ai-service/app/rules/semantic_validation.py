"""Evidence predicates only. No extraction, scoring, fixtures or provider dependencies."""

import re
from enum import StrEnum

from app.rules.conversation import fold


class Status(StrEnum):
    VALID = "VALID"
    NORMALIZED = "NORMALIZED"
    DERIVED = "DERIVED"
    AMBIGUOUS = "AMBIGUOUS"
    CONFLICT = "CONFLICT"
    UNSUPPORTED = "UNSUPPORTED"
    INVALID = "INVALID"


DAYS = dict(
    zip(
        ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
        ["thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat"],
        strict=True,
    )
)
WORDS = {
    "equipment": {
        "BAND": "day (?:khang luc|dan hoi)|band",
        "BENCH": "ghe tap",
        "WEIGHTS": "ta",
        "NONE": "dung cu",
    },
    "goal": {"GAIN": "tang co", "LOSS": "giam can|giam mo"},
    "location": {"HOME": "(?:o|tai) nha|trong nha|can ho|phong khach", "GYM": "gym|phong tap"},
    "meal": {"LUNCH": "trua", "BREAKFAST": "sang", "DINNER": "toi"},
    "window": {"EVENING": "buoi toi|ba toi", "MORNING": "buoi sang", "AFTERNOON": "buoi chieu"},
    "allergy": {"EGG": "trung", "PEANUT": "dau phong|lac", "MILK": "sua"},
    "food": {
        "TOFU": "dau(?: phu)?",
        "RICE": "com",
        "CHEESE": "pho mai",
        "CHICKEN": "ga",
        "SALMON": "ca hoi",
    },
    "start": {"NEXT_WEEK": "tuan (?:toi|sau)|tuan ke tiep", "END_MONTH": "cuoi thang"},
    "return": {"YES": "tap lai|tro lai|quay lai tap"},
    "overtime": {"YES": "tang ca"},
    "diet": {"VEG": "an chay"},
    "intensity": {"LIGHT": "nhe"},
    "concept": {"MAINTENANCE": "nang luong duy tri"},
    "exercise": {"squat": "squat", "plank": "plank"},
    "scope": {"WEEK": "ca tuan"},
    "avoid": {"RUN": "chay", "JUMP": "nhay", "RUN_JUMP": "chay (?:va )?nhay"},
    "activity": {"RUN_JUMP": "chay (?:va )?nhay"},
    **dict.fromkeys(("rest", "weekday", "busy", "free"), DAYS),
}
NUMBERS = {
    "minutes": (r"(\d+) *(?:phut|min)", 600),
    "grams": (r"(\d+) *(?:g|gram)", 5000),
    "kg": (r"(\d+) *kg", 500),
    "days": (r"(\d+) *(tuan|ngay)", 366),
    "breakMonths": (r"(\d+) thang", 120),
    "frequency": (r"(\d+) buoi", 21),
    "count": (r"(\d+) (?:qua )?ta", 100),
    "sets": (r"(\d+) hiep", 100),
    "session": (r"buoi (?:thu )?(\d+)", 366),
    "day": (r"ngay (?:thu )?(\d+)", 366),
}
PLURAL = {"allergy", "equipment", "rest", "weekday", "busy", "free", "window", "avoid", "food"}


def verify(f, q):
    e = fold(f.evidence)
    msg = fold(q.message)
    k, v = f.name, f.value
    if not e or not re.search(r"(?<!\w)" + re.escape(e) + r"(?!\w)", msg):
        return Status.INVALID
    if f.confidence < 0.8:
        return Status.AMBIGUOUS
    anchor = re.escape(e)
    if k == "time":
        values = {
            f"{int(h):02}:{m or '00'}"
            for h, m in re.findall(r"\b([01]?\d|2[0-3]) *(?:h|:|gio) *([0-5]\d)?\b", e)
        }
        if v not in values:
            return Status.INVALID
    elif k in ("session", "day") and v == "LAST":
        if ("buoi" if k == "session" else "ngay") + " cuoi" not in e:
            return Status.INVALID
    elif k == "session" and v == "1" and e in ("buoi dau tien", "buoi dau", "buoi thu nhat"):
        pass  # Continue through confirmed-value and polarity checks.
    elif k in NUMBERS:
        pattern, cap = NUMBERS[k]
        text = re.sub(
            r"\b(mot|hai|doi|ba|bon|nam|sau|bay)\b",
            lambda m: {
                "mot": "1",
                "hai": "2",
                "doi": "2",
                "ba": "3",
                "bon": "4",
                "nam": "5",
                "sau": "6",
                "bay": "7",
            }[m[0]],
            e,
        )
        if not v.isdecimal() or len(v) > 5 or not 0 < int(v) <= cap:
            return Status.INVALID
        matches = [
            m[0]
            for m in re.finditer(r"\b" + pattern + r"\b", text)
            if int(m[1]) * (7 if k == "days" and m[2] == "tuan" else 1) == int(v)
        ]
        if not matches:
            return Status.INVALID
        anchor = re.escape(matches[0])
    elif k == "start" and re.fullmatch(r"(?:[1-9]|[12]\d|3[01])/(?:[1-9]|1[012])", v):
        if v not in e:
            return Status.INVALID
    else:
        pattern = WORDS.get(k, {}).get(v)
        if not pattern:
            return Status.UNSUPPORTED
        if not re.search(r"\b(?:" + pattern + r")\b", e):
            return Status.INVALID
        anchor = pattern
        for key, required in {
            "allergy": "di ung",
            "avoid": "tranh|han che",
            "busy": "ban|tang ca",
            "free": "ranh",
            "rest": "nghi",
        }.items():
            if k == key and not re.search(r"\b(?:" + required + r")\b", msg):
                return Status.INVALID
    clauses = re.split(r"[,;.!?]|\b(?:nhung|chi co|con lai)\b", msg)
    local = " ".join(
        part for part in clauses if re.search(r"(?<!\w)(?:" + anchor + r")(?!\w)", part)
    )
    if f.negative and not re.search(r"\b(khong|ko|dung|k|tranh|nghi|bo|chang|thay vi)\b", local):
        return Status.INVALID
    if k in ("equipment", "allergy", "weekday", "frequency") and not f.negative:
        token = WORDS.get(k, {}).get(v, re.escape(e))
        if re.search(r"\b(?:ko|khong|dung|nghi) (?:phai |co |di ung )?(?:" + token + r")\b", msg):
            return Status.CONFLICT
    if k in q.confirmed and (f.negative or v not in q.confirmed[k]):
        return Status.CONFLICT
    if k == "days" and "tuan" in e:
        return Status.DERIVED
    return Status.VALID if v in e else Status.NORMALIZED


def validate_fields(p, q):
    if any(len(xs) > 64 for xs in (p.preserved, p.missing, p.constraints, p.conflicts)):
        raise ValueError("envelope size")
    if p.operation not in {
        "CREATE",
        "READ",
        "UPDATE",
        "MOVE",
        "REPLACE",
        "ADD",
        "REMOVE",
        "KEEP",
        "CANCEL",
        "RESUME",
        "CHANGE_TIME",
        "PORTION",
        "EDIT",
        "INFORM",
        "AVAILABILITY",
        "LOG",
        "PAUSE",
    }:
        raise ValueError("operation")
    msg = fold(q.message)
    if p.reference and fold(p.reference) not in msg:
        raise ValueError("reference")
    if any(not c.strip() or len(c) > 300 or fold(c) not in msg for c in p.changes):
        raise ValueError("changes")
    if any(
        re.search(r"(?i)(?:[a-f0-9]{8}-|(?:id|token|uuid)[:_]|@)", v)
        for v in [p.reference, *p.preserved, *p.missing, *[x.value for x in p.facts]]
    ):
        raise ValueError("identifier")
    local = {"SESSION", "MEAL", "EXERCISE", "DISH", "DAY"}
    if p.target != p.scope or (
        q.scope in local
        and p.intent == "UPDATE"
        and p.scope in {"PLAN", "WEEK", "WORKOUT", "MEALS"}
    ):
        raise ValueError("scope")
    if (
        p.intent == "UPDATE"
        and p.scope in {"PLAN", "WEEK"}
        and re.search(r"\b(buoi (?:thu )?\d+|bua trua|bua toi|mon an)\b", msg)
    ):
        raise ValueError("broad")
    valid = {}
    bad = set(p.conflicts)
    for f in p.facts:
        state = verify(f, q)
        if state in (Status.VALID, Status.NORMALIZED, Status.DERIVED):
            valid[f.name, f.value, f.negative] = f.model_copy(
                update={"source": "DIRECT" if state == Status.VALID else state.value}
            )
        else:
            bad.add(f.name)
    for k, v, n in list(valid):
        if (k, v, not n) in valid or (
            k not in PLURAL and not n and sum(key == k and not neg for key, _, neg in valid) > 1
        ):
            bad.add(k)
    p.facts = [x for x in valid.values() if x.name not in bad]
    if (
        p.domain == "MEALS"
        and any(x.name in ("session", "exercise") for x in p.facts)
        or p.domain == "WORKOUT"
        and any(x.name in ("meal", "food", "grams") for x in p.facts)
    ):
        raise ValueError("domain")
    p.conflicts = sorted(bad)
    if bad:
        if "validation" not in p.missing:
            p.missing.append("validation")
        p.clarify = True
    return p
