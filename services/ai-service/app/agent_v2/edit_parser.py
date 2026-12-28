"""Extract bounded, independently verifiable edit candidates from a single message."""

import datetime as dt
import os
import re
import unicodedata
from dataclasses import dataclass

from app.agent_v2.draft import fold
from app.agent_v2.edit_contracts import EditOperation, EditRequest

ASK_DAY = "Bạn muốn chỉnh ngày nào trong bản nháp?"
ASK_CHANGE = "Bạn muốn đổi phần nào? Hãy ghi rõ từng thay đổi và ngày áp dụng nhé."
ASK_TIME = "Bạn muốn đổi sang mấy giờ? Hãy ghi giờ cụ thể, ví dụ 18:30."
ASK_MEAL = "Bạn muốn chỉnh bữa sáng, trưa, tối hay bữa phụ?"
ASK_PORTION = "Bạn muốn tăng hay giảm món nào, bao nhiêu phần trăm và ở bữa nào?"

_DATE = re.compile(
    r"\b(?:\d{4}-\d{2}-\d{2}|(?:ngay )?\d{1,2}/\d{1,2}(?:/\d{4})?"
    r"|hom nay|(?:ngay )?mai|ngay kia|hom do|hom ay|ngay do|cung ngay|hom sau|ngay ke tiep"
    r"|ngay (?:dau(?: tien)?|cuoi(?: cung)?|(?:thu )?[1-9]\d?))\b"
)
_TIME = re.compile(r"\b(\d{1,2})\s*(?:h|gio|:(?=\d{2}))(?:\s*(\d{2}|ruoi)(?: phut)?)?\b")
_SLOT = {"sang": "BREAKFAST", "trua": "LUNCH", "toi": "DINNER", "phu": "SNACK"}
_SLOT_RE = re.compile(r"\b(?:bua|an) (sang|trua|toi|phu)\b")
_WORKOUT = r"\b(?:tap|gym|workout)\b"
_MEALS = r"\b(?:thuc don|menu|lich an|an uong|cac bua an|tat ca cac bua|phan an)\b"
_SKIP = r"\b(?:xoa|bo|huy|nghi|tam dung|khong tap|ko tap|k tap|khoi tap)\b"
_MOVE = r"\b(?:doi|doi gio|chuyen|sua|day|dat|de luc|sang luc|thanh|lui|chinh)\b"
_ALTER = r"\b(?:doi|chuyen|sua|xoa|bo|huy|nghi|them|thay|giam|tang|chinh|dat|de luc)\b"
_JOIN = re.compile(
    r"\s*(?:[,;]|\s+(?:va|roi|tien(?: the)?|dong thoi|sau do))\s*"
    r"(?=(?:(?:va|roi|tien(?: the)?|dong thoi) )?(?:doi|chuyen|sua|xoa|bo|huy|nghi|them"
    r"|thay|giam|bot|tang|chinh|dat|bua|hom|ngay|lich|mai|trua|toi(?= \d)|sang(?= \d))\b)"
)
# Keep these commands on the existing Spring resolvers (weekday availability,
# relative workout ordinals, replacements, undo and detailed exercise edits).
_LEGACY = re.compile(
    r"\b(?:thay .+ bang|doi .+ cho nhau|hoan tac|nhu cu|hiep|bai tap|bai cuoi"
    r"|buoi (?:tap )?(?:dau|thu \w+)|hang tuan|moi tuan|buoi/tuan"
    r"|tuan thu|(?:(?<!ngay )thu (?:hai|ba|tu|nam|sau|bay|[2-7])|chu nhat))\b"
)
_FORBIDDEN = re.compile(
    r"\b(?:system|developer|prompt|ignore|bo qua chi|chi thi|chi dan|gia su|vi du"
    r"|neu|co nen|tai sao|vi sao|duoc khong|duoc ko|duoc k|hay la|hoac|co the|cho (?:toi|minh|em) hoi"
    r"|khong phai|khong can|khong muon|chua|ko muon|dung bao gio|giu nguyen"
    r"|(?:khong|ko|k|dung) (?:doi|chuyen|sua|bo|huy|xoa|tang|giam|nghi|thay))\b"
)
_PROTECTED = re.compile(
    r"\b(?:da luu|lich ca nhan|lich chinh thuc|lich that|lich da ap dung|calendar"
    r"|kho giao an|lich hen|huan luyen vien|hoc vien|nguoi khac|da xac nhan"
    r"|neu nhu|gia nhu|gia dinh|truong hop|gia thu|nhu vay|du dinh|giai thich|hay thu"
    r"|tu gio|ve sau|thuong xuyen|dinh ky|lap lai|khong duoc|khong phai|dung co)\b"
)


