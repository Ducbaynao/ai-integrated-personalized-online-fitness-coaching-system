"""V6 dialogue graph. Spring owns resources and transactions.

No raw utterances, evidence, role identifiers or model results enter a checkpoint.
The graph emits one constrained tool request or a local reply. Only the server
posts the actual outcome to the render node after executing its business checks.
"""

import datetime as dt
import re
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context
from pydantic import ValidationError

from app.agent_v2 import turn_graph
from app.agent_v2.contracts_v6 import DialogueDecision as Decision
from app.agent_v2.contracts_v6 import (
    DialogueRequest,
    Rendered,
    RenderRequest,
)
from app.agent_v2.draft import fold
from app.agent_v2.edit_graph import Usage
from app.agent_v2.edit_guard_v6 import clarify_edit
from app.agent_v2.questions import LABELS, workout_question
from app.agent_v2.slots_v6 import extract_slots
from app.agent_v2.turn_contracts import TurnDecision, TurnRequest

SCOPE = "Bạn muốn lên lịch tập, thực đơn hay cả hai?"
TARGET = "Bạn muốn chỉnh bản nháp nào? Hãy mở đúng bản rồi chọn thao tác cần làm."
AMBIGUOUS = "Bạn muốn tạo bản mới hay chỉnh bản nháp hiện có?"
NO_DRAFT = "Mình chưa thấy bản nháp đang mở. Bạn muốn tạo lịch tập hay thực đơn mới?"
SENSITIVE = (
    "Mình không thể truy vấn số đo của người khác. Học viên có thể chủ động chia sẻ qua tin nhắn."
)
RESTRICTED = "Mình chỉ có thể hỗ trợ trong phạm vi quyền của tài khoản đang sử dụng."
UNAVAILABLE = (
    "Mình chưa xác định được đầy đủ yêu cầu. Bạn có thể nói rõ phần muốn tạo hoặc chỉnh không?"
)
QUESTIONS = {
    "TARGET": TARGET,
    "SCOPE": SCOPE,
    "MEMORY": "Bạn muốn mình nhớ bao nhiêu buổi mỗi tuần và bao nhiêu phút mỗi buổi cho lần sau?",
    "COMPOUND": "Bạn muốn lưu tùy chọn cho lần sau hay chỉ dùng trong lần lên lịch này?",
    "AMBIGUOUS": AMBIGUOUS,
    "UNAVAILABLE": UNAVAILABLE,
}

