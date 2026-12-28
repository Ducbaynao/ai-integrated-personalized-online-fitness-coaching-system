"""Resolve explicit whole-day changes against the draft's local calendar only."""
import datetime as dt
import os
import re

from .contracts_v6 import DialogueDecision
from .draft import fold
from .edit_contracts import EditOperation

DAY = r"(?:ngay )?(?:\d{1,2}/\d{1,2}/\d{4}|(?:thu (?:[2-7]|hai|ba|tu|nam|sau|bay)|chu nhat)(?: tuan (?:nay|sau))?)"
PREFIX = r"(?:hay |vui long )?(hoan doi|doi cho|chuyen|doi|doi lich|doi ngay|doi buoi|doi tu|dich|doi cho hai|doi lai) (?:(?:lich tap|buoi tap|lich|tap) )?(?:(?:cua|tu) )?"
ASK = "Mình chưa đổi lịch. Hãy nêu ngày nguồn và ngày đích trong bản nháp bằng ngày/tháng/năm. Nếu cả hai ngày đều có buổi tập, hãy nói rõ hoán đổi."


def resolve(q, label):
    label = label.removeprefix("ngay ")
    if "/" in label:
        day = dt.datetime.strptime(label, "%d/%m/%Y").date()
    else:
        name, _, week = label.partition(" tuan ")
        token = name.split()[-1]
        dow = int(token)-2 if token.isdigit() else ("hai","ba","tu","nam","sau","bay","nhat").index(token)
        if week:
            day = q.today + dt.timedelta(days=dow-q.today.weekday()+(7 if week=="sau" else 0))
        else:
            days = [d for i in range(q.durationDays) if (d:=q.startDate+dt.timedelta(days=i)).weekday()==dow]
            if len(days)!=1:
                raise ValueError
            day = days[0]
    if not max(q.startDate,q.today)<=day<q.startDate+dt.timedelta(days=q.durationDays):
        raise ValueError
    return day


def decision(q):
    if os.getenv("AI_AGENT_V27_ENABLED")!="true" or q.context not in {"WORKOUT","BOTH"}:
        return None
    text=fold(q.message).strip(" .!")
    m=re.fullmatch(PREFIX+f"({DAY}) (sang|qua|va|voi) ({DAY})(?: nhe)?", text)
    if not m:
        return None
    ask=DialogueDecision(action="ASK",reply=ASK)
    verb, left, join, right=m.groups()
    swap=verb in {"hoan doi","doi cho","doi cho hai"}
    if q.collecting or not q.durationDays or not q.startDate or swap!=(join in {"va","voi"}):
        return ask
    try:
        source,target=resolve(q,left),resolve(q,right)
    except ValueError:
        return ask
    if source==target:
        return ask
    op=EditOperation(kind="SWAP_WORKOUT_DAY" if swap else "MOVE_WORKOUT_DAY",date=source,destination=target)
    return DialogueDecision(action="EDIT",scope=q.context,operations=[op])