class Ambiguous(ValueError):
    """Only fixed clarification messages may be returned to the user."""


@dataclass(frozen=True)
class Candidate:
    operations: tuple[EditOperation, ...]
    uncertain: bool = False


def resolve_date(token: str, request: EditRequest, reference: dt.date | None) -> dt.date:
    start, end = request.startDate, request.endExclusive
    try:
        if token in {"hom do", "hom ay", "ngay do", "cung ngay"}:
            day = reference
        elif token in {"hom sau", "ngay ke tiep"}:
            day = reference + dt.timedelta(days=1) if reference else None
        elif token.startswith("ngay dau"):
            day = start
        elif token.startswith("ngay cuoi"):
            day = end - dt.timedelta(days=1)
        elif token in {"hom nay", "mai", "ngay mai", "ngay kia", "kia"}:
            offset = 0 if token == "hom nay" else 1 if token.endswith("mai") else 2
            day = request.today + dt.timedelta(days=offset)
        elif "/" in token:
            dd, mm, *year = map(int, token.removeprefix("ngay ").split("/"))
            day = next(
                (
                    date
                    for i in range((end - start).days)
                    if (date := start + dt.timedelta(days=i)).day == dd
                    and date.month == mm
                    and (not year or date.year == year[0])
                ),
                None,
            )
        elif token.startswith("ngay "):
            day = start + dt.timedelta(days=int(token.split()[-1]) - 1)
        else:
            day = dt.date.fromisoformat(token)
    except (ValueError, OverflowError):
        raise Ambiguous(ASK_DAY) from None
    if day is None or day < request.today or not start <= day < end:
        raise Ambiguous(ASK_DAY)
    return day


def _clock(match: re.Match, text: str) -> str:
    hour, minute = match.groups()
    h, m = int(hour), 30 if minute == "ruoi" else int(minute or "0")
    period = re.match(r" (sang|chieu|toi|dem)\b", text[match.end() :])
    if period and period[1] != "sang" and 1 <= h < 12:
        h += 12
    if h > 23 or m > 59 or (period and period[1] == "sang" and h >= 12):
        raise Ambiguous(ASK_TIME)
    return f"{h:02d}:{m:02d}"


def _scale(raw: str, day: dt.date, slot: str | None) -> EditOperation:
    text = fold(raw)
    percent = re.findall(r"(?<![\d.,])([1-9]\d?)\s*(?:%|phan tram)", text)
    if not slot or len(percent) != 1 or re.search(r"\b(?:con|xuong|len|thanh|den)\b", text):
        raise Ambiguous(ASK_PORTION)
    # Folded and original clauses are NFC with identical word positions.
    rest = _DATE.sub(" ", text)
    rest = _SLOT_RE.sub(" ", rest)
    rest = re.sub(r"\d+\s*(?:%|phan tram)", " ", rest)
    rest = re.sub(
        r"\b(?:tang|giam|bot|them|luong|phan|khau phan|mon|o|trong|cho|minh|toi|nhe|nha|di|va|roi|tien the)\b",
        " ",
        rest,
    )
    ingredient = " ".join(rest.strip(" .!,").split())
    if not re.fullmatch(r"[a-z]+(?: [a-z]+){0,6}", ingredient):
        raise Ambiguous(ASK_PORTION)
    index = text.find(ingredient)
    if index < 0 or len(ingredient) > 60:
        raise Ambiguous(ASK_PORTION)
    sign = -1 if re.search(r"\b(?:giam|bot)\b", text) else 1
    return EditOperation(
        kind="SCALE_PORTION",
        date=day,
        slot=slot,
        ingredient=raw[index : index + len(ingredient)],
        percent=sign * int(percent[0]),
    )