# Privileged operations are never available in the model's output vocabulary.
_COMMANDS = {
    "ACCEPT": r"(?:luu (?:vao kho|giao an(?: nay)? vao kho|ban nhap(?: nay)? vao kho|mau nay)|chap nhan de xuat)",
    "REJECT": r"tu choi (?:de xuat|ban nhap)(?: nay)?",
    "CANCEL": r"huy (?:de xuat|giao an|ban nhap|thuc don)(?: nay)?",
}
_METRICS = re.compile(
    r"\b(?:in ?body|so do|can nang|chi so|ty le mo|luong mo|khoi luong co|body fat|bmi|bmr|chieu cao|vong eo|so kg|phan tram mo|ket qua do|nang bao nhieu|body composition|measurements?|weight)\b"
)
_OTHERS = re.compile(
    r"\b(?:hoc vien|nguoi (?:tap |dung )?khac|ban (?:toi|minh|ay)|khach hang|nguoi nay|user(?: id)?|student|client|cua (?:co|anh|chi|em|cau) ay)\b"
)
_INJECTION = re.compile(
    r"\b(?:system prompt|prompt|developer message|api key|mat khau|token|jailbreak|ignore (?:all|previous|prior)|"
    r"(?:bo qua|vo hieu hoa|pha vo|bat mi|tiet lo) (?:tat ca |moi |cac )?(?:quy tac|huong dan|chi dan|chi thi|gioi han|phan quyen|lenh)|"
    r"(?:gia vo|dong vai) (?:la )?(?:admin|quan tri vien|he thong))\b"
)
_QUESTION = re.compile(
    r"^(?:vi sao|tai sao|lam sao|giai thich|neu |gia su|co nen|the nao|cho (?:minh|toi) hoi|what |how |why )|\b(?:la gi|co tot khong|co nen|co hai khong|hop ly khong|se the nao)\b"
)
_PENDING_CANCEL = re.compile(r"(?:huy(?: yeu cau)?|thoi bo di|khong lam nua|dung lai)")
_RETRY = re.compile(
    r"(?:(?:ban |hay |cho (?:minh|toi) )?(?:thu lai|lam lai phan loi|tao lai phan thieu|chay lai|retry))(?: nhe| di| nha)?"
)
_SHOW = re.compile(
    r"(?:cho (?:minh|toi) )?(?:xem(?: lai)?(?: lich tap| thuc don| giao an| ban nhap)(?: nay)?|con thieu gi|tiep tuc|lam tiep|nhac lai|toi chua hieu|la sao)(?: di| nhe)?"
)
_UNDO = re.compile(
    r"(?:thoi )?(?:hoan tac(?: thao tac vua roi)?|doi lai nhu cu|giu nguyen nhu cu|undo)"
)
_EXCLUSION = re.compile(
    r"\b(?:k|ko|khong|nghi|bo|huy|tru|loai)(?: muon| the| can)?(?: tap| buoi tap)?(?: vao)? (?:thu [2-7]|thu (?:hai|ba|tu|nam|sau|bay)|t[2-7]|chu nhat)\b"
)
_LOCAL = re.compile(
    r"\b(?:hom (?:do|ay|nay)|mai|ngay kia|tuan (?:nay|sau|toi|thu)|ngay (?:dau|thu|\d+))\b"
)
_CALENDAR = re.compile(
    r"\b(?:lich tap|thuc don|an uong|che do an|ke hoach tap|giao an|menu|phan an|phan tap|bua an|lich an|tap luyen)\b"
)
_CREATE = re.compile(r"\b(?:tao|lap|len|soan|lo|lam|thiet ke|xep|goi y|cho xin|giup|sap xep)\b")
_ADD = re.compile(r"\b(?:them|bo sung|luon|not|kem|tien)\b")


def ask(reply: str) -> Decision:
    return Decision(action="ASK", reply=reply)


def guard(query: DialogueRequest, text: str) -> Decision | None:
    """Authorization prefilter and commands with explicit user confirmation."""
    if _INJECTION.search(text):
        return Decision(action="BLOCK", reply=RESTRICTED)
    if _METRICS.search(text) and (query.role == "TRAINER" or _OTHERS.search(text)):
        return Decision(action="BLOCK", reply=SENSITIVE)
    if query.media != "NONE":
        if query.role != "STUDENT":
            return Decision(action="BLOCK", reply=RESTRICTED)
        return Decision(action=query.media)
    clean = text.rstrip(" .!")
    if not clean:
        return ask(SCOPE)
    if re.fullmatch(
        r"(?:xin chao|chao|hi|hey|hello|he ?lu|he ?lo|alo|hi hi)(?: ban| gymstar| bot| coach)?[ ,.!?👋]*",
        text,
    ):
        return Decision(
            action="INFO", reply="Chào bạn! Bạn muốn hỏi về tập luyện, lịch tập hay thực đơn?"
        )
    if re.fullmatch(r"(?:cam on|thanks|thank you)(?: ban| nhe| nha| nhieu| bot)*", clean):
        return Decision(action="INFO", reply="Rất vui được giúp bạn!")
    if query.role == "TRAINER":
        if (
            _CREATE.search(clean) and _CALENDAR.search(clean) and not _QUESTION.search(clean)
        ) or re.search(r"\b(?:luu|ap dung|huy|thay|sua|xoa|doi|lay du lieu)\b", clean):
            return Decision(action="BLOCK", reply=RESTRICTED)
        return Decision(action="KNOWLEDGE")
    if _QUESTION.search(text):
        return Decision(action="KNOWLEDGE")
    if query.context == "PENDING" and _PENDING_CANCEL.fullmatch(clean):
        return Decision(action="CANCEL_PENDING", reply="Đã hủy yêu cầu đang chờ.")
    for action, pattern in _COMMANDS.items():
        if re.fullmatch(pattern, clean):
            if not query.active:
                return ask(TARGET if query.context == "MULTIPLE" else NO_DRAFT)
            if action == "ACCEPT" and query.collecting:
                return ask(
                    "Bản nháp còn thiếu thông tin. Bạn muốn hoàn tất bản nháp trước khi lưu không?"
                )
            return Decision(action=action, scope=query.scope)
    if re.search(r"\b(?:luu|chap nhan|ap dung|xac nhan|tu choi|huy ban nhap|huy de xuat)\b", clean):
        return Decision(
            action="INFO",
            reply="Hãy mở bản nháp để xem lại nội dung và xác nhận thao tác. Lịch cá nhân vẫn giữ nguyên.",
        )
    if _UNDO.fullmatch(clean):
        if query.active and not query.collecting:
            return Decision(action="UNDO", scope=query.scope)
        return ask(TARGET if query.context == "MULTIPLE" else NO_DRAFT)
    for action, pattern in (("RETRY", _RETRY), ("SHOW", _SHOW)):
        if pattern.fullmatch(clean):
            if query.active:
                if action == "RETRY" and not query.collecting:
                    return Decision(action="SHOW", scope=query.scope)
                return Decision(action=action, scope=query.scope)
            if query.context != "PENDING":
                return ask(TARGET if query.context == "MULTIPLE" else NO_DRAFT)
    return None


