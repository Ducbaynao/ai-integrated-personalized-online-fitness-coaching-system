"""Calendar and preference evidence for V6. No authority, persistence or provider access.

Return only an utterance-local patch. User confirmation and medical declarations can
never come from model facts. Missing inputs remain absent, including on retries.
"""

from __future__ import annotations

import os
import re
import unicodedata
from datetime import date, timedelta

from app.agent_v2.draft import fold

_DAY = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
_WEEKDAY = re.compile(r"\b(?:thu (hai|ba|tu|nam|sau|bay|[2-7])|chu nhat|cn|t([2-7]))\b")
_WORDS = {
    "mot": 1,
    "hai": 2,
    "ba": 3,
    "tu": 4,
    "bon": 4,
    "nam": 5,
    "lam": 5,
    "sau": 6,
    "bay": 7,
    "tam": 8,
    "chin": 9,
}
_NUM = r"(?<![\w/.,:+-])(\d+|muoi(?: (?:mot|hai|ba|bon|lam|sau|bay|tam|chin))?|mot|hai|ba|bon|nam|sau|bay|tam|chin)"
_NEG = re.compile(
    r"\b(?:khong|ko|k|chua|dung|thieu|tranh)(?: (?:muon|can|phai|co|dung|tap|bi|the|an|o)){0,3} $"
)
_DAYS = "Bạn muốn kế hoạch kéo dài bao nhiêu ngày (1–90)?"
_DATE = "Bạn muốn bắt đầu vào ngày nào? Hãy ghi ngày/tháng/năm nhé."
_FREQ = "Bạn muốn tập mấy buổi mỗi tuần (1–7)?"
_MIN = "Bạn muốn tập bao nhiêu phút mỗi buổi (15–180)?"
_TIME = "Bạn muốn tập lúc mấy giờ? Hãy ghi một giờ cụ thể theo giờ 24 tiếng."
_EQUIP = "Bạn muốn tập tay không hay dùng những dụng cụ nào?"
_ALLERGY = "Bạn dị ứng với thực phẩm nào, hay chỉ muốn tránh món đó?"
_LIMITS = "Bạn có chấn thương hay hạn chế vận động nào cần lưu ý không?"

_GOALS = {
    "Tăng cơ": r"tang co|len co|phat trien co bap|tang khoi co|muscle gain",
    "Giảm cân": r"giam can|xuong can|giam ky|weight loss",
    "Giảm mỡ": r"giam mo|giam beo",
    "Siết cơ": "siet co",
    "Giữ cơ": "giu co",
    "Tăng cân": "tang can",
    "Giữ cân": r"giu can|giu dang|duy tri(?: can nang| voc dang)?",
    "Ăn cân bằng": r"(?:an )?can bang|balanced diet",
    "Tăng sức bền": r"(?:tang|cai thien|ren) suc ben|endurance",
    "Ăn lành mạnh": "an lanh manh|an healthy|eat clean",
    "Giàu đạm": r"(?:giau|nhieu) (?:protein|dam)",
    "Nhiều chất xơ": r"(?:giau|nhieu) chat xo",
}

_EQUIPMENT = {
    "DUMBBELL": r"ta tay|dumbbells?",
    "BARBELL": r"ta thanh|thanh don|barbells?",
    "BENCH": r"ghe tap|ghe day ta|bench",
    "CABLE_MACHINE": r"may cap|cap keo|cable machine",
    "RESISTANCE_BAND": r"day (?:khang luc|chun|thun)|resistance bands?",
    "MACHINE": r"may tap|machine",
}

_FOOD = {
    "thit heo": "pork",
    "thit lon": "pork",
    "thit bo": "beef",
    "thit ga": "chicken",
    "dau phong": "peanut",
    "lac": "peanut",
    "hai san": "seafood",
    "tom": "shrimp",
    "sua": "milk",
    "trung": "egg",
    "ca": "fish",
}


