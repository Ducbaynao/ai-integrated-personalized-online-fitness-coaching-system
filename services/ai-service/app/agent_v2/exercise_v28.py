"""Validate individual slots of a proposed edit against user evidence."""
import datetime as dt
import os
import re

from . import exercise_v26 as legacy
from .contracts_v6 import DialogueDecision
from .draft import fold
from .edit_contracts import EditOperation
from .workout_day_v27 import DAY, resolve

DATE = rf"\b{DAY}\b"
TIME = r"\b(\d{1,2})(?::(\d{2})|(?: gio|h)(\d{2})?)\b"
VERB = r"\b(them|bo sung|xoa|bo|sua|chinh)\b"
UNSAFE = r"\b(khong|dung|huy|va|hoac|thay|neu|tru|chua|doi|bot|tranh|truoc|sau do|co the|duoc ko|ko)\b"


def pending_for(q):
    msg = fold(q.message)
    if re.search(VERB, msg) or not re.search(DATE + "|" + TIME, msg):
        return None
    return (q.memory or {}).get("pendingExercise")


def applies(q):
    if not (os.getenv("AI_AGENT_V28_ENABLED") == "true" and q.context in ("WORKOUT","BOTH")
            and not q.collecting and q.durationDays and q.startDate):
        return False
    msg = fold(q.message)
    return bool(pending_for(q) or legacy.applies(q) or
                re.search(r"\b(nhay day|jump rope|skipping rope)\b", msg) and re.search(DATE, msg)
                or re.search(r"\bthem (?:mot )?(?:lich|buoi) tap\b", msg))


def ask(text):
    return DialogueDecision(action="ASK", reply=text)


async def plan(q, usage):
    pending = pending_for(q)
    text = fold(f"{pending or ''} {q.message}")
    if re.search(UNSAFE, text) or "?" in text or len(re.findall(VERB,text)) > 1:
        return ask(legacy.ASK)
    dates = re.findall(DATE, text)
    if not dates:
        return ask("Để thêm bài, bạn muốn tập ngày nào?" if re.search(r"\b(them|bo sung)\b", text) else legacy.ASK)
    if len(dates) != 1:
        return ask(legacy.ASK)
    try:
        day = resolve(q,dates[0])
    except ValueError:
        end = q.startDate + dt.timedelta(days=q.durationDays-1)
        return ask(f"Chưa sửa bản nháp. Ngày {dates[0]} không hợp lệ hoặc không xác định duy nhất. "
                   f"Bạn chọn ngày cụ thể từ {max(q.today,q.startDate):%d/%m/%Y} đến {end:%d/%m/%Y} được không?")
    if pending and re.search(r"\b(lich|buoi) tap\b",fold(pending)) and not re.search(TIME,text):
        return ask("Bạn vui lòng nêu bài tập, ngày và giờ của buổi riêng.")
    if not pending and re.search(r"\bthem (?:mot )?(?:lich|buoi) tap\b",text) and not re.search(r"\b(bai|nhay day|jump rope)\b",text):
        return ask(f"Để thêm bài, bạn muốn tập bài nào ngày {day:%d/%m/%Y}" +
                   ("?" if re.search(TIME,text) else " và lúc mấy giờ?"))
    return await legacy.plan(q, usage, structured=True, pending=pending)


def validate(q, pending, result):
    text = fold(f"{pending or ''} {q.message}")
    name = result["exercise"]
    if not re.fullmatch(r"[\w -]{2,60}",name) or not re.search(r"\b"+re.escape(fold(name))+r"\b",text):
        return None
    label, = re.findall(DATE,text)
    day = resolve(q,label)
    if "date" in result and fold(result["date"]).removeprefix("ngay ") not in {label.removeprefix("ngay "),str(day)}:
        return None
    clocks = re.findall(TIME,text)
    clock = None
    if clocks:
        (hour,minute,other), = clocks
        clock = f"{int(hour):02}:{minute or other or '00'}"
    sets = re.findall(r"\b(\d+)\s*hiep\b",text)
    amounts = re.findall(r"\b(\d+)\s*(giay|lan|reps?)\b",text)
    if len(sets)>1 or len(amounts)>1 or re.search(r"\b(phut|tieng|sang|chieu|toi muon bo)\b",text):
        return None
    rest = re.sub(DATE+"|"+TIME+r"|\b\d+\s*(?:hiep|giay|lan|reps?)\b","",text)
    if re.search(r"\d|\b(giay|lan|rep|reps|gio|hom nay|ngay mai|hom qua)\b",rest) or ("hiep" in rest and not sets):
        return None
    amount = int(amounts[0][0]) if amounts else None
    unit = ("DURATION" if amounts[0][1]=="giay" else "REPS") if amounts else None
    count = int(sets[0]) if sets else None
    verb = re.search(VERB,text)
    kind = legacy.VERBS[verb[1]] if verb else "ADD_EXERCISE"
    if kind == "ADD_EXERCISE" and clock:
        starts=(q.memory or {}).get("sessionStarts",{}).get(str(day),[]) if os.getenv("AI_AGENT_V35_ENABLED")=="true" else []
        if clock in starts and re.search(r"\bthem (?:mot )?buoi\b",text):
            return ask("Giờ này đã có buổi tập. Bạn muốn thêm bài vào buổi đó hay tạo buổi khác?")
        kind = "ADD_TO_SESSION" if clock in starts else "ADD_SESSION"
    expected = "ADD_EXERCISE" if kind in ("ADD_SESSION","ADD_TO_SESSION") else kind
    if result["kind"] != expected:
        return None
    if any(key in result and result[key] != value for key,value in
           (("time",clock),("sets",count),("amount",amount),("unit",unit))):
        return None
    op = EditOperation(kind=kind,date=day,time=clock,exercise=name,sets=count,amount=amount,unit=unit)
    return DialogueDecision(action="EDIT",scope=q.context,operations=[op])