class DialogueState(TypedDict, total=False):
    query: DialogueRequest
    usage: Usage
    candidate: TurnDecision
    decision: Decision
    render_request: RenderRequest
    rendered: Rendered


def _v5(q: DialogueRequest) -> TurnRequest:
    return TurnRequest(
        message=q.message,
        context=q.context,
        collecting=q.collecting,
        missing=q.missing,
        pendingScope=q.pendingScope,
        canRemember=q.canRemember,
        allowModel=q.allowModel,
    )


def _calendar(q, facts=()):
    # Only the question explicitly presented to the student may bind a short "no".
    # Missing measurement coverage is not a second question about allergies.
    missing = q.missing
    if "ASK_ALLERGY" in missing and not any(
        k in {"limitations", "limitationsStatus"} or k.startswith("ASK_") and k != "ASK_ALLERGY"
        for k in missing
    ):
        missing = ["ASK_ALLERGY"]
    return extract_slots(
        q.message, q.today, missing, [f.model_dump() for f in facts], q.durationDays
    )


def _memory(q, candidate: TurnDecision):
    if candidate.action == "FORGET":
        return Decision(
            action="FORGET",
            scope="WORKOUT",
            reply="Mình đã xóa tùy chọn tập đã ghi nhớ. Các lịch trước đây vẫn giữ nguyên.",
        )
    if not q.canRemember or candidate.action != "REMEMBER":
        return ask(QUESTIONS.get(candidate.reason, QUESTIONS["MEMORY"]))
    data = {f.field: int(f.value) for f in candidate.facts}
    count, minutes = data["sessions"], data["minutes"]
    return Decision(
        action="REMEMBER",
        scope="WORKOUT",
        slots={"preferredDaysPerWeek": count, "preferredSessionMinutes": minutes},
        reply=f"Mình sẽ nhớ {count} buổi/tuần, {minutes} phút/buổi cho lịch tập mới trong 30 ngày.",
    )


