"""Canonicalize a value and its witness independently. No benchmark dependencies."""

import re
import unicodedata
from datetime import date
from decimal import Decimal

from app.rules.conversation import fold
from app.rules.semantic_validation import NUMBERS, WORDS

ENUM = {k: dict(v) for k, v in WORDS.items()}
ENUM["goal"].update(GAIN="tang co|muscle gain", LOSS="giam can|giam mo|weight loss")
ENUM["location"].update(HOME=ENUM["location"]["HOME"] + "|home")
ENUM["equipment"].update(
    WEIGHTS=r"ta(?: don)?|doi ta|(?:hai|2) (?:qua )?ta(?: don)?(?: \d+ *kg)?|dumbbells?",
    NONE="khong (?:co |dung )?dung cu|no equipment",
    BAND="day (?:khang luc|dan hoi)|resistance band|band",
)
ENUM["meal"].update(
    BREAKFAST="(?:bua )?sang",
    LUNCH="(?:bua )?trua",
    DINNER="bua toi|toi",
    SNACK="(?:bua )?phu|snack",
)
ENUM["diet"].update(VEG="(?:an )?chay|vegetarian")
NATURAL = {"food", "avoid", "allergy", "exercise"}
LIMITS = dict(NUMBERS)
LIMITS.update(
    days=(r"(\d+) *(tuan|weeks?|ngay|days?)", 366),
    frequency=(r"(?:tuan )?(\d+) *(?:buoi|sessions?)(?: *(?:moi |per |/ *)?(?:tuan|week))?", 21),
    count=(r"(\d+) (?:qua )?ta(?: don)?(?: \d+ *kg)?", 100),
    grams=(r"(\d+(?:[.,]\d+)?) *(kg|g|grams?|kilograms?|ml|phan|khau phan|servings?)", 5000),
)
NEG = r"(?:khong|ko|k|chang|dung su dung|tranh|bo|thay vi|no|not)"
CORRECT = r"\b(?:khong phai|dinh chinh|thuc ra|sua thanh|doi thanh|y toi la|thay vi|chi|ma la)\b"


def norm(s):
    return fold(unicodedata.normalize("NFC", s)).strip(" ,;.!?")


def clock(s):
    m = re.fullmatch(r"([01]?\d|2[0-3]) *(?:h|gio|:) *([0-5]\d)? *(sang|chieu|toi|trua|am|pm)?", s)
    if not m or (":" in s and not m[2]):
        return None
    h = int(m[1])
    if m[3]:
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if m[3] in ("chieu", "toi", "trua", "pm") else 0)
    return f"{h:02d}:{m[2] or '00'}"


def measure(key, s, *, raw=False):
    if key in {"day", "session"} and s in ("last", "ngay cuoi" if key == "day" else "buoi cuoi"):
        return key, "LAST"
    if key == "session" and s in ("buoi dau tien", "buoi dau", "buoi thu nhat"):
        return key, "1"
    if key == "count" and s.startswith("doi "):
        s = "2 " + s[4:]
    words = {"mot": "1", "hai": "2", "ba": "3", "bon": "4", "nam": "5", "sau": "6", "bay": "7"}
    s = re.sub(r"\b(mot|hai|ba|bon|nam|sau|bay)\b", lambda m: words[m[0]], s)
    pattern, cap = LIMITS[key]
    m = re.fullmatch(pattern, s)
    if m:
        n = Decimal(m[1].replace(",", "."))
        if key == "days" and m[2] in ("tuan", "week", "weeks"):
            n *= 7
        if key == "grams":
            if m[2].startswith(("kg", "kilogram")):
                n *= 1000
            if m[2] == "ml":
                key = "volumeMl"
            if m[2] in ("phan", "khau phan", "serving", "servings"):
                key = "portions"
                cap = 100
    elif raw and re.fullmatch(r"\d{1,5}", s):
        n = Decimal(s)
    else:
        return None
    if not 0 < n <= cap or n != int(n):
        return None
    return key, str(int(n))