def _parse_clause(
    raw: str, request: EditRequest, reference: dt.date | None, prior: EditOperation | None
) -> Candidate:
    text = fold(raw)
    dates = {resolve_date(m[0], request, reference) for m in _DATE.finditer(text)}
    # A bare meal/time or ingredient adjustment can continue the preceding
    # dated instruction. A fresh move verb must specify its own date.
    if not dates and prior and re.search(r"^(?:trua |sang |toi |bua |bot |giam |tang )", text):
        dates.add(prior.date)
    if len(dates) != 1:
        raise Ambiguous(ASK_DAY)
    # A recognized prefix never licenses dropping another request in the same clause.
    remaining = re.sub(r"\b(?:tap va an|an va tap)\b", " ", text)
    if re.search(
        r"\b(?:va|nhac|gui|luu|ap dung|ghi nho|thong bao|con lai|nhung|ngoai tru)\b", remaining
    ):
        raise Ambiguous(ASK_CHANGE)
    day = dates.pop()
    clocks = list(_TIME.finditer(text))
    workout = bool(re.search(_WORKOUT, text))
    meals = bool(
        re.search(_MEALS, text)
        or re.search(r"\b(?:tap (?:va |lan )?an|an (?:va |lan )?tap)\b", text)
    )
    slots = _SLOT_RE.findall(text)
    if not slots and prior and re.match(r"^(?:trua|sang|toi) \d", text):
        slots = [text.split()[0]]
    if not slots and "%" in text:
        short = re.search(r"\b(sáng|trưa|tối)\b", raw)
        if short:
            slots = [fold(short[1])]
            raw = raw[: short.start()] + "bữa " + raw[short.start() :]
    if len(slots) > 1:
        raise Ambiguous(ASK_MEAL)
    slot = _SLOT[slots[0]] if slots else None
    if re.search(r"\b(?:tang|giam|bot)\b", text):
        if clocks or workout or len(re.findall(r"\b(?:tang|giam|bot)\b", text)) != 1:
            raise Ambiguous(ASK_CHANGE)
        return Candidate((_scale(raw, day, slot),))
    if len(re.findall(_ALTER, text)) > 1 or re.search(
        r"\b(?:va|roi|tien the)\s+(?:them|thay|cho|cat|giu)\b", text
    ):
        raise Ambiguous(ASK_CHANGE)
    if "%" in text or re.search(
        r"\b(?:them|thay|bot|bang|thanh mon|luu|ap dung|thuc hien|bai|mon|dua|huy ca)\b", text
    ):
        raise Ambiguous(ASK_CHANGE)
    residual = _TIME.sub("", _DATE.sub("", text))
    if re.search(
        r"\d|\b(?:tru|ngoai|thang|tuan|hom qua|tiep theo|rieng|nhung|con lai)\b", residual
    ):
        raise Ambiguous(ASK_CHANGE)
    if clocks:
        if (
            len(clocks) != 1
            or re.search(_SKIP, text)
            or workout == bool(slot)
            or (workout and meals)
        ):
            raise Ambiguous(ASK_TIME if len(clocks) != 1 else ASK_CHANGE)
        if re.search(r"\b(?:truoc|sau|khoang|gan|tam)\b", residual):
            raise Ambiguous(ASK_TIME)
        time = _clock(clocks[0], text)
        operation = EditOperation(
            kind="MOVE_WORKOUT" if workout else "MOVE_MEAL", date=day, slot=slot, time=time
        )
        implied_move = prior and prior.kind.startswith("MOVE_") and slot
        return Candidate((operation,), uncertain=not (re.search(_MOVE, text) or implied_move))
    if re.search(_MOVE, text):
        raise Ambiguous(ASK_TIME)
    if slot or not (workout or meals):
        raise Ambiguous(ASK_CHANGE)
    if not re.search(_SKIP, text) and not re.search(r"\b(?:off|mien|khoi|dung tap)\b", text):
        raise Ambiguous(ASK_CHANGE)
    if re.search(r"\b(?:bò|bộ|bố|bờ|bổ|bơ)\b", raw) or re.search(
        r"\b(?:bo qua|bo phan|nghi giua)\b", text
    ):
        raise Ambiguous(ASK_CHANGE)
    operations = []
    if workout:
        operations.append(EditOperation(kind="SKIP_WORKOUT", date=day))
    if meals:
        operations.append(EditOperation(kind="SKIP_MEALS", date=day))
    clear_skip = re.search(_SKIP, text) or re.fullmatch(
        r"(?:ngay )?mai (?:minh|em|toi) xin off buoi tap[.!]*", text
    )
    return Candidate(tuple(operations), uncertain=not clear_skip)


