"""Version 14: bounded planning and independent deterministic routing."""

import os
import re
from dataclasses import dataclass, field
from datetime import date
from uuid import uuid4

from app.agent_v2.contracts_v6 import DialogueDecision
from app.agent_v2.draft import fold
from app.agent_v2.execution_v8 import Trace, extract


@dataclass
class PlannerTrace(Trace):
    turn_id: str = field(default_factory=lambda: uuid4().hex)
    stop_reason: str = ''


def local(q):
    text = fold(q.message).strip(" .!")
    if q.active and not q.collecting and re.search(r"\b(?:lui|doi|chuyen|sua|bo|huy)\b", text):
        ordinal = re.search(r"\bngay thu (hai|ba|tu|nam|sau|bay)\b", text)
        if not ordinal and os.getenv("AI_AGENT_V24_ENABLED") == "true":
            ordinal = re.search(r"\bngay thu ([2-7])\b", text)
        if ordinal:
            number = (int(ordinal[1]) if ordinal[1].isdigit() else
                      ("hai", "ba", "tu", "nam", "sau", "bay").index(ordinal[1]) + 2)
            weekday = ("hai", "ba", "tư", "năm", "sáu", "bảy")[number - 2]
            return DialogueDecision(
                action="ASK",
                reply=(
                    f"Bạn muốn chỉnh ngày số {number} trong kế hoạch hay thứ {weekday} trong tuần? "
                    "Bạn ghi ngày cụ thể theo định dạng ngày/tháng/năm giúp mình nhé."
                ),
            )
    if (
        q.context == "PENDING"
        and q.collecting
        and q.scope
        and q.durationDays
        and q.missing == ["START"]
    ):
        explicit = re.fullmatch(
            r"(?:(?:bat dau )?(?:tu )?(?:ngay )?)?(\d{1,2})/(\d{1,2})/(\d{4})", text
        )
        if explicit:
            day, month, year = map(int, explicit.groups())
            try:
                start = date(year, month, day)
            except ValueError:
                start = None
            if start is None or start < q.today:
                return DialogueDecision(
                    action="ASK", reply="Bạn chọn ngày bắt đầu hợp lệ từ hôm nay trở đi nhé."
                )
            return DialogueDecision(
                action="CONTINUE", scope=q.scope, startDate=start, durationDays=q.durationDays
            )
    if (
        q.active
        and q.collecting
        and q.scope in {"BOTH", "WORKOUT"}
        and {"preferredDaysPerWeek", "preferredSessionMinutes"}.issubset(q.missing)
    ):
        match = re.fullmatch(
            r"(?:tap )?([1-7]) buoi(?: moi tuan|/tuan| mot tuan)?(?:,? | va )"
            r"(\d{2,3}) phut(?: moi buoi|/buoi| mot buoi)?",
            text,
        )
        if match and 15 <= int(match[2]) <= 180:
            return DialogueDecision(
                action="CONTINUE",
                scope=q.scope,
                slots={
                    "preferredDaysPerWeek": int(match[1]),
                    "preferredSessionMinutes": int(match[2]),
                },
            )
    if q.context == "EMPTY" and re.match(r"^(lap|tao|len|soan|xep) ", text):
        contract = extract(q.message)
        if contract.workers and contract.days and 1 <= contract.days <= 90:
            return DialogueDecision(
                action="CREATE",
                scope="BOTH" if len(contract.workers) == 2 else next(iter(contract.workers)),
                durationDays=contract.days,
                startDate=q.today,
            )
    return None


def time_edit(q):
    # Require the entire utterance to be a time-only command. The existing patch
    # parser must still bind both times, the date and the active draft.
    if q.context != "BOTH" or q.collecting or not q.startDate or not q.durationDays:
        return False
    clock = r"(?:[01]?\d|2[0-3])(?:h(?:[0-5]\d)?|:[0-5]\d)"
    return bool(
        re.fullmatch(
            rf"ngay (?:thu )?[1-9]\d? (?:doi|chuyen) (?:buoi )?tap (?:sang|qua|thanh) {clock} "
            rf"va (?:doi |chuyen )?bua (?:sang|trua|toi) (?:sang|qua|thanh) {clock}[.! ]*",
            fold(q.message),
        )
    )