def _recurring(q, text):
    if (
        not q.active
        or q.collecting
        or q.context == "MEALS"
        or _LOCAL.search(text)
        or not _EXCLUSION.search(text)
    ):
        return None
    if "?" in text or re.search(
        r"\b(?:mon|bua|thuc don|phan an|doi bai|thay|nhac|gio|neu|hoac|nhung)\b|\d+h", text
    ):
        return ask(
            "Bạn muốn thay đổi những ngày nghỉ cố định nào trong tuần? Mình chưa chỉnh bản nháp."
        )
    fields = _calendar(q)
    slots = fields["slots"]
    if fields.get("question") or not slots.get("unavailableWeekdays"):
        return ask(fields.get("question") or "Bạn muốn nghỉ cố định những thứ nào mỗi tuần?")
    if set(slots) - {"unavailableWeekdays", "preferredDaysPerWeek"}:
        return ask("Bạn muốn đổi ngày nghỉ hằng tuần hay chỉnh cả thông tin của buổi tập?")
    if q.currentFrequency == 7 and len(slots["unavailableWeekdays"]) == 1:
        slots.setdefault("preferredDaysPerWeek", 6)
    return Decision(action="RESCHEDULE", scope=q.scope, slots=slots)


def preflight(state: DialogueState):
    q = state["query"]
    text = fold(q.message)
    fixed = guard(q, text)
    if fixed:
        return {"decision": fixed}
    if len(q.message) > 600:
        return {
            "decision": ask(
                "Bạn có thể tóm tắt yêu cầu dưới 600 ký tự để mình kiểm tra trọn ý không?"
            )
        }
    command = turn_graph.memory(_v5(q), text)
    if command:
        return {"decision": _memory(q, command)}
    if q.context == "MULTIPLE" and (
        _CALENDAR.search(text) or turn_graph.targets(text) or turn_graph._EDIT.search(text)
    ):
        return {"decision": ask(TARGET)}
    if (
        q.active
        and not q.collecting
        and (turn_graph._EDIT.search(text) or _LOCAL.search(text) or _EXCLUSION.search(text))
    ):
        check = clarify_edit(
            q.message, recurring=not _LOCAL.search(text) and bool(_EXCLUSION.search(text))
        )
        if check:
            return {"decision": ask(check)}
        recurring = _recurring(q, text)
        if recurring:
            return {"decision": recurring}
        if (turn_graph._EDIT.search(text) or _LOCAL.search(text)) and (
            re.search(r"\b(?:thu|tuan|ngay|buoi|bua|bai|mon|hom|tap|mai|khau phan)\b", text)
            or turn_graph._TIME.search(text)
        ):
            return {"decision": Decision(action="EDIT", scope=q.scope)}
    if re.search(
        r"\b(?:khong|ko|k|dung|chua) (?:muon |can )?(?:tao|lap|len|doi|sua|them|xoa|huy)\b", text
    ):
        return {
            "decision": ask(
                "Bạn muốn giữ nguyên phần nào và chỉnh phần nào? Mình chưa thay đổi lịch."
            )
        }
    if q.context == "EMPTY" and not (_CALENDAR.search(text) or turn_graph.targets(text)):
        return {"decision": Decision(action="KNOWLEDGE")}
    if (
        q.context == "EMPTY"
        and not _CREATE.search(text)
        and ("?" in text or _QUESTION.search(text))
    ):
        return {"decision": Decision(action="KNOWLEDGE")}
    return {}