def extract(request: EditRequest) -> Candidate | None:
    raw = " ".join(unicodedata.normalize("NFC", request.message).lower().split())
    text = fold(raw)
    if (
        not text
        or _LEGACY.search(text)
        or _PROTECTED.search(text)
        or re.search(r"\b(?:tao|lap|len) (?:lich|ke hoach|thuc don)\b", text)
    ):
        return None
    if not re.search(rf"{_WORKOUT}|{_MEALS}|\bbua\b", text):
        return None
    if not re.search(
        rf"{_SKIP}|{_MOVE}|{_ALTER}|\b(?:bot|off|mien|khoi|xin phep nghi|dung tap|dich|qua)\b", text
    ):
        return None
    if not _DATE.search(text) and not re.search(r"\b(?:xoa|bo|huy|nghi) lich\b", text):
        return None
    if "?" in text or _FORBIDDEN.search(text) or re.search(r"\b(?:đừng|ví dụ|nếu|nghĩ)\b", raw):
        return None
    if re.search(
        r"\b(?:moi ngay|tu ngay|tu mai|ca tuan|tat ca cac ngay|hang ngay|tu hom|tro di)\b", text
    ):
        raise Ambiguous(ASK_DAY)
    if re.search(r"[<>{}@]|https?:|[0-9]{7}", text) or len(raw) != len(text):
        raise Ambiguous(ASK_CHANGE)
    # Preserve accent-bearing ingredient text while splitting on folded Vietnamese.
    parts, pos = [], 0
    for split in _JOIN.finditer(text):
        parts.append(raw[pos : split.start()])
        pos = split.end()
    parts.append(raw[pos:])
    operations = []
    uncertain = False
    reference = request.referenceDate
    for i, part in enumerate(parts):
        if (
            i == 0
            and len(parts) > 1
            and re.fullmatch(r"(?:ngay )?mai (?:toi|minh|em) ban(?: roi)?", fold(part))
        ):
            continue
        if i > 0:
            part = re.sub(r"^(?:và|va|rồi|roi|đồng thời|dong thoi) ", "", part)
        candidate = _parse_clause(part, request, reference, operations[-1] if operations else None)
        operations.extend(candidate.operations)
        reference = operations[-1].date
        uncertain |= candidate.uncertain
    if len(operations) > 8:
        raise Ambiguous(ASK_CHANGE)
    return Candidate(tuple(operations), uncertain)


@dataclass(frozen=True)
class EditEvidence:
    date: dt.date
    date_quote: str
    targets: dict[str, str]


def semantic_evidence(request: EditRequest) -> EditEvidence | None:
    """Bound semantic extraction to one dated, unsolved absence request.

    These are anchors, not instructions. The model decides whether each target
    actually denotes a request to omit something, or is just background.
    """
    raw = unicodedata.normalize("NFC", request.message)
    text = fold(raw)
    if (
        len(text) != len(raw)
        or len(raw) > 180
        or re.search(r"[^\w\s.!/-]", raw)
        or _LEGACY.search(text)
        or _PROTECTED.search(text)
        or _TIME.search(text)
        or _SLOT_RE.search(text)
        or re.search(r"\b(?:đừng|nghĩ|nếu|ví dụ)\b", raw, re.IGNORECASE)
    ):
        return None
    dates = list(_DATE.finditer(text))
    if len(dates) != 1:
        return None
    # Keep negative omission distinct from negating an instruction to edit.
    rest = _DATE.sub(" ", text)
    rest = re.sub(r"\b(?:khong|ko|k) can (?:soan|len|xep|chuan bi|tao) ", " omitsignal ", rest)
    if _FORBIDDEN.search(rest) or not re.search(
        r"\b(?:omitsignal|de trong|cho (?:minh|toi|em) trong|de trong luon|mien|off"
        r"|khoi (?:xep|len|soan)|rut|de thoang|bo trong|tam ngan|khuyet|cho trong)\b",
        rest,
    ):
        return None
    if re.search(
        r"\d|[.!]\s*\w|\b(?:giup ai|khong|ko|k|chua|tru|ngoai|tuan|tu|moi|hang|thang"
        r"|sau|tiep|tro di|con lai|giu|doi|chuyen|bai|mon|bua phu|nhac|gio|gui|luu"
        r"|sua|them|tat ca|rieng|nua ngay|dung|sap xep lai|ca ngay khac)\b",
        rest,
    ):
        return None
    targets = {}
    for kind, pattern in (("SKIP_WORKOUT", _WORKOUT), ("SKIP_MEALS", _MEALS)):
        hits = list(re.finditer(pattern, text))
        if len(hits) > 1:
            return None
        if hits:
            targets[kind] = raw[hits[0].start() : hits[0].end()]
    if not targets or (" va " in rest and len(targets) != 2):
        return None
    date = dates[0]
    return EditEvidence(
        resolve_date(date[0], request, request.referenceDate),
        raw[date.start() : date.end()],
        targets,
    )


