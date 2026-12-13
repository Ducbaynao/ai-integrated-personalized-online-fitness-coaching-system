"""Offline first-decision comparison only."""

import re

import fields
from signals import decide


def route(q, p, **ctx):
    d = decide(q, p, **ctx)
    s = fields.norm(q["message"])
    if p["intent"] != "UPDATE" or q["pending"] or d["reason"] != "CONTEXT":
        return d
    if re.search(
        r"\b(doi|sua|chuyen|them|no|do|nay cua toi|hom truoc|khong|dung|xoa|luu|ap dung|cu|cap nhat)\b",
        s,
    ):
        return d
    if re.search(r"\b(tao|lap|soan|len lich)\b", s):
        d.update(call=True, reason="RECHECK_CREATE")
        d["base"]["clarify"] = p["clarify"]
    elif ("returnToTraining", True) in fields.facts(q["message"]):
        d.update(call=True, reason="RECHECK_RETURN")
        d["base"]["clarify"] = True
    return d


def pilot():
    rows = []
    for text, ask in [
        ("Tạo cho tôi lịch tập nhẹ từ tuần sau", False),
        ("Lập lịch chạy ba ngày", False),
        ("Soạn lịch tập mới", False),
        ("Lên lịch yoga từ tuần tới", False),
        ("Đổi giờ buổi 2 sang 6h", True),
        ("Đổi nó đi", True),
        ("Tôi muốn vận động nhẹ trở lại", True),
        ("Sửa bài hôm trước", True),
    ]:
        p = {
            "intent": "UPDATE",
            "domain": "WORKOUT",
            "scope": "PLAN",
            "negated": False,
            "correction": False,
            "slots": [],
            "clarify": False,
        }
        q = {"message": text, "pending": False, "domain": "WORKOUT"}
        row = {"question": text, "expected": ask}
        for k, fn in (("E2", decide), ("E2.1", route)):
            d = fn(q, p)
            row[k] = {
                "ask": d["base"]["clarify"],
                "semantic": d["call"],
                "reason": d["reason"],
            }
        rows.append(row)
    return rows