def _number(value: str) -> int:
    if value.isdigit():
        return int(value) if len(value) <= 4 else 10000
    if value.startswith("muoi"):
        return 10 + _WORDS.get(value[5:], 0)
    return _WORDS[value]


def _unique(values):
    return list(dict.fromkeys(values))


def _remove(text: str, match: re.Match) -> str:
    return text[: match.start()] + " " * (match.end() - match.start()) + text[match.end() :]


def _bounded(values: list[int], low: int, high: int, errors: list[str], question: str):
    if not values:
        return None
    if len(set(values)) != 1 or not low <= values[0] <= high:
        errors.append(question)
        return None
    return values[0]


def _calendar(text, today, missing, pending_days, slots, errors):
    """Consume quantities and recurring constraints before looking for date anchors."""
    rest = re.sub(r"\b(?:1[.,]5 *(?:tieng|gio|h)|(?:mot|1) (?:tieng|gio) ruoi)\b", "90 phut", text)
    rest = re.sub(r"\b(?:ba phan tu|3/4) tieng\b", "45 phut", rest)
    rest = re.sub(r"\b(?:nua|1/2) (?:tieng|gio)\b", "30 phut", rest)
    rest = re.sub(r"\b(?:mot|1) tieng\b", "60 phut", rest)
    rest = re.sub(r"\b(?:hai|2) tieng\b", "120 phut", rest)
    rest = re.sub(r"\b(?:ko|k|khong) phai [^,;]{1,40}?(?: ma la |, *)", " ", rest)
    rest = re.sub(r"\b(?:phut|p|min) (?:mot|1) buoi\b", "phut", rest)
    rest = re.sub(
        r"\b(?:ngay|buoi(?: tap)?|tuan|giao an|thuc don) thu (?:hai|ba|tu|nam|sau|bay|[2-7])\b(?! tuan)",
        " ",
        rest,
    )
    if re.search(r"\b\d+\s*(?:-|–|hoac|den)\s*\d+\s*(?:ngay|tuan|buoi|phut)\b", rest):
        errors.append("Bạn chọn một thời lượng và số buổi cụ thể để mình lập kế hoạch nhé.")
    bare = re.fullmatch(_NUM + r"(?: nhe| nha| a)?[.!]*", rest)
    freq = []
    minutes = []
    durations = []
    if bare:
        value = _number(bare[1])
        if "DURATION" in missing:
            durations.append(value)
        elif "preferredDaysPerWeek" in missing and (
            value <= 7 or "preferredSessionMinutes" not in missing
        ):
            freq.append(value)
        elif "preferredSessionMinutes" in missing:
            minutes.append(value)

    frequency = (
        _NUM + r"\s*(?:(?:buoi|lan)(?:\s*(?:moi|mot|/)\s*tuan)?|ngay\s*(?:moi|mot|/)\s*tuan)\b"
    )
    for m in re.finditer(frequency, rest):
        if not _NEG.search(rest[: m.start()]):
            freq.append(_number(m[1]))
        rest = _remove(rest, m)
    if (
        not freq
        and re.search(r"\btap (?:du |lien tuc )?(?:moi ngay|hang ngay|ca tuan)\b", rest)
        and not re.search(r"\b(?:khong|k|ko|chua) (?:muon |the )?tap\b", rest)
    ):
        freq.append(7)
    for m in re.finditer(_NUM + r"(?:(?<=\d) *| +)(?:phut|min|p)\b", rest):
        if not _NEG.search(rest[: m.start()]):
            minutes.append(_number(m[1]))
        rest = _remove(rest, m)
    for values, key, low, high, question in (
        (freq, "preferredDaysPerWeek", 1, 7, _FREQ),
        (minutes, "preferredSessionMinutes", 15, 180, _MIN),
    ):
        result = _bounded(values, low, high, errors, question)
        if result:
            slots[key] = result
    times = []
    for m in re.finditer(
        r"(?<![\d/:])(\d{1,2}) *(?:gio|h|:)(?: *(\d{1,2}))? *(sang|trua|chieu|toi)?\b", rest
    ):
        prefix = rest[: m.start()]
        if not _NEG.search(prefix) and not re.search(
            r"\b(?:bua(?: sang| trua| toi)?|an(?: sang| trua| toi)?)(?: luc| vao)? $", prefix
        ):
            hour = int(m[1])
            minute = int(m[2] or "0")
            if m[3] in ("trua", "chieu", "toi") and hour < 12:
                hour += 12
            if hour > 23 or minute > 59:
                errors.append(_TIME)
            else:
                times.append(f"{hour:02}:{minute:02}")
        rest = _remove(rest, m)
    if len(set(times)) == 1:
        slots["preferredTime"] = times[0]
    elif times:
        errors.append(_TIME)
    if re.search(
        r"\b(?:ranh|co the tap|tap duoc|sap xep duoc) (?:ca tuan|moi ngay|tat ca cac ngay)\b", rest
    ) and not re.search(r"\b(?:khong|k|ko|chua) (?:ranh|co the tap|tap duoc|sap xep duoc)", rest):
        slots["availableAllWeek"] = True
    starts = []
    monday = today - timedelta(days=today.weekday())
    rest = re.sub(
        r"\b(tru|nghi|ban|khong tap) (?:ngay )?cuoi tuan\b", r"\1 thu bay va chu nhat", rest
    )
    previous = 0
    excluding = False
    for m in _WEEKDAY.finditer(rest):
        day = _number(m[1] or m[2]) - 2 if m[1] or m[2] else 6
        prefix = rest[: m.start()]
        week = re.match(r" tuan (sau|toi|nay)\b", rest[m.end() :])
        if (
            week
            or re.search(r"\b(?:bat dau|ke tu|tu)(?: ngay)? $", prefix)
            or ("START" in missing and m[0] == rest.strip("!. "))
        ):
            if week:
                starts.append(monday + timedelta(days=day + (0 if week[1] == "nay" else 7)))
                rest = rest[: m.end()] + " " * len(week[0]) + rest[m.end() + len(week[0]) :]
            else:
                starts.append(today + timedelta(days=(day - today.weekday()) % 7))
        else:
            link = rest[previous : m.start()]
            if not re.fullmatch(r"(?:[, /&]|va|voi|hoac)*", link):
                excluding = bool(
                    re.search(
                        r"\b(?:tru|tranh|nghi|ban|khong (?:the )?(?:tap|ranh)|ko tap|k tap)\b[^,;.]*$",
                        link,
                    )
                )
            key = "unavailableWeekdays" if excluding else "preferredWeekdays"
            entries = slots.setdefault(key, [])
            if _DAY[day] not in entries:
                entries.append(_DAY[day])
        previous = m.end()
        rest = _remove(rest, m)
    if set(slots.get("preferredWeekdays", [])) & set(slots.get("unavailableWeekdays", [])):
        errors.append("Bạn muốn tập những thứ nào và nghỉ những thứ nào trong tuần?")
    for m in re.finditer(_NUM + r" *(ngay|tuan|thang)\b", rest):
        if not _NEG.search(rest[: m.start()]):
            if m[2] == "thang":
                errors.append("Bạn muốn tính từ ngày nào đến ngày nào?")
            else:
                durations.append(_number(m[1]) * (7 if m[2] == "tuan" else 1))
        rest = _remove(rest, m)
    calendar_dates = []
    for m in re.finditer(
        r"(?<![\d/])(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{4})?)(?![\d/])", rest
    ):
        try:
            if "/" in m[0]:
                d, month, *year = map(int, m[0].split("/"))
                y = year[0] if year else today.year
                if not year and calendar_dates and month < calendar_dates[0].month:
                    y = calendar_dates[0].year + 1
                calendar_dates.append(date(y, month, d))
            else:
                calendar_dates.append(date.fromisoformat(m[0]))
        except ValueError:
            errors.append(_DATE)
    if calendar_dates:
        starts.append(calendar_dates[0])
        if len(calendar_dates) == 2 and re.search(r"\b(?:den|toi|het)\b| - ", rest):
            durations.append((calendar_dates[1] - calendar_dates[0]).days + 1)
        elif len(calendar_dates) > 1:
            errors.append(_DATE)
    for m in re.finditer(r"\b(hom nay|ngay mai|mai|ngay kia|ngay mot)\b", rest):
        if not _NEG.search(rest[: m.start()]):
            starts.append(
                today + timedelta(days={"hom nay": 0, "ngay kia": 2, "ngay mot": 2}.get(m[0], 1))
            )
    week = re.search(r"\btuan (sau|toi|nay)\b", rest)
    if week:
        starts.append(monday + timedelta(days=7) if week[1] != "nay" else today)
        if not durations and not pending_days and "START" not in missing:
            durations.append(7 if week[1] != "nay" else 7 - today.weekday())
    if re.search(r"\b(?:cuoi tuan|nua thang|thang (?:nay|sau|toi))\b", rest):
        errors.append(_DATE)
    if len(set(starts)) > 1:
        errors.append(_DATE)
    return _bounded(durations, 1, 90, errors, _DAYS), starts[0].isoformat() if len(
        set(starts)
    ) == 1 else None