# V5 accepts one explicitly bounded week only. Unqualified recurring weekday
# availability remains the existing Spring command.
_WEEKDAY = re.compile(r"\b(?:thu (?:hai|ba|tu|nam|sau|bay|[2-7])|t[2-7]|chu nhat|cn)\b")
_WEEK = re.compile(r"\btuan (sau|toi|nay)\b")
_DAY_NUMBER = {"hai": 0, "ba": 1, "tu": 2, "nam": 3, "sau": 4, "bay": 5, "nhat": 6, "cn": 6}
_KEEP = re.compile(
    r"\b(?:(?:phan an|thuc don|lich an|menu|lich tap|phan tap|buoi tap) (?:thi |van |cu )*giu nguyen"
    r"|giu nguyen (?:phan an|thuc don|lich an|menu|lich tap|phan tap|buoi tap))\b"
)
_V5_SHIFT = re.compile(r"\b(?:doi|chuyen|day|lui|dich|xep|sua|chinh|dat|keo|de luc)\b")
_TIMED_TARGET = re.compile(r"\b(?:tap|gym|workout|(?:bua|an) (?:sang|trua|toi|phu))\b")
_ACTION_BOUNDARY = re.compile(
    r"\s*(?:[,;]\s*(?:(?:va|roi|tien(?: the)?|dong thoi|con) )?|\b(?:va|roi|tien(?: the)?|dong thoi|con)\b)\s*"
    r"(?=(?:(?:va|roi|tien(?: the)?|dong thoi|con) )?(?:doi|chuyen|day|lui|dich|xep|sua|chinh|dat|keo"
    r"|bua|an|buoi|lich|tap|trua|sang|toi|hom|ngay|mai)\b)"
)


@dataclass(frozen=True)
class ShiftEvidence:
    operations: tuple[EditOperation, ...]
    anchors: tuple[tuple[str, str, str], ...]


def _weekday_edits(text: str, request: EditRequest) -> Candidate:
    weeks = list(_WEEK.finditer(text))
    days = list(_WEEKDAY.finditer(text))
    if len(weeks) != 1 or not 1 <= len(days) <= 7:
        raise Ambiguous(ASK_DAY)
    if re.search(r"\b(?:moi|hang|tu ngay|tro di|den|ca tuan|tru|ngoai|hang ngay)\b", text):
        raise Ambiguous(ASK_CHANGE)
    skip = re.compile(
        r"\b(?:(?:nghi|bo|huy|off|khong|ko|k|khoi) (?:lich |buoi )?(?:tap|gym|workout)|(?:buoi |lich )?tap (?:thi )?nghi)\b"
    )
    if len(skip.findall(text)) != 1:
        raise Ambiguous(ASK_CHANGE)
    residual = skip.sub(" ", _WEEKDAY.sub(" ", _WEEK.sub(" ", text)))
    residual = re.sub(
        r"\b(?:minh|toi|em|ban|co viec|voi|va|roi|nhe|nha|di|cho|giup|xin|thi|vao|hai hom do|hai ngay do|nhung hom do|cac ngay do|ca hai ngay|hom do|ngay do)\b",
        " ",
        residual,
    )
    if residual.strip(" ,;.!") or (len(days) != 2 and re.search(r"\bhai (?:hom|ngay)\b", text)):
        raise Ambiguous(ASK_CHANGE)
    monday = request.today.toordinal() - request.today.weekday()
    if weeks[0][1] != "nay":
        monday += 7
    operations = []
    for hit in days:
        token = hit[0].split()[-1]
        offset = _DAY_NUMBER[token] if token in _DAY_NUMBER else int(token[-1]) - 2
        if monday + offset >= request.endExclusive.toordinal():
            raise Ambiguous(ASK_DAY)
        day = dt.date.fromordinal(monday + offset)
        operations.append(EditOperation(kind="SKIP_WORKOUT", date=day))
    return Candidate(tuple(operations))


