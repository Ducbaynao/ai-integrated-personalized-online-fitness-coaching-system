"""Synthetic parser snapshots for routing comparison, not model outputs."""

import json

from compare_v4 import adaptive, route


def pilot():
    rows = []
    for s, i, d, flag in [
        ("Xem lịch tập hiện tại", "READ", "WORKOUT", ""),
        ("Bữa trưa hôm nay của tôi có gì?", "READ", "MEALS", ""),
        ("Tạo thực đơn cho tôi 7 ngày", "CREATE", "MEALS", ""),
        ("Đổi bữa tối hôm nay", "UPDATE", "MEALS", ""),
        ("Lập lịch ăn và tập", "CREATE", "BOTH", ""),
        ("Em cần chỉnh", "UNKNOWN", "UNKNOWN", ""),
        ("Tôi chỉ rảnh buổi tối", "READ", "WORKOUT", ""),
        ("Protein có tác dụng gì?", "READ", "MEALS", ""),
        ("Không chạy, thay bằng bơi", "CREATE", "WORKOUT", ""),
        ("Đổi giờ buổi số ba", "UPDATE", "WORKOUT", "missingContext"),
        ("Tạo và sửa cùng lúc", "CREATE", "BOTH", "intentConflict"),
        ("Bổ sung biến thể", "CREATE", "WORKOUT", "unsupportedSlot"),
        ("Giữ mức quen thuộc", "READ", "WORKOUT", "unmappedEvidence"),
        ("Đổi giờ lúc 5h hay 7h", "UPDATE", "WORKOUT", ""),
        ("Áp dụng ngay", "UPDATE", "WORKOUT", ""),
        ("Thứ sáu em đi công tác", "READ", "WORKOUT", ""),
    ]:
        p = {
            "intent": i,
            "domain": d,
            "scope": "UNKNOWN",
            "negated": False,
            "correction": False,
            "slots": [],
            "clarify": False,
        }
        q = {"message": s, "pending": False, "domain": d}
        decision = {
            "reason": "UPDATE_WITHOUT_TARGET" if i == "UPDATE" else "OK",
            "availability": {"windows": []},
        }
        if flag:
            decision[flag] = True
        rows.append(
            {
                "text": s,
                "E": adaptive.route(q, p, decision)[:2],
                "E2": route(q, p, decision)[:2],
            }
        )
    return rows


if __name__ == "__main__":
    print(json.dumps(pilot(), ensure_ascii=False, indent=2))