def _equipment(raw, text, slots, errors):
    if re.search(r"\b(?:o nha|tai nha|nha toi|can ho|chung cu)\b", text) and not re.search(
        r"\b(?:khong|ko|k) (?:tap )?o nha\b", text
    ):
        slots["trainingLocation"] = "HOME"
    elif re.search(r"\b(?:gym|phong tap|phong ta)\b", text) and not re.search(
        r"\b(?:khong|ko|k) (?:tap )?(?:o )?(?:phong )?gym\b", text
    ):
        slots["trainingLocation"] = "GYM"
    positive = []
    negative = []
    for code, pattern in _EQUIPMENT.items():
        for m in re.finditer(rf"\b(?:{pattern})\b", text):
            (negative if _NEG.search(text[: m.start()]) else positive).append(code)
    for m in re.finditer(r"\bta don\b", text):
        word = raw[m.start() : m.end()]
        if word == "ta don":
            errors.append("Bạn có tạ đơn hay tạ đòn?")
        else:
            code = "BARBELL" if "đòn" in word else "DUMBBELL"
            (negative if _NEG.search(text[: m.start()]) else positive).append(code)
    m = re.search(_NUM + r" (?:qua |chiec |cap |doi )?ta\b(?! don thanh)", text)
    if m and "đòn" not in raw[m.end() : m.end() + 5] and not _NEG.search(text[: m.start()]):
        count = _number(m[1]) * (2 if re.search(r"\b(?:doi|cap)\b", m[0]) else 1)
        if 1 <= count <= 100:
            positive.append("DUMBBELL")
            slots["dumbbellQuantity"] = count
            kg = re.findall(
                r"\bmoi (?:qua|chiec|ta)(?: nang)? *(\d{1,3}(?:[.,]\d{1,2})?) *kg\b", text
            )
            if len(kg) == 1 and "tong" not in text:
                weight = float(kg[0].replace(",", "."))
                if weight > 0:
                    slots["weightPerDumbbellKg"] = weight
    if re.search(r"\b(?:khong|ko|k) (?:co |dung )?ta\b(?! don| tay)", text):
        negative.append("DUMBBELL")
    if re.search(r"\b(?:gym (?:day du|du do|full)|du (?:dung cu|thiet bi) o gym)\b", text) and not (
        positive or negative or re.search(r"\b(?:khong|thieu|chi co)\b", text)
    ):
        positive = ["DUMBBELL", "BARBELL", "BENCH", "CABLE_MACHINE"]
    if negative:
        slots["excludedEquipment"] = _unique(negative)
    if positive:
        slots["equipment"] = _unique(positive)
    bodyweight = bool(
        re.search(
            r"\b(?:(?:khong|ko|k) (?:co |dung |can )?(?:dung cu|thiet bi)|tay khong|body ?weight|trong luong co the)\b",
            text,
        )
    )
    if re.search(r"\b(?:khong|ko|k) (?:muon )?(?:tap )?(?:tay khong|bodyweight)\b", text):
        bodyweight = False
    if bodyweight or (
        slots.get("trainingLocation") == "HOME" and not positive and "DUMBBELL" in negative
    ):
        slots.update(bodyweightOnly=True, allowBodyweight=True)
    if set(positive) & set(negative) or bodyweight and positive:
        errors.append(_EQUIP)