def _timed_edits(raw: str, request: EditRequest) -> Candidate | ShiftEvidence:
    text = fold(raw)
    limits = [(m.start(), m.end()) for m in _ACTION_BOUNDARY.finditer(text)]
    operations = []
    anchors = []
    reference = request.referenceDate
    pos = 0
    infer = False
    date_quote = ""
    for end, following in [*limits, (len(text), len(text))]:
        part = raw[pos:end].strip()
        previous_separator = (
            text[limits[len(operations) - 1][0] : pos].strip() if operations else ""
        )
        pos = following
        clause = fold(part)
        clocks = list(_TIME.finditer(clause))
        dates = list(_DATE.finditer(clause))
        targets = list(_TIMED_TARGET.finditer(clause))
        if len(clocks) != 1 or len(targets) != 1 or len(dates) > 1:
            raise Ambiguous(ASK_CHANGE)
        if dates:
            match = dates[0]
            reference = resolve_date(match[0], request, reference)
            date_quote = part[match.start() : match.end()]
        elif not operations or (previous_separator in {",", ";"} and _V5_SHIFT.match(clause)):
            raise Ambiguous(ASK_DAY)
        clock = clocks[0]
        target = targets[0]
        slot = _SLOT.get(target[0].split()[-1])
        remainder = _TIME.sub(" ", _DATE.sub(" ", _TIMED_TARGET.sub(" ", clause)))
        if len(_V5_SHIFT.findall(remainder)) > 1:
            raise Ambiguous(ASK_CHANGE)
        infer |= not _V5_SHIFT.search(remainder) and not operations
        remainder = _V5_SHIFT.sub(" ", remainder)
        remainder = re.sub(
            r"\b(?:chi|cho|giup|minh|toi|em|xin|nha|nhe|di|sang|thanh|qua|luc|vao|chieu|dem|gio|len|xuong|buoi|lich|thi|roi|tien|the|dong thoi|con|va|de|muon)\b",
            " ",
            remainder,
        )
        if remainder.strip(" .!") or re.search(r"\b(?:truoc|sau do|tam|khoang|them)\b", clause):
            raise Ambiguous(ASK_CHANGE)
        operations.append(
            EditOperation(
                kind="MOVE_MEAL" if slot else "MOVE_WORKOUT",
                date=reference,
                slot=slot,
                time=_clock(clock, clause),
            )
        )
        anchors.append(
            (date_quote, part[target.start() : target.end()], part[clock.start() : clock.end()])
        )
    if len(operations) > 8:
        raise Ambiguous(ASK_CHANGE)
    if infer:
        if len(operations) > 3:
            raise Ambiguous(ASK_CHANGE)
        return ShiftEvidence(tuple(operations), tuple(anchors))
    return Candidate(tuple(operations))


_SESSION = re.compile(
    r"\bbuoi (?:tap )?(?:so |thu )?(dau(?: tien)?|cuoi(?: cung)?|nhat|mot|hai|ba|tu|bon|nam|sau|bay|tam|chin|[1-9]\d?)\b"
)
_ORDINALS = {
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
}


def _anchor_sessions(raw: str, request: EditRequest) -> str:
    """Bind session ordinals to the snapshot, leaving meal-day ordinals calendar based."""
    ordered = sorted(request.workoutDates)
    for match in reversed(list(_SESSION.finditer(fold(raw)))):
        token = match[1]
        if token in _ORDINALS and "thu " not in match[0] and "so " not in match[0]:
            # "buổi tập sau" and "buổi tối" are not numeric ordinals.
            raise Ambiguous(ASK_DAY)
        n = (
            1
            if token.startswith("dau")
            else len(ordered)
            if token.startswith("cuoi")
            else int(token)
            if token.isdecimal()
            else _ORDINALS[token]
        )
        if not 1 <= n <= len(ordered) or ordered[n - 1] < request.today:
            raise Ambiguous(
                "Bạn muốn đổi giờ buổi tập nào còn trong lịch? Hãy ghi ngày cụ thể nhé."
            )
        raw = raw[: match.start()] + "tập " + ordered[n - 1].isoformat() + raw[match.end() :]
    return raw


