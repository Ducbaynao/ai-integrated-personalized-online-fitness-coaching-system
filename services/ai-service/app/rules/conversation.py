"""Stateless language rules shared by offline analysis and isolated QA."""

import re
import unicodedata
from dataclasses import dataclass, field


def fold(s):
    return " ".join(
        "".join(
            c
            for c in unicodedata.normalize("NFD", s.lower().replace("đ", "d"))
            if not unicodedata.combining(c)
        ).split()
    )


@dataclass
class Frame:
    intent: str = "INFORM"
    domain: str = "UNKNOWN"
    operation: str = "INFORM"
    scope: str = "PLAN"
    slots: dict = field(default_factory=dict)
    negative: set = field(default_factory=set)
    preserve: set = field(default_factory=set)
    evidence: dict = field(default_factory=dict)
    reasons: list = field(default_factory=list)
    correction: bool = False
    missing: str = "-"
    question: str = ""
    resolved: bool = False
    confidence: dict = field(default_factory=dict)
    rejected: list = field(default_factory=list)

    calendar: dict = field(default_factory=dict)
    reference: str = ""
    paused: bool = False

    @property
    def executable(self):
        return False


QUESTIONS = {
    "target": "Bạn muốn chỉnh giáo án nào?",
    "frequency": "Bạn tập được mấy buổi mỗi tuần?",
    "start": "Bạn muốn bắt đầu khi nào?",
    "date": "Cụ thể là ngày nào?",
    "unit": "Bạn muốn nói một tuần hay một tháng?",
    "action": "Bạn muốn giữ lịch hay đổi buổi?",
    "change": "Bạn muốn chỉnh phần nào?",
    "detail": "Bạn muốn tập vào những ngày nào?",
}


