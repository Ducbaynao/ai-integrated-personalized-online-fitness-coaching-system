"""Replay only the last draft-scoped edit. Spring independently verifies the displayed choice."""
import os
import re
from .exercise_v28 import DATE, resolve
from .contracts_v6 import DialogueDecision
from .edit_contracts import EditOperation
from .draft import fold
from .exercise_v28 import plan, ask

CANCEL = {"huy", "giu ngay nghi", "thoi", "khong"}
CHOICES = {"1","2","chi tap bai moi","chi nhay day","chi tap nhay day","chi them nhay day",
           "khoi phuc buoi cu va them bai","khoi phuc buoi cu va them nhay day"}


def skip(q):
    if (os.getenv("AI_AGENT_V29_ENABLED")!="true" or q.collecting or not q.startDate
            or not q.durationDays or q.context not in ("BOTH","WORKOUT")):
        return None
    text=fold(q.message).strip(" .!")
    labels=re.findall(DATE,text)
    if len(labels)!=1:
        return None
    if re.search(r"\bbuoi(?: tap)? thu ",text):
        return None  # session ordinal, not unambiguous weekday
    intent=re.sub(DATE,"",text).strip().removesuffix(" vao")
    if not re.fullmatch(r"(?:(?:toi|minh) muon |cho (?:toi|minh) |hay )?(?:nghi tap|bo buoi tap)",intent):
        return None
    try:
        day=resolve(q,labels[0])
    except ValueError:
        return ask("Hãy chọn một ngày cụ thể trong bản nháp để nghỉ tập.")
    return DialogueDecision(action="EDIT",scope=q.context,operations=[EditOperation(kind="SKIP_WORKOUT",date=day)])


def followup(q):
    if (os.getenv("AI_AGENT_V29_ENABLED")=="true" and not q.collecting
            and q.context in ("BOTH","WORKOUT") and fold(q.message) in CHOICES | CANCEL):
        return (q.memory or {}).get("pendingRest")


async def resume(q, usage):
    if fold(q.message) in CANCEL:
        return ask("Đã giữ nguyên ngày nghỉ. Bạn muốn chỉnh gì khác?")
    earlier = q.model_copy(update={"message":followup(q)})
    proposal = await plan(earlier,usage)
    if proposal.action=="EDIT" and len(proposal.operations)==1:
        op=proposal.operations[0]
        if op.kind in ("ADD_EXERCISE","ADD_SESSION") and q.memory["restDays"].get(str(op.date))=="USER_SKIPPED":
            return proposal
    return ask("Không xác minh được yêu cầu trước. Bạn nêu lại bài tập và ngày giúp mình nhé.")