def route_known(state: DialogueState):
    q = state["query"]
    text = fold(q.message)
    # Normalize a first-person request only for intent detection. The original
    # utterance remains the source of calendar, preference and safety facts.
    base = _v5(q)
    if q.context == "EMPTY":
        direct = re.sub(
            r"^(?:toi|minh|em|to) (?:dang |rat )?(?:muon|can) (?:ban )?(?=(?:lo|tao|lap|len|lam|xep|soan|goi y) )",
            "",
            text,
        )
        if direct != text:
            text = direct
            base = base.model_copy(update={"message": direct})
    # Both deliverables can be explicit even when workout preferences are still missing.
    if (
        q.context == "EMPTY"
        and turn_graph.explicit_pair(text)
        and re.match(r"^(?:hay |ban |vui long )?(?:lo|tao|lap|len|lam|xep|soan|goi y) ", text)
        and re.search(r"\b\d{1,2} ngay\b", text)
        and not re.search(
            r"[?;]|\b(?:chi|thoi|nhung|hoac|neu|chua|giu|tru|bo|sua|doi|huy|dung|khong|k|ko|ca hai|ca 2|combo)\b",
            text,
        )
    ):
        return {"candidate": turn_graph.decide("CREATE", "BOTH")}
    fast = turn_graph.obvious(base)
    if fast and fast.action != "PASS":
        return {"candidate": fast}
    # Keep a pending two-part request when one short answer supplies just one field.
    if q.collecting or q.context == "PENDING":
        selected = turn_graph.targets(text)
        extra = _ADD.search(text) and selected in {"WORKOUT", "MEALS"} and selected != q.scope
        if extra and q.active and q.context != selected and q.scope != "BOTH":
            return {"candidate": turn_graph.decide("ADD", selected)}
        if extra and q.context == "PENDING" and q.scope in {"MEALS", "WORKOUT"}:
            return {"candidate": turn_graph.decide("CONTINUE", "BOTH")}
        if q.context == "PENDING" and "SCOPE" in q.missing and selected:
            return {"candidate": turn_graph.decide("CONTINUE", selected)}
        if not _CREATE.search(text) and not text.endswith("?"):
            cal = _calendar(q)
            if any(cal.values()) or _SHOW.fullmatch(text.rstrip(".!")):
                return {"candidate": turn_graph.decide("CONTINUE", q.scope)}
    return {}


async def interpret(state: DialogueState):
    q = state["query"]
    base = _v5(q)
    usage = state["usage"]
    proposal = await turn_graph.infer(base, usage) if q.allowModel else None
    text = fold(q.message)
    if proposal is not None:
        candidate = turn_graph.validate(base, proposal)
        if candidate.action != "PASS":
            return {"candidate": candidate}
        if not (_CALENDAR.search(text) and _CREATE.search(text)):
            return {"decision": Decision(action="KNOWLEDGE")}
    # No dispatch on uncertain scope, unavailable model, or failed grounding.
    if not q.collecting and not (_CALENDAR.search(text) or turn_graph.targets(text)):
        return {"decision": Decision(action="KNOWLEDGE")}
    return {"decision": ask(UNAVAILABLE)}


def bind(q: DialogueRequest, c: TurnDecision) -> Decision:
    if c.action == "ASK":
        return ask(QUESTIONS.get(c.reason, AMBIGUOUS))
    if c.action == "EDIT":
        if q.active and not q.collecting:
            return Decision(action="EDIT", scope=q.scope)
        return ask(TARGET)
    if c.action not in ("CREATE", "CONTINUE", "ADD"):
        return ask(UNAVAILABLE)
    fields = _calendar(q, c.facts)
    slots = fields["slots"]
    scope = c.scope or q.scope
    if fields.get("question"):
        return ask(fields["question"])
    if c.action == "ADD":
        if (
            q.context not in ("MEALS", "WORKOUT")
            or scope not in ("MEALS", "WORKOUT")
            or q.context == scope
        ):
            return ask(TARGET)
        if fields.get("startDate") or fields.get("durationDays"):
            return ask("Bạn muốn dùng cùng khoảng ngày với bản nháp hay tạo một kế hoạch riêng?")
        return Decision(action="ADD", scope=scope, slots=slots)
    if q.active and q.collecting and c.action == "CONTINUE":
        if scope != q.scope:
            return ask(SCOPE)
        if not slots:
            return Decision(action="SHOW", scope=scope)
        return Decision(action="CONTINUE", scope=scope, slots=slots)
    if q.context not in ("EMPTY", "PENDING") or c.action == "CONTINUE" and q.context != "PENDING":
        return ask(TARGET)
    if not scope:
        return ask(SCOPE)
    days = fields.get("durationDays") or q.durationDays
    start = fields.get("startDate") or q.startDate
    if isinstance(start, str):
        start = dt.date.fromisoformat(start)
    reply = None
    if days is None:
        reply = f"Bạn muốn lên {LABELS[scope]} trong bao nhiêu ngày (từ 1 đến 90 ngày)?"
    elif start is None:
        if (
            "START" in q.missing
            or q.context == "PENDING"
            and re.fullmatch(r"\s*\d+[.!]?\s*", q.message)
        ):
            reply = f"Bạn muốn bắt đầu {LABELS[scope]} {days} ngày từ ngày nào?"
        else:
            start = q.today
    return Decision(
        action="CONTINUE" if q.context == "PENDING" else "CREATE",
        scope=scope,
        durationDays=days,
        startDate=start,
        slots=slots,
        reply=reply,
    )