def extract(message):
    s = fold(message)
    f = Frame()

    def has(p):
        return re.search(r"\b(?:" + p + r")\b", s)

    def put(k, v, e):
        f.slots[k] = str(v)
        f.evidence[k] = e
        f.confidence[k] = "RULE"

    for reason, p in {
        "NEGATION": "khong|ko|dung|tranh|nghi|chua",
        "LOCAL": "chi|giu|buoi|bai|mon|trua",
        "TIME": "[0-9]+[hg][0-9]*|thu|ngay|tuan",
        "RETURN": "tro lai|tap lai|quay lai|tiep tuc",
        "TOPIC": "la gi|the nao|an chay",
        "CORRECTION": "y toi|thay vi|sua|dinh chinh",
    }.items():
        if has(p):
            f.reasons.append(reason)
    if re.search(r"[,;]|\b(nhung|ma|va)\b", s):
        f.reasons.append("MULTI")
    if message.isascii() and len(s.split()) >= 3:
        f.reasons.append("ASCII")
    neg = r"(?:khong|ko|k|dung|chang|tranh|nghi|bo)(?: phai| co| doi| chuyen| dung| tap| bi| la)*$"
    f.correction = bool(
        has("khong phai|ko phai|y toi|dinh chinh|thay vi") or has("dung") and has("chi|giam")
    )
    nums = {"mot": "1", "hai": "2", "ba": "3", "bon": "4", "nam": "5", "doi": "2", "cuoi": "LAST"}
    for m in re.finditer(
        r"\b(?:(?P<frequency>\d+|hai|ba|bon|nam) buoi|(?P<days>\d+|mot|hai|ba) tuan|buoi (?:thu )?(?P<session>\d+|hai|ba|cuoi)|ngay (?:thu )?(?P<day>\d+|cuoi)(?!/)|(?P<time>(?:[01]?\d|2[0-3])(?:h|:)(?:[0-5]\d)?)|(?P<grams>\d+) *g|(?P<sets>\d+) hiep|(?P<weekday>thu (?:hai|ba|tu|nam|sau|bay)|chu nhat)|(?P<allergy>di ung (?:trung|dau phong|lac))|(?P<equipment>ta|day khang luc|day dan hoi)|(?P<meal>trua|sang|toi)|(?P<food>dau|com|pho mai)|(?P<location>o nha|tai nha|phong gym)|(?P<exercise>squat|plank)|(?P<scope>ca tuan))\b",
        s,
    ):
        k = m.lastgroup
        raw = m[k]
        before = re.split(r"[,;.]|\b(?:nhung|ma|chi|va|con)\b", s[: m.start()])[-1].strip()
        after = s[m.end() :].strip()
        if k == "meal" and (
            (raw == "sang" and after and not before.endswith(("bua", "mon", "an", "giu nguyen")))
            or (raw == "toi" and not re.search(r"\b(bua|mon|an|gio|giu nguyen|doi)$", before))
        ):
            continue
        if (
            k == "food"
            and raw == "dau"
            and (
                before.endswith(("bat", "di ung", "buoi", "ngay", "bai"))
                or after.startswith("phong")
            )
        ):
            continue
        v = {
            "thu hai": "MON",
            "thu ba": "TUE",
            "thu tu": "WED",
            "thu nam": "THU",
            "thu sau": "FRI",
            "thu bay": "SAT",
            "chu nhat": "SUN",
            "di ung trung": "EGG",
            "di ung dau phong": "PEANUT",
            "di ung lac": "PEANUT",
            "ta": "WEIGHTS",
            "day khang luc": "BAND",
            "day dan hoi": "BAND",
            "sang": "BREAKFAST",
            "trua": "LUNCH",
            "toi": "DINNER",
            "dau": "TOFU",
            "com": "RICE",
            "pho mai": "CHEESE",
            "o nha": "HOME",
            "tai nha": "HOME",
            "phong gym": "GYM",
            "ca tuan": "WEEK",
        }.get(raw, nums.get(raw, raw))
        if k == "days":
            v = str(int(v) * 7)
        if k == "time":
            h, minute = re.split("[h:]", raw)
            v = f"{int(h):02}:{minute or '00'}"
        if re.search(r"\bgiu(?: nguyen)?", before) or re.search(
            r"\b(?:dung|khong) (?:doi|thay)", before
        ):
            f.preserve.add(v)
            if "dung" in before:
                f.negative.add((k, v))
            continue
        if re.search(r"\b" + neg, before):
            f.negative.add((k, v))
            if k == "weekday" and before.endswith("nghi"):
                put("rest", v, m[0])
            continue
        if k == "weekday":
            if re.match(r"(?:tuan (?:sau|toi) )?(?:toi )?(lai )?(phai )?(ban|tang ca)", after):
                k = "busy"
            elif re.match(r"(?:toi )?ranh", after):
                k = "free"
        if k in ("busy", "free"):
            f.calendar[v] = k
        put(k, v, m[0])
    for k, p, v in [
        ("goal", "giam can", "LOSS"),
        ("start", "tuan (?:toi|sau)", "NEXT_WEEK"),
        ("start", "cuoi thang", "END_MONTH"),
        ("diet", "an chay", "VEG"),
        ("intensity", "nhe", "LIGHT"),
        ("return", "tap lai|van dong .*tro lai|quay lai tap", "YES"),
        ("avoid", "tranh chay(?: va)? nhay", "RUN_JUMP"),
        ("breakMonths", "hai thang nghi|sau hai thang", "2"),
        ("concept", "nang luong duy tri", "MAINTENANCE"),
        ("available", "ba toi|3 toi", "3"),
        ("window", "ba toi|3 toi", "EVENING"),
        ("afterWork", "tan ca", "YES"),
        ("overtime", "tang ca", "YES"),
    ]:
        if m := has(p):
            put(k, v, m[0])
    if m := has(r"ngay (\d{1,2}/\d{1,2})"):
        put("start", m[1], m[0])
    if ("equipment", "WEIGHTS") not in f.negative and (
        m := has(r"(doi|hai|2) (?:qua )?ta(?: (\d+) *kg)?")
    ):
        put("count", 2, m[0])
        if m[2]:
            put("kg", m[2], m[0])
    meals = bool(
        has("an chay|thuc don|bua|mon|trua|dinh duong|an uong|pho mai") or "grams" in f.slots
    )
    workout = bool(has("tap|buoi|van dong|squat|ta|day khang luc"))
    f.domain = (
        "BOTH" if meals and workout else "MEALS" if meals else "WORKOUT" if workout else "UNKNOWN"
    )
    x = f.slots
    if has("la gi|the nao la|tac dung gi"):
        f.intent = "READ"
        f.domain = "KNOWLEDGE"
    elif has("huy|thoi bo"):
        f.intent = "CANCEL"
    elif has("tam dung|khoan"):
        f.intent = "PAUSE"
    elif has("ghi nhat ky|ghi lai|ghi luon"):
        f.intent = "LOG"
    elif has("xem lich|cho xem"):
        f.intent = "READ"
    elif has("tiep tuc|(?:quay|tro) lai (?:giao an|de xuat|ban nhap)"):
        f.intent = "RESUME"
    elif (
        has("doi|doii|sua|chuyen|giam com|giam so|bo pho mai") and not has("doi ta") or f.correction
    ):
        f.intent = "UPDATE"
    elif has("tao|lap|cho minh an|tap lai|van dong|tap (?:hai|[0-9]+) tuan"):
        f.intent = "CREATE"
    elif "busy" in x or "free" in x:
        f.intent = "AVAILABILITY"
    f.scope = next(
        (
            v
            for k, v in [
                ("exercise", "EXERCISE"),
                ("food", "DISH"),
                ("grams", "DISH"),
                ("meal", "MEAL"),
                ("session", "SESSION"),
                ("day", "DAY"),
                ("scope", "WEEK"),
            ]
            if k in x
        ),
        "PLAN",
    )
    f.operation = (
        (
            "CHANGE_TIME"
            if "time" in x
            else "PORTION"
            if "grams" in x
            else "MOVE"
            if has("chuyen")
            else "EDIT"
        )
        if f.intent == "UPDATE"
        else f.intent
    )
    if any(k == "food" for k, _ in f.negative) and f.scope == "PLAN":
        f.scope = "DISH"
    if has("tranh"):
        f.negative.add(("activity", x.get("avoid", "UNSPECIFIED")))
    if (
        has("dung|khong|ko")
        and has("doi|chuyen|sua")
        and not f.correction
        and re.search(r"\b(dung|khong|ko) (doi|chuyen|sua)\b", s)
    ):
        for clause in re.findall(r"\b(?:dung|khong|ko) (?:doi|chuyen|sua)\b[^,;.]*", s):
            for key in list(x):
                if f.evidence[key] in clause:
                    f.preserve.add(x.pop(key))
                    del f.evidence[key], f.confidence[key]
        f.intent = f.operation = "INFORM"
    if f.intent == "UPDATE" and f.scope == "PLAN" and not x and (f.preserve or f.negative):
        f.intent = f.operation = "INFORM"
    if m := has("no|buoi do|bai do|giao an vua tao|ban nhap"):
        f.reference = m[0]
    if has("1t"):
        f.missing = "unit"
    if m := has("tang co"):
        put("goal", "GAIN", m[0])
    if m := has("buoi toi"):
        put("window", "EVENING", m[0])
    if has("lich tap|giao an tap") and not meals:
        f.domain = "WORKOUT"
    if has("thay .*bang"):
        f.intent = "UPDATE"
        f.operation = "REPLACE"
    if has("ngay thu [0-9]+"):
        f.slots.pop("weekday", None)
    if has("vua tao|vua roi") and not has("tiep tuc|quay lai"):
        f.intent = f.operation = "INFORM"
        f.reference = "vua tao" if has("vua tao") else "vua roi"
    if has("di ung") and not has("doi|thay|chuyen"):
        f.intent = f.operation = "INFORM"
    if has("buoi toi"):
        f.slots.pop("meal", None)
    if re.search(r"\bnhé\b", message.lower()) and not re.search(r"\bnhẹ\b", message.lower()):
        f.slots.pop("intensity", None)
    if (
        f.intent == "UPDATE"
        and has("khong phai|ko phai")
        and "frequency" in f.slots
        and not has("doi|chuyen")
    ):
        f.intent = f.operation = "INFORM"
    if m := has("buoi (?:dau tien|dau|thu nhat)"):
        put("session", 1, m[0])
        f.scope = "SESSION"
    return f
