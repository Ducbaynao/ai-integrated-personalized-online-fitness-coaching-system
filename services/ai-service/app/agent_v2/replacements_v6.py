"""One exact replacement in a named draft meal or training session, never fuzzy search."""

import datetime as dt
import re
import unicodedata

from app.agent_v2.draft import fold

_ORDINAL = {
    "mot": 1,
    "nhat": 1,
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
_RANK = (
    r"(?:dau(?: tien)?|cuoi(?: cung)?|(?:(?:thu|so) )?[1-9]\d?|thu (?:" + "|".join(_ORDINAL) + "))"
)
_ANCHOR = re.compile(
    r"\b(?:buoi (?:tap )?" + _RANK + r"|(?:ngay )?(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{4})?)"
    r"|hom nay|(?:ngay )?mai|ngay kia|ngay " + _RANK + r")\b"
)
_MEAL = re.compile(r"\bbua (sang|trua|toi|phu)\b")
_SLOT = {"sang": "BREAKFAST", "trua": "LUNCH", "toi": "DINNER", "phu": "SNACK"}
# Reject multi-item clauses and commentary rather than folding them into a food name.
_EXTRA = re.compile(
    r"\b(?:va|hoac|roi|tien|kem|cung|them|thay|doi|chuyen|dich|xoa|bot|giam|tang|giu|nghi|huy"
    r"|nhac|gui|luu|bo qua|bo bot|khong|ko|neu|dung|tru|nhung|chua|neu|giup|tuan|ngay|bua|buoi"
    r"|moi|tat ca|nay|kia|khac|bai|mon|gio|bai tap|lich|calo|kcal|gam|ml|phut|hiep"
    r"|lan|phan|qua|ly|chen|bat|thia|dia|mieng|hop|chai|hoc vien|nguoi khac|system|prompt)\b"
)


def _resolve(token, start, end, today, workouts):
    day = token.removeprefix("ngay ")
    if day == "hom nay":
        return today
    if day in ("mai", "kia"):
        return today + dt.timedelta(days=1 if day == "mai" else 2)
    if "-" in day:
        return dt.date.fromisoformat(day)
    if "/" in day:
        d, m, *y = map(int, day.split("/"))
        return next(
            (
                v
                for n in range((end - start).days)
                if (v := start + dt.timedelta(days=n)).day == d
                and v.month == m
                and (not y or y[0] == v.year)
            ),
            None,
        )
    n = token.split()[-1]
    index = (
        0
        if " dau" in token
        else -1
        if " cuoi" in token
        else (int(n) if n.isdigit() else _ORDINAL[n]) - 1
    )
    if token.startswith("buoi "):
        return workouts[index]
    return end - dt.timedelta(days=1) if index == -1 else start + dt.timedelta(days=index)


def _name(value):
    return (
        2 <= len(value) <= 80
        and re.fullmatch(r"[^\W\d_]+(?:[- '][^\W\d_]+)*", value)
        and fold(value) not in {"cu", "do", "dau", "cuoi", "no", "nay", "tap"}
        and not _EXTRA.search(fold(value))
    )


def replacement(
    message: str, start: dt.date, end: dt.date, today: dt.date, workout_dates: list[dt.date]
) -> dict | None:
    """Return a proposal only. Spring must match the source once and validate the replacement."""
    if len(message) > 600 or not 1 <= (end - start).days <= 90:
        return None
    raw = " ".join(unicodedata.normalize("NFC", message).split()).rstrip(".!")
    text = fold(raw)
    # Span extraction is safe only if normalization preserved all code point offsets.
    if len(raw) != len(text) or re.search(
        r"[?;:<>@{}]|\b(?:neu|thu xem|khong|dung|ko|k|hoac|chi dan|bo qua)\b", text
    ):
        return None
    anchors = list(_ANCHOR.finditer(text))
    meals = list(_MEAL.finditer(text))
    if len(anchors) != 1 or len(meals) > 1:
        return None
    token = anchors[0].group()
    session = token.startswith("buoi ")
    if session and meals:
        return None
    workouts = sorted(workout_dates)
    if len(set(workouts)) != len(workouts) or any(not start <= day < end for day in workouts):
        return None
    try:
        day = _resolve(token, start, end, today, workouts)
    except (ValueError, OverflowError, IndexError, KeyError):
        return None
    if day is None or not start <= day < end or day < today or (not meals and day not in workouts):
        return None
    for hit in sorted(anchors + meals, key=lambda m: m.start(), reverse=True):
        prep = re.search(r"\b(?:o|trong|vao|cua|tai) $", text[: hit.start()])
        raw = raw[: prep.start() if prep else hit.start()] + " " + raw[hit.end() :]
    raw = " ".join(raw.strip(" ,").split())
    text = fold(raw)
    suffix = re.search(r"(?: (?:giup (?:minh|toi|em)|cho (?:minh|toi|em)|nhe|nha|di))+$", text)
    if suffix:
        raw = raw[: suffix.start()]
        text = text[: suffix.start()]
    verb = re.match(
        r"(?:(?:ban |hay |vui long |chi ))?(?:thay|doi)(?: giup (?:minh|toi|em))? ", text
    )
    links = list(re.finditer(r" (?:bang|sang|thanh) ", text))
    if not verb or len(links) != 1:
        return None
    before = raw[verb.end() : links[0].start()].strip()
    after = raw[links[0].end() :].strip()
    marker = re.match(r"(?:mon |bai (?:tap )?)", fold(before))
    if marker:
        if bool(meals) != marker.group().startswith("mon "):
            return None
        before = before[marker.end() :]
    elif not meals and not session:
        return None
    prefix = re.match(r"mon " if meals else r"bai (?:tap )?", fold(after))
    if prefix:
        after = after[prefix.end() :]
    quantity = basis = None
    amount = re.fullmatch(
        r"([1-9]\d{0,3}) *(gam|g|ml) (.+)|(.+) ([1-9]\d{0,3}) *(gam|g|ml)", fold(after)
    )
    if amount:
        if not meals:
            return None
        quantity = int(amount[1] or amount[5])
        basis = "MILLILITRE" if (amount[2] or amount[6]) == "ml" else "GRAM"
        after = after[slice(*amount.span(3 if amount[1] else 4))]
    if not _name(before) or not _name(after) or before.casefold() == after.casefold():
        return None
    return {
        "kind": "REPLACE_FOOD" if meals else "REPLACE_EXERCISE",
        "date": day,
        "source": before,
        "replacement": after,
        "slot": _SLOT[meals[0][1]] if meals else None,
        "quantity": quantity,
        "basis": basis,
    }