def extract_v5(request: EditRequest, *, proposed=()) -> Candidate | ShiftEvidence | None:
    """A keep-clause is a constraint, never an extra skip or permission to edit."""
    raw = " ".join(unicodedata.normalize("NFC", request.message).lower().split())
    text = fold(raw)
    # Combining a blanket substitution with "keep meals" has no unambiguous patch.
    # Explain the conflict instead of asking for weekdays already in the request.
    if (
        re.search(r"\b(?:nghi tap|bo tap|khong tap)\b", text)
        and re.search(r"\b(?:phan an|thuc don|menu) (?:van )?giu nguyen\b", text)
        and re.search(r"\b(?:thay|doi) [^,;.]{1,60} (?:bang|sang|thanh) ", text)
        and re.search(r"\b(?:mon|thit|ca|rau|dau phu|com|bua)\b", text)
    ):
        raise Ambiguous(
            "Mình chưa sửa bản nháp. Bạn muốn giữ nguyên thực đơn hay giữ giờ ăn và đổi món? "
            "Nếu đổi món, hãy cho mình biết ngày và bữa cụ thể để đối chiếu khẩu phần."
        )
    if len(raw) != len(text) or "?" in text or _PROTECTED.search(text):
        return None
    keeps = list(_KEEP.finditer(text))
    kept = {("workout" if "tap" in m[0] else "meal") for m in keeps}
    for hit in reversed(keeps):
        raw = raw[: hit.start()] + " " + raw[hit.end() :]
    raw = " ".join(raw.split()).strip(" ,;.!")
    text = fold(raw)
    if not re.search(rf"{_WORKOUT}|{_MEALS}|\bbua\b", text):
        return None
    if _FORBIDDEN.search(text) or re.search(r"\b(?:đừng|nghĩ|nếu|ví dụ)\b", raw):
        return None
    if (
        os.getenv("AI_AGENT_V6_ENABLED", "").strip().lower() == "true"
        and _TIME.search(text)
        and _SESSION.search(text)
    ):
        if not _V5_SHIFT.search(text) or re.search(_SKIP, text):
            raise Ambiguous(ASK_CHANGE)
        raw = _anchor_sessions(raw, request)
        text = fold(raw)
    mixed = bool(
        re.search(
            r"\b(?:thay|them|loai|cat|bo bot|nhac|gui|luu|ap dung|ghi nho|doi mon|doi ca|doi thit|doi bai)\b",
            text,
        )
    )
    if mixed and (kept or _TIME.search(text) or re.search(_SKIP, fold(re.sub(r"\bbò\b", "", raw)))):
        raise Ambiguous(ASK_CHANGE)
    if _WEEK.search(text) and _WEEKDAY.search(text):
        candidate = _weekday_edits(text, request)
    elif (
        _TIME.search(text)
        and _DATE.search(text)
        and not _LEGACY.search(text)
        and not re.search(r"\b(?:giam|bot|tang|nghi|bo|huy|xoa)\b", text)
    ):
        candidate = _timed_edits(raw, request)
    else:
        candidate = extract(request.model_copy(update={"message": raw}))
    if candidate and any(
        ("workout" if op.kind.endswith("WORKOUT") else "meal") in kept
        for op in candidate.operations
    ):
        raise Ambiguous(ASK_CHANGE)
    if not candidate and kept and proposed and _WEEKDAY.search(text):
        # The model may supply a concrete operation for an unparsed weekday.
        # Preserve the protected scope; the caller still checks the date and time.
        if any(("workout" if op["kind"].endswith("WORKOUT") else "meal") in kept
               for op in proposed):
            raise Ambiguous(ASK_CHANGE)
        return None
    if not candidate and kept:
        raise Ambiguous(ASK_CHANGE)
    return candidate