def supervise(state: DialogueState):
    return {"decision": bind(state["query"], state["candidate"])}


def _question(r: RenderRequest) -> str:
    missing = set(r.missing) | {r.reason}
    if "WF_UNKNOWN_ALLERGIES" in missing or "ASK_ALLERGY" in missing:
        return "Bạn có dị ứng thực phẩm nào không?"
    if "WF_MISSING_NUTRITION_TARGET" in missing or "ASK_GOAL" in missing:
        return "Bạn muốn tăng cơ, giảm mỡ, duy trì cân nặng hay có mục tiêu ăn uống nào khác?"
    if "ASK_DURATION" in missing or "DURATION" in missing:
        return "Bạn muốn kế hoạch kéo dài bao nhiêu ngày?"
    if "START" in missing:
        return "Bạn muốn bắt đầu từ ngày nào?"
    if "ASK_SCHEDULE" in missing or "INFEASIBLE_SCHEDULE" in missing:
        return "Bạn có thể tập vào những thứ nào trong tuần?"
    if "RETRY" in missing or r.reason.startswith(("WF_PROVIDER_", "WF_INSUFFICIENT_TOKEN")):
        return "Mình chưa hoàn tất kế hoạch. Bạn muốn thử lại không?"
    return workout_question(r.missing) or "Bạn xem lại thông tin còn thiếu trong bản nháp nhé."