def _food_names(raw):
    values = []
    for term in re.split(r"[,;]|\s+(?:và|hoặc|va|hoac|với)\s+", raw):
        item = term.strip(" ,;.!").removesuffix(" nhé").removesuffix(" nha")
        if not item or len(item) > 80 or not re.fullmatch(r"[\w /'-]+", item):
            continue
        values.append(item)
        if alias := _FOOD.get(fold(item)):
            values.append(alias)
    return _unique(values)


def _safety(raw, text, missing, slots, errors):
    allergy_keys = {"allergies", "ASK_ALLERGY", "WF_UNKNOWN_ALLERGIES", "allergyStatus"}
    limit_keys = {"limitations", "limitationsStatus", "ASK_LIMITATIONS"}
    pending_allergy = bool(set(missing) & allergy_keys)
    pending_limits = bool(set(missing) & limit_keys)
    if re.fullmatch(
        r"(?:(?:da|minh|toi|em) )?(?:khong|ko|k|khum|hong)(?: co| bi)?(?: dau| gi| a| nha| nhe| het| ca| ban){0,3}[.!]*",
        text,
    ):
        if pending_allergy and pending_limits:
            errors.append("Bạn đang trả lời về dị ứng thực phẩm hay về hạn chế vận động?")
        elif pending_allergy and set(missing) <= allergy_keys:
            slots["noAllergiesReported"] = True
        elif pending_limits and set(missing) <= limit_keys:
            slots["noLimitations"] = True
        elif pending_allergy or pending_limits:
            errors.append(
                "Bạn đang trả lời về dị ứng thực phẩm hay điều khác?"
                if pending_allergy
                else "Bạn đang trả lời về hạn chế vận động hay điều khác?"
            )
        return
    if "?" in text or re.search(
        r"\b(?:khong chac|chua ro|khong ro|co le|khong biet|hinh nhu|gia su|neu)\b", text
    ):
        if "di ung" in text:
            errors.append(_ALLERGY)
        elif "chan thuong" in text or "dau goi" in text:
            errors.append(_LIMITS)
        return
    deny = r"\b(?:khong|ko|k|khum|hong) (?:co )?(?:bi )?"
    no_limits = re.search(
        deny
        + r"(?:han che(?: van dong)?|chan thuong)(?: gi| nao| ca| nhe| nha| het)*(?=\s*(?:$|[,;.!]|va |nhung |khong ))",
        text,
    )
    limitations = []
    for m in re.finditer(
        r"\b(?:dau|chan thuong|viem|bi han che) (?:khop )?(?:dau goi|goi|vai|lung|co tay|co chan|khuu tay|co|cot song|hong|chan|tay)(?: khi (?:squat|tap|chay))?\b",
        text,
    ):
        if not _NEG.search(text[: m.start()]):
            limitations.append(raw[m.start() : m.end()])
    if limitations:
        slots["limitations"] = _unique(limitations)
    elif no_limits:
        # General denials must not suppress an unfamiliar movement restriction.
        rest = text[: no_limits.start()] + " " + text[no_limits.end() :]
        if os.getenv("AI_AGENT_V19_ENABLED", "").lower() == "true":
            # After accent folding, "bắt đầu" collides with the pain marker "đau".
            # Only mask an explicit calendar introduction, never actual symptoms.
            rest = re.sub(r"\bbat dau (?=(?:tu |vao )?(?:ngay |hom nay|mai|tuan |\d{1,2}/))", "", rest)
        if re.search(
            r"\b(?:thoat vi|dia dem|dau nhuc|dau (?![,;])|viem|gay xuong|bong gan|chan thuong|benh|phau thuat|mo khop|han che van dong|khong (?:the |duoc )?(?:tap|chay|nhay|squat)|bac si)\b",
            rest,
        ):
            errors.append(_LIMITS)
        else:
            slots["noLimitations"] = True
    elif re.search(r"\b(?:chan thuong|han che van dong)\b", text):
        errors.append(_LIMITS)
    if "khong an duoc" in text:
        errors.append(_ALLERGY)
    # Match polite suffixes in the original spelling. Folding "đậu" or "dầu"
    # to "dau" could turn a single food into a blanket safety clearance.
    allergy_text = fold(re.sub(r" (?:ạ|đâu)(?=[.!]*$)", "", raw))
    no_allergy = re.search(
        deny
        + r"di ung(?: thuc pham| voi gi| voi mon nao| nao| gi| nhe| nha| het)*(?=\s*(?:[,;.!]|$|va |nhung |khong ))|\bno (?:food )?allergies\b",
        allergy_text,
    )
    allergies = []
    restrictions = []
    if pending_allergy and set(missing) <= allergy_keys and text.strip("!.") in _FOOD:
        allergies = _food_names(raw)
    for m in re.finditer(
        r"\b(di ung(?: voi)?|allergic to|khong thich an|khong thich|khong an|ko an|k an|kieng|tranh an|khong dung)\b",
        text,
    ):
        allergy = m[1].startswith(("di ung", "allergic"))
        if (
            _NEG.search(text[: m.start()])
            or no_allergy
            and no_allergy.start() <= m.start() < no_allergy.end()
        ):
            continue
        if m[1] == "khong dung" and not re.match(
            r" (?:sua|trung|lac|dau phong|hai san|thit)\b", text[m.end() :]
        ):
            continue
        end = re.search(
            r"[.;!]|(?:^|[, ])(?:va |nhung )?(?:khong|ko|kieng|di ung|tap|o nha|uu tien|toi|minh|hay|chi|muc tieu|tang co|giam can|co ta|dau goi|\d+ (?:ngay|tuan|buoi|phut))\b",
            text[m.end() :],
        )
        value = raw[m.end() : m.end() + end.start() if end else None]
        if allergy:
            if os.getenv("AI_AGENT_V17_ENABLED","").lower()=="true":
                boundary = re.search(r"\bnen (?:can|nho|hay|xin|muon|ban|toi|minh)\b",fold(value))
                if boundary:
                    value = value.strip()[:boundary.start()]
        foods = _food_names(value)
        if allergy:
            allergies.extend(foods)
            if not foods:
                errors.append(_ALLERGY)
        elif m[1] != "khong an" or not fold(value).startswith("duoc"):
            restrictions.extend(foods)
    if allergies:
        slots["allergies"] = _unique(allergies)
        if no_allergy:
            errors.append(_ALLERGY)
    elif no_allergy:
        # An exception, intolerance or specific negative answer is not blanket clearance.
        if re.search(
            r"\b(?:tru|ngoai tru|ngoai|khong an duoc|khong dung nap|except|di ung voi)\b", text
        ):
            errors.append(_ALLERGY)
        else:
            slots["noAllergiesReported"] = True
    if restrictions:
        slots["foodRestrictions"] = _unique(restrictions)


