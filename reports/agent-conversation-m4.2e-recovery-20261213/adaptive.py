"""Pilot E. No read of expected labels when routing."""

import copy
import re

from recovery import v3

fold = v3.fold


def route(query, parser, decision):
    p = copy.deepcopy(parser)
    s = fold(query["message"])

    def ask(reason):
        p["clarify"] = True
        return reason, False, p

    if re.search(r"\b(luu|ap dung|ghi|xoa|phe duyet|huy)\b", s):
        return ask("AUTHORITY")
    if (
        re.search(r"\b(no|do|kia|cai nay|tro lai de xuat)\b", s)
        and not query["pending"]
    ):
        return ask("REFERENCE")
    if query["pending"] and p["slots"] and p["intent"] != "UNKNOWN":
        return "PENDING", False, p
    if query["pending"]:
        return ask("PENDING_TARGET")
    session = re.search(r"\bbuoi (?:thu )?([1-9]\d?)\b", s)
    if session and any(k == "preferredTime" for k, _, _ in p["slots"]):
        p["slots"].append(("sessionOrdinal", session[1], False))
        return ask("SESSION_WITHOUT_TARGET")
    windows = copy.deepcopy(decision["availability"]["windows"])
    if windows:
        p["windows"] = windows
        if "khong phai" in s and "ma" in s and len(windows) == 2:
            p["windows"] = windows[1:]
            p["slots"] = [v for v in p["slots"] if v[1] != windows[0]["weekday"]]
            p.update(negated=True, correction=True)
            return ask("CORRECT_WEEKDAY")
        if "tang ca" in s and "khong tang ca" not in s and len(windows) == 1:
            windows[0]["status"] = "UNAVAILABLE"
            return ask("BUSY")
        if any(w["status"] != "UNKNOWN" for w in windows):
            return ask("KEEP_DURATION")
        if " hoac " in s:
            return ask("AMBIGUOUS_WEEKDAY")
    if p["intent"] == "READ" and not p["negated"]:
        return "READ", False, p
    if (
        re.fullmatch(
            r"(?:\d{1,2}(?:h|:)\d{0,2}|\d+ *(?:kg|g|phut|buoi|ngay|tuan))[.!]?",
            s.strip(),
        )
        and p["slots"]
    ):
        return "NUMBER", False, p
    if (
        p["intent"] == "UNKNOWN"
        or decision["reason"] == "UPDATE_WITHOUT_TARGET"
        or p["negated"]
        or p["correction"]
        or p["domain"] == "UNKNOWN"
        or re.search(r"[,;]|\b(nhung|chi co|tro lai|tranh|sau khi)\b", s)
    ):
        return "SEMANTIC_CANDIDATE", True, p
    return "PARSER", False, p


def combine(p, b):
    if b is None:
        return None
    q = copy.deepcopy(b)
    protected = {
        "preferredTime",
        "durationDays",
        "equipmentWeight",
        "sessionsPerWeek",
        "portion",
        "portionUnit",
        "sessionOrdinal",
        "dayOrdinal",
    }
    for key in protected:
        old = [s for s in p["slots"] if s[0] == key]
        if old:
            if set(old) != {s for s in q["slots"] if s[0] == key}:
                q["clarify"] = True
            q["slots"] = [s for s in q["slots"] if s[0] != key] + old
    if (
        q["intent"] in {"UPDATE", "RESUME", "CANCEL"}
        or q["domain"] == "BOTH"
        and p["domain"] != "BOTH"
        or p["negated"] != q["negated"]
        or p["correction"] != q["correction"]
    ):
        q["clarify"] = True
    return q
