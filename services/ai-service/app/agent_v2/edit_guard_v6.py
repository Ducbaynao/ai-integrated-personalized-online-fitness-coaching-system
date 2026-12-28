"""V6 editing gates shared by turn selection and the independent edit endpoint."""

import re
import unicodedata

from app.agent_v2.draft import fold

_CLARIFY = "Mình chưa chỉnh bản nháp. Bạn muốn giữ nguyên hay thay đổi lịch?"
_RECUR = "Bạn muốn nghỉ một ngày cụ thể hay nghỉ cố định hằng tuần? Mình chưa chỉnh bản nháp."
# A negated action is not an instruction. "Không tập" itself is an explicit
# exclusion, whereas "không nghỉ tập" negates the requested change.
_ACTION = r"(?:nghi|bo|huy|xoa|doi|thay|chuyen|sua|dich|cat|giam|tang|loai|lui|tranh|off)"
_NEGATED = re.compile(
    r"\b(?:khong|ko|k|dung|chua|dau|chang|khoi)"
    r"(?: (?:co|duoc|muon|thich|can|dinh|nen|noi|bao|de|the|phai|tim|hay|xin|dam|cho|bi|tu))"
    r"{0,4} " + _ACTION + r"\b"
)
_REPORT = re.compile(
    r"\b(?:khong phai|ko phai|k phai|chua chac|chua quyet|gia su|gia nhu|neu|vi du"
    r"|da tung|hom qua|hom kia|tuan truoc|tuan vua roi|tuan da qua|lan truoc|dung co"
    r"|duoc (?:khong|ko|k)|co nen|thi sao|co the nao|cau hoi|gia dinh rang"
    r"|(?:dau|chua|khong|ko|k) (?:co )?(?:bao|noi|yeu cau)"
    r"|(?:da|vua|tung) (?:moi |duoc |khong |ko |k |phai |xin |bao |noi )*" + _ACTION + r")\b"
)
_OCCURRENCE = re.compile(
    r"\b(?:thu (?:[2-7]|hai|ba|tu|nam|sau|bay)|t[2-7]|chu nhat) (?:nay|toi|sap toi|ke toi|vua roi|vua qua)\b"
    r"|\b(?:chi (?:mot |1 )?lan|lan nay|dung mot ngay|duy nhat|mot lan|hom nay|ngay kia|ngay mai)\b"
)
_PRESERVE = re.compile(
    r"\b(?:đừng|không) (?:đổi|thay đổi|sửa|đụng vào) "
    r"(phần ăn|thực đơn|lịch ăn|menu|lịch tập|phần tập|buổi tập)(?=[,;.!]|$)",
    re.IGNORECASE,
)


def normalize_constraint(message: str) -> str:
    """Keep the protected part explicit so edit_parser can check it against all operations."""
    return _PRESERVE.sub(r"giữ nguyên \1", unicodedata.normalize("NFC", message))


def clarify_edit(message: str, *, recurring=False) -> str | None:
    raw = normalize_constraint(message)
    # "ngày đầu dời giờ tập" is an ordinal. Only "đâu" negates the action.
    text = fold(re.sub(r"\bđầu\b", "ordinal", raw, flags=re.IGNORECASE))
    if (
        re.search(
            r"\b(?:giu nguyen (?:phan an|thuc don|menu)|(?:phan an|thuc don|menu) (?:van )?giu nguyen)\b",
            text,
        )
        and re.search(r"\b(?:thay|doi) [^,;.]{1,60} (?:bang|sang|thanh) ", text)
        and re.search(r"\b(?:mon|thit|ca|rau|dau phu|com|bua)\b", text)
    ):
        return "Mình chưa sửa bản nháp. Bạn muốn giữ nguyên thực đơn hay giữ giờ ăn và đổi món?"

    # Folding Vietnamese would collapse "nghĩ" (think) into "nghỉ" (rest).
    if (
        "?" in text
        or re.search(r"\bnghĩ\b", raw, re.IGNORECASE)
        or _NEGATED.search(text)
        or _REPORT.search(text)
    ):
        return _CLARIFY
    if recurring and _OCCURRENCE.search(text):
        return _RECUR
    return None