def _diet(raw, text, slots, errors):
    preferences = []
    if re.fullmatch(
        r"(?:khong co muc tieu(?: cu the)?|an binh thuong|khong yeu cau|tuy ban)[.!]*", text
    ):
        preferences.append("Không có mục tiêu cụ thể")
    # Resolve corrections before selecting a current goal. In particular a
    # negated alternative must not become the new preference by being last.
    mentions = sorted(
        (m.start(), m.end(), label)
        for label, pattern in _GOALS.items()
        for m in re.finditer(rf"\b(?:{pattern})\b", text)
    )
    goals = []
    cursor = 0
    for start, end, label in mentions:
        link = text[cursor:start]
        if cursor and re.search(r"\b(?:hay|hoac)\b", link):
            errors.append("Bạn muốn ưu tiên mục tiêu nào cho kế hoạch này?")
            return
        if re.search(
            r"\b(?:bay gio|hien tai|gio (?:thi |toi |minh )?(?:muon|can)|thay vao do|ma la|doi sang|chuyen sang)\b",
            link,
        ):
            goals.clear()
        if not _NEG.search(link) and not re.search(r"\b(?:truoc day|da tung|hoi truoc)\b", link):
            goals.append(label)
        cursor = end
    preferences.extend(goals)
    if goals:
        training = [g for g in goals if g in ("Tăng cơ", "Giảm cân", "Giảm mỡ", "Giữ cân")]
        if training and training[-1] != "Giữ cân":
            slots["temporaryGoal"] = "MUSCLE_GAIN" if training[-1] == "Tăng cơ" else "WEIGHT_LOSS"
    for clause in re.split(r"[,;.!?]", raw):
        note = clause.strip()
        if 0 < len(note) <= 80 and re.search(
            r"\b(?:chi an|thich an|uu tien|an chay|han che an|it dau|it duong|it mo|\d{3,5} *(?:kcal|calo|calories))\b",
            fold(note),
        ):
            preferences.append(note)
    if preferences:
        slots["dietaryPreferences"] = _unique(preferences)


