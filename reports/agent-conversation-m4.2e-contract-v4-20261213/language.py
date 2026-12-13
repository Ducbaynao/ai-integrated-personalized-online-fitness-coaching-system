"""Evidence-local facts for QA. Never infer an appointment or a target."""

import re

from app.api.routes.internal_interpretation import fold

DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
NUM = {
    "nhat": 1,
    "mot": 1,
    "hai": 2,
    "ba": 3,
    "tu": 4,
    "bon": 4,
    "nam": 5,
    "sau": 6,
    "bay": 7,
    "tam": 8,
    "chin": 9,
    "muoi": 10,
}
N = r"(?:[1-9]\d?|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi)"


def norm(s):
    return " ".join(fold(s).split())


def number(v):
    return NUM.get(v, v)


def ordinals(text):
    s = norm(text)
    for m in re.finditer(
        r"\b(buoi(?: tap)?|ngay|tuan) (?:(thu|so) )?(" + N + r"|nhat|tu)\b", s
    ):
        unit, mark, n = m.groups()
        if not mark and not n.isdigit():
            continue
        if re.match(
            r"(?:[/:]|\s*(?:h|gio|hiep|lan|kg|phut|buoi|ngay|tuan)\b)", s[m.end() :]
        ):
            continue
        if re.search(r"\d+ $", s[: m.start()]) and not mark:
            continue
        yield (
            {"buoi": "sessionOrdinal", "ngay": "dayOrdinal", "tuan": "planWeekOrdinal"}[
                unit.split()[0]
            ],
            int(number(n)),
        )


def times(text):
    for h, m in re.findall(r"\b([01]?\d|2[0-3])(?:h|:| gio ?)([0-5]\d)?\b", norm(text)):
        yield f"{int(h):02}:{int(m or 0):02}"


def facts(text):
    s = norm(re.sub(r"\btôi\b", "pronoun", text, flags=re.IGNORECASE))
    out = set(ordinals(text))

    def add(k, v):
        out.add((k, v))

    if re.search(r"\b(o nha|tai nha|nha)\b", s):
        add("workoutLocation", "HOME")
    if re.search(r"\b(phong gym|phong tap)\b", s):
        add("workoutLocation", "GYM")
    for t in times(text):
        add("preferredTime", t)
    for m in re.finditer(
        r"\b(?:thu *([2-7]|hai|ba|tu|nam|sau|bay)|t([2-7])|chu nhat|cn)\b", s
    ):
        if not re.search(r"(?:buoi(?: tap)?|ngay|tuan) $", s[: m.start()]):
            add("weekday", DAYS[int(number(m[1] or m[2] or "8")) - 2])
    for token, w in [("truoc", -1), ("nay", 0), ("sau", 1), ("toi", 1)]:
        if re.search(r"\btuan " + token + r"\b", s):
            add("relativeWeek", w)
            add("relativeStart", {-1: "LAST_WEEK", 0: "THIS_WEEK", 1: "NEXT_WEEK"}[w])
    if re.search(r"\b(?:chua biet|chua ro|khong biet)\b", s):
        add("status", "UNKNOWN")
    elif (
        re.search(
            r"\b(khong (?:the )?(?:ranh|tap duoc)|ban|ket lich|khong co thoi gian)\b", s
        )
        and "khong ban" not in s
    ):
        add("status", "UNAVAILABLE")
    elif re.search(r"\b(ranh|co the tap|moi tap duoc|khong ban|co thoi gian)\b", s):
        add("status", "AVAILABLE")
    if re.search(r"\b(tan ca|sau gio lam|sau khi tan lam)\b", s):
        add("afterWork", True)
    for k, v in [
        ("sang", "MORNING"),
        ("trua", "NOON"),
        ("chieu", "AFTERNOON"),
        ("toi", "EVENING"),
    ]:
        if re.search(r"\b(?:buoi |" + N + " |ranh |^|vao )" + k + r"\b", s) and (
            k != "toi"
            or re.search(r"\btối\b", text.lower())
            or "buoi toi" in s
            or re.search(N + r" toi\b", s)
        ):
            add("timeWindow", v)
    for m in re.finditer(r"\b(" + N + r") (sang|toi|chieu|buoi|ngay|tuan|thang)\b", s):
        if re.search(r"(thu|tuan|buoi|ngay) $", s[: m.start()]):
            continue
        n = int(number(m[1]))
        if re.search(r"\b(nghi tap|bo tap|khong tap)\b", s) and m[2] in (
            "ngay",
            "tuan",
            "thang",
        ):
            add(
                "inactivityDuration",
                (n, {"ngay": "DAY", "tuan": "WEEK", "thang": "MONTH"}[m[2]]),
            )
        elif re.search(r"\b(ranh|co the|tap duoc|ban)\b", s) and m[2] not in (
            "tuan",
            "thang",
        ):
            add("frequency", n)
        elif m[2] == "buoi" and re.search(r"(?:moi |mot |/)?tuan\b", s):
            add("sessionsPerWeek", str(n))
        elif m[2] in ("tuan", "ngay") and not re.search(
            r"(thu|buoi|ngay|tuan) $", s[: m.start()]
        ):
            add("durationDays", str(n * (7 if m[2] == "tuan" else 1)))
    for pattern, kind in [
        (r"tang ca|lam them gio", "OVERTIME"),
        ("cuoc hop|hop luc", "MEETING"),
        ("cong tac", "TRAVEL"),
        ("ve muon|ve tre", "LATE_RETURN"),
    ]:
        if re.search(r"\b(?:" + pattern + r")\b", s) and not re.search(
            r"\b(khong|chua) (?:phai )?(?:" + pattern + r")\b", s
        ):
            add("inferredConstraint", kind)
    if re.search(r"\b(nhe|nhe nhang)\b", s) and not re.search(
        r"\bkhong (?:muon )?(?:tap )?nhe\b", s
    ):
        add("intensity", "LIGHT")
    if re.search(
        r"\b(tap lai|quay lai (?:tap|phong gym)|van dong .*tro lai|tro lai tap)\b", s
    ) and not re.search(r"\b(khong|chua tung|dung)\b", s):
        add("returnToTraining", True)
    for pattern, concept in [
        ("nang luong duy tri|tdee", "MAINTENANCE_ENERGY"),
        ("protein|chat dam", "PROTEIN"),
    ]:
        if re.search(r"\b(?:" + pattern + r")\b", s):
            add("knowledgeTopic", "NUTRITION")
            add("knowledgeConcept", concept)
    if re.search(r"\b(tap|the duc|gym)\b", s):
        add("knowledgeTopic", "WORKOUT")
    if re.search(r"\b(doi ta|ta don|dumbbells?)\b", s):
        add("equipment", "DUMBBELL")
    if "doi ta" in s:
        add("equipmentQuantity", "2")
    for n in re.findall(
        r"\b(?:ta(?: don)?|dumbbells?) (?:nang |moi ben )?(\d+(?:\.\d+)?) *kg\b", s
    ):
        if float(n) > 0:
            add("equipmentWeight", n)
    return out