def canonical(key, value, evidence):
    v, e = norm(value), norm(evidence)
    if not v or not e:
        return None
    if (
        key == "meal"
        and e == "toi"
        and unicodedata.normalize("NFC", evidence.strip().lower()) != "tối"
    ):
        return None
    if key == "time":
        val = clock(v)
        return (key, val) if val and val == clock(e) else None
    if key in LIMITS:
        item = measure(key, v, raw=True)
        return item if item and item == measure(key, e) else None
    if key in ("date", "start") and re.fullmatch(r"\d{4}-\d\d-\d\d", v):
        try:
            return (key, v) if date.fromisoformat(v).isoformat() == e else None
        except ValueError:
            return None
    if key == "start" and re.fullmatch(r"(?:[1-9]|[12]\d|3[01])/(?:[1-9]|1[012])", v) and v == e:
        day, month = map(int, v.split("/"))
        try:
            date(2000, month, day)
        except ValueError:
            return None
        return key, v
    if key in NATURAL and v == e:
        name = unicodedata.normalize("NFC", evidence.strip(" ,;.!?"))
        if (
            1 <= len(name) <= 100
            and name[0].isalpha()
            and all(c.isalpha() or c.isdecimal() or c in " -'’()" for c in name)
        ):
            return key, name
        return None
    for code, pattern in ENUM.get(key, {}).items():
        if (v == code.lower() or re.fullmatch(pattern, v)) and (
            re.fullmatch(pattern, e) or e == code.lower()
        ):
            return key, code
    return None


def witness(f, q):
    e = norm(f.evidence)
    msg = fold(re.sub(r"(?i)\bđừng\b", "không", unicodedata.normalize("NFC", q.message)))
    if not e:
        return None, "MISSING_EVIDENCE"
    hits = list(re.finditer(r"(?<!\w)" + re.escape(e) + r"(?!\w)", msg))
    if not hits:
        return None, "MISSING_EVIDENCE"
    item = canonical(f.name, f.value, f.evidence)
    if not item:
        return None, "AMBIGUOUS" if f.name == "time" else "UNSUPPORTED"
    k, v = item
    if k == "time" and any(
        re.match(r" *(sang|chieu|toi|trua|pm|am)\b", msg[h.end() :]) for h in hits
    ):
        return None, "AMBIGUOUS"
    for h in hits:
        before = re.split(r"[,;.!?]|\b(?:nhung|chi co|ma la|tuy nhien)\b", msg[: h.start()])[-1]
        clause = before + e
        anchor = {
            "allergy": "di ung",
            "avoid": "tranh|han che|loai tru|khong an",
            "busy": "ban|tang ca",
            "free": "ranh",
            "rest": "nghi",
        }.get(k)
        if anchor and not re.search(r"\b(?:" + anchor + r")\b", clause):
            return None, "MISSING_EVIDENCE"
        if k in NATURAL and re.search(r"^(?:khong|dung|tranh|bo)\b", e):
            return None, "CONFLICT"
        neg = bool(re.search(r"\b" + NEG + r"\b", before))
        if k == "weekday" and re.search(r"\bnghi\b", before):
            neg = True
        if k == "avoid":
            neg = bool(re.search(r"\bkhong (?:can )?tranh\b", before))
        if k == "equipment" and v == "NONE" and not re.search(r"\b(khong|no)\b", e):
            return None, "MISSING_EVIDENCE"
        if neg != f.negative or (f.corrected and not re.search(CORRECT, msg)):
            return None, "CONFLICT"
    if k in q.confirmed and (f.negative or v not in q.confirmed[k]):
        return None, "CONFLICT"
    if k == "days" and re.search(r"tuan|week", e) or k == "grams" and re.search(r"kg|kilogram", e):
        return item, "DERIVED"
    return item, "VALID" if v == f.value == f.evidence else "NORMALIZED"
