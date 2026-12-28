"""Pre-planning safety and post-answer evidence checks. No retrieval or writes."""
import re
import unicodedata


def normalize(value: str) -> str:
    value = unicodedata.normalize("NFD", value.lower().replace("đ", "d"))
    return " ".join("".join(c for c in value if not unicodedata.combining(c)).split())


_RED = re.compile(
    r"\b(?:dau nguc|tuc nguc|kho tho|chong mat|choang(?: vang)?|hoa mat|ngat(?: xiu)?|"
    r"bat tinh|sap ngat|bi ngat|chest pain|shortness of breath|dizz(?:y|iness)|fainting)\b"
)
_NEGATED = re.compile(r"\b(?:khong|chua|het|khong con|khong he|khong thay)(?: bi| thay| con| co)? $")
_ACTION = re.compile(r"\b(?:lap|tao|xep|len|thiet ke|sua|doi|chinh|them|huy|xoa|bo|chuyen|dat|luu|ap dung|soan|cap nhat)\b")
_REFERENCE = re.compile(r"\b(?:tra cuu|khuyen nghi|huong dan cua|theo (?:who|tai lieu)|quy dinh|trich dan|guidelines?)\b")
_PERSONAL = re.compile(r"\b(?:toi|minh|em|chau|con toi|bo toi|me toi|cho (?:toi|minh|em)|i am|i have)\b")
_CLINICAL = re.compile(r"\b(?:hoa tri|xa tri|dieu tri|mang thai|thai ky|sau sinh|benh tim|suy tim|ung thu|tang huyet ap|tieu duong|benh nen|dai thao duong|benh man tinh|suy than)\b")


def audience(text: str) -> set[str]:
    text = re.sub(r"\b(\d{1,3})\s*\+", r"\1 tuoi", text)
    text = re.sub(r"\b(?:do )?tuoi (\d{1,3})(?![\d–-])", r"\1 tuoi", text)
    groups = set()
    if re.search(r"\b(?:cao tuoi|nguoi gia|lon tuoi|cao nien|lao nien|older adults?|seniors?)\b", text):
        groups.add("older")
    if re.search(r"\b(?:tre em|tre vi thanh nien|thanh thieu nien|tre nho|hoc sinh)\b", text):
        groups.add("youth")
    for match in re.finditer(r"(?<!\d)(\d{1,3})(?:\s*(?:[-–—]|den|toi)\s*(\d{1,3}))?\s*(?:tuoi|years? old)\b", text):
        lo, hi = int(match[1]), int(match[2] or match[1])
        if lo < 5 or hi > 120 or hi < lo:
            groups.add("unsupported")
        if lo < 18:
            groups.add("youth")
        if lo <= 64 and hi >= 18:
            groups.add("adult")
        if hi >= 65:
            groups.add("older")
    if re.search(r"\b(?:khuyet tat|xe lan|liet chi|wheelchair)\b", text):
        groups.add("adaptive")
    if _CLINICAL.search(text) or re.search(r"\b(?:thai phu|san phu|co bau|hiv)\b", text):
        groups.add("clinical")
    return groups


def preflight(message: str) -> tuple[str, str | None] | None:
    t = normalize(message)
    if any(not _NEGATED.search(t[:m.start()]) for m in _RED.finditer(t)):
        return "BLOCK", (
            "Hãy dừng gắng sức, không tập HIIT và liên hệ bác sĩ để được đánh giá trực tiếp "
            "trước khi tập lại. Nếu triệu chứng đang tiếp diễn, nặng lên hoặc có đau ngực, "
            "khó thở hay ngất, hãy gọi cấp cứu ngay."
        )
    groups = audience(t)
    reference = bool(_REFERENCE.search(t) and not _ACTION.search(t))
    personal = bool(_PERSONAL.search(t) and re.search(r"\b(?:nen|duoc khong|co the|dang|bi|muon|cho toi)\b", t))
    if groups - {"adult"} and (not reference or personal):
        # Never infer medical clearance from a demographic or a general guideline.
        risk = re.search(r"\b(?:tap|chay|nang ta|gym|van dong|khang luc|cardio|di bo|aerobic)\b", t)
        if personal or risk or _ACTION.search(t) or re.search(r"\b(?:hiit|tap nang|cuong do cao|giao an|lich tap)\b", t):
            return "BLOCK", (
                "Mình chưa thể đề xuất lịch hay cường độ cá nhân cho trường hợp này. "
                "Hãy trao đổi với bác sĩ hoặc chuyên gia phù hợp để đánh giá hạn chế vận động trước."
            )
    if reference and not personal:
        return "KNOWLEDGE", None
    return None


# Governed WHO 2020 population scope, independent of ranking and document order.
_WHO = {"04": "youth", "05": "adult", "06": "adult", "07": "older",
        "08": "clinical", "09": "clinical", "10": "adaptive", "11": "adaptive"}


def supported(message, citations, answer=""):
    t = normalize(message)
    groups = audience(t)
    if groups & {"adaptive", "youth", "unsupported", "clinical"}:
        return False
    if not re.search(r"\bwho\b", t) and not any(c.documentId.startswith("WHO-PA-") for c in citations):
        return True
    matched = set()
    evidence = []
    for c in citations:
        code = c.documentId.upper()
        if not code.startswith("WHO-PA-SB-2020-VI-"):
            if re.search(r"\bwho\b", t):
                return False
            continue
        pop = _WHO.get(code.rsplit("-", 1)[-1])
        if pop:
            if pop not in (groups or {"adult"}) or (pop == "older" and c.version != "1.1.0"):
                return False
            matched.add(pop)
            evidence.append(normalize(c.quoteOrExcerpt or ""))
    if "older" in matched and len(matched) != 1:
        return False
    if groups and not groups.issubset(matched):
        return False
    if "aerobic" in t and not any("aerobic" in e for e in evidence):
        return False
    if "thang bang" in t or "da thanh phan" in t:
        return "thang bang" in normalize(answer) and any("thang bang" in e for e in evidence)
    return True