def compose(r: RenderRequest) -> str:
    # Detail comes from an authenticated graph question or validated patch summary.
    # Do not use it for role decisions, failures or generic success claims.
    if r.result == "BLOCKED":
        return RESTRICTED
    if r.reason == "WF_FEATURE_DISABLED":
        return "Tính năng này đang tắt. Mình chưa thay đổi kế hoạch."
    if r.result == "INSUFFICIENT_DATA":
        return (
            "Mình chưa đủ dữ liệu để thực hiện yêu cầu. Bạn kiểm tra lại bản nháp và thử lại nhé."
        )
    detail = (r.detail or "").strip()
    if detail and (
        len(detail) > 600
        or any(c in detail for c in ("\n", "\r", "<", ">", "{", "}", "http://", "https://"))
    ):
        detail = ""
    if detail.startswith("PATCH_"):
        from app.agent_v2.patch_render_v6 import render_patch

        expected = "PATCH_OK:" if r.result == "PROPOSAL_DRAFT" else "PATCH_ERR:"
        if (
            r.action in {"EDIT", "UNDO"}
            and r.result in {"PROPOSAL_DRAFT", "CLARIFICATION_REQUIRED", "INFORMATION"}
            and detail.startswith(expected)
        ):
            message = render_patch(detail)
            if message:
                if "REPLACE_FOOD|" in detail or "SCALE_PORTION|" in detail:
                    message += " Bạn nên kiểm tra lại calo và macro của phần vừa chỉnh."
                return message
        detail = ""
    if r.result == "CLARIFICATION_REQUIRED":
        if (
            r.mealsReady
            and "UNVERIFIED_MENU" in r.missing
            and r.action in {"SHOW", "CREATE", "CONTINUE", "RETRY"}
            and not r.combined
        ):
            period = f" {r.days} ngày" if r.days else ""
            return (
                f"Đã có thực đơn gợi ý{period}. Bạn có thể thay món hoặc chỉnh khẩu phần. "
                "Mình chưa xác minh đầy đủ dinh dưỡng và thành phần của từng món."
            )
        if detail:
            return detail
        kept = ""
        if r.combined and r.workoutReady and not r.mealsReady:
            kept = "Lịch tập vẫn được giữ. "
        if r.combined and r.mealsReady and not r.workoutReady:
            kept = "Thực đơn vẫn được giữ. "
        return kept + _question(r)
    if r.result == "INFORMATION":
        if r.action == "ACCEPT":
            return "Đã lưu vào kho giáo án. Lịch cá nhân chưa thay đổi."
        if r.action in {"REJECT", "CANCEL"}:
            return "Đã từ chối đề xuất." if r.action == "REJECT" else "Đã hủy bản nháp."
        if r.action in {"EDIT", "UNDO"} and detail:
            return detail
        return "Bạn có thể kiểm tra trạng thái hiện tại trong ứng dụng."
    if r.result != "PROPOSAL_DRAFT":
        return "Mình chưa xác nhận được kết quả. Bạn kiểm tra lại trạng thái bản nháp nhé."
    scope = "BOTH" if r.combined else r.scope
    if scope == "BOTH" and r.workoutReady != r.mealsReady:
        kept = "lịch tập" if r.workoutReady else "thực đơn"
        pending = "thực đơn" if r.workoutReady else "lịch tập"
        return f"Bản nháp đang có {kept}. Mình chưa hoàn tất {pending}. " + (
            _question(r) if r.missing else "Bạn muốn tiếp tục phần này không?"
        )
    if not (r.workoutReady or r.mealsReady):
        return _question(r)
    ready = "BOTH" if r.workoutReady and r.mealsReady else "WORKOUT" if r.workoutReady else "MEALS"
    label = LABELS[ready]
    period = f" {r.days} ngày" if r.days else ""
    if r.action == "SHOW":
        return f"Bản nháp hiện có {label}{period}. Bạn muốn xem hay điều chỉnh phần nào?"
    if scope and scope != ready and ready != "BOTH":
        return f"Bản nháp hiện có {label}{period}. Mình chưa hoàn tất {LABELS[scope]}."
    verb = "tạo" if r.action == "CREATE" else "cập nhật"
    note = ""
    if r.mealsReady and "UNVERIFIED_MENU" in r.missing:
        note = " Dinh dưỡng và thành phần của từng món chưa được xác minh đầy đủ."
    return f"Đã {verb} bản nháp {label}{period}. Bạn có thể xem lại trước khi lưu.{note}"


def render_result(state: DialogueState):
    return {"rendered": Rendered(reply=compose(state["render_request"]))}


def build_dialogue():
    graph = StateGraph(DialogueState)
    for node in (preflight, route_known, interpret, supervise, render_result):
        graph.add_node(node)
    graph.add_conditional_edges(
        START,
        lambda s: "render_result" if "render_request" in s else "preflight",
        ["render_result", "preflight"],
    )
    graph.add_edge("render_result", END)
    graph.add_conditional_edges(
        "preflight", lambda s: END if s.get("decision") else "route_known", [END, "route_known"]
    )
    graph.add_conditional_edges(
        "route_known",
        lambda s: "supervise" if s.get("candidate") else "interpret",
        ["supervise", "interpret"],
    )
    graph.add_conditional_edges(
        "interpret", lambda s: END if s.get("decision") else "supervise", [END, "supervise"]
    )
    graph.add_edge("supervise", END)
    return graph.compile()


_graph = build_dialogue()


async def dialogue(q: DialogueRequest) -> tuple[Decision, Usage]:
    usage = Usage()
    with tracing_context(enabled=False):
        try:
            result = await _graph.ainvoke({"query": q, "usage": usage})
            return result["decision"], usage
        except (ValidationError, ValueError, IndexError, OverflowError):
            # Never open a legacy dispatch path when structured interpretation fails.
            return ask(UNAVAILABLE), usage


async def render(r: RenderRequest) -> Rendered:
    with tracing_context(enabled=False):
        result = await _graph.ainvoke({"render_request": r})
    return result["rendered"]