def extract_slots(
    message: str,
    today: date,
    missing: list[str],
    facts: list[dict],
    pending_days: int | None = None,
) -> dict:
    """Ground local facts and detect clarification needs without mutating prior state."""
    raw = " ".join(unicodedata.normalize("NFC", message).lower().split())
    text = fold(raw)
    if len(text) != len(raw):
        return {
            "durationDays": None,
            "startDate": None,
            "slots": {},
            "question": "Bạn diễn đạt lại yêu cầu giúp mình nhé.",
        }
    slots = {}
    errors = []
    days, start = _calendar(text, today, missing, pending_days, slots, errors)
    _equipment(raw, text, slots, errors)
    _safety(raw, text, missing, slots, errors)
    _diet(raw, text, slots, errors)
    # Only bounded providers' verbatim facts are eligible, never a health declaration.
    for fact in facts:
        if not isinstance(fact, dict):
            continue
        field, value, quote = (fact.get(k) for k in ("field", "value", "quote"))
        if not all(isinstance(v, str) and v for v in (field, value, quote)) or quote not in message:
            continue
        before = fold(message.partition(quote)[0])
        if _NEG.search(before + " ") or re.search(
            r"\b(?:khong|ko|k|tranh|chua|dung)\b", fold(quote)
        ):
            continue
        if (
            field == "food"
            and value == "PREFERENCE"
            and len(quote) <= 80
            and re.search(r"\b(?:an|thit|rau|mon|bua|com|sua|trung)\b", fold(quote))
        ):
            notes = slots.setdefault("dietaryPreferences", [])
            if quote not in notes:
                notes.append(quote)
        elif (
            field == "venue"
            and value in ("GYM", "HOME")
            and re.search(
                r"\b(?:gym|phong tap|phong ta|the hinh)\b"
                if value == "GYM"
                else r"\b(?:nha|home|can ho|chung cu)\b",
                fold(quote),
            )
        ):
            slots.setdefault("trainingLocation", value)
    return {
        "durationDays": days,
        "startDate": start,
        "slots": slots,
        "question": errors[0] if errors else None,
    }
