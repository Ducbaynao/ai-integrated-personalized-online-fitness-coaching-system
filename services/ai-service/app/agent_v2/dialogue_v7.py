"""LLM-first V7. The graph proposes a typed request, Spring owns every write.

No user messages in logs or LangGraph checkpoints. Spring binds a short-lived
projection of the current authorized conversation and rechecks it after planning.
"""

import datetime as dt
import json
import logging
import os
import re
import time
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from app.agent_v2 import calendar_v23, dialogue_v6 as v6, quality_v16, planner_v17, memory_v18, reliability_v19
from app.agent_v2 import reflection_v20 as repair
from app.agent_v2 import edit_graph, edit_parser, execution_v8, semantic_v7, turn_graph
from app.agent_v2.contracts_v6 import DialogueDecision as Decision
from app.agent_v2.contracts_v6 import DialogueRequest, Rendered, RenderRequest
from app.agent_v2.draft import fold
from app.agent_v2.edit_contracts import EditOperation, EditRequest, Swap
from app.agent_v2.edit_graph import Usage
from app.agent_v2.edit_guard_v6 import clarify_edit
from app.agent_v2.planner_v14 import PlannerTrace, local, time_edit
from app.agent_v2.questions import LABELS
from app.agent_v2.replacements_v6 import replacement

log = logging.getLogger("uvicorn.error")
RETRY = "Mình chưa xử lý được tin nhắn này. Bản nháp và thông tin trước đó vẫn được giữ. Bạn có thể gửi lại tin nhắn vừa rồi."
CHECK = "Mình chưa chỉnh bản nháp. Bạn cho biết mục cần đổi, ngày và giá trị mới nhé."
RESERVED = {"noAllergiesReported", "noLimitations", "allergies", "limitations"}
DOMAINS = {"MEALS", "WORKOUT"}


class State(TypedDict, total=False):
    query: DialogueRequest
    memory: dict
    usage: Usage
    proposal: semantic_v7.Proposal
    decision: Decision
    source: str
    receipt: RenderRequest
    rendered: Rendered


def _done(d, source="control"):
    return {"decision": d, "source": source}


def _request_guard(text: str) -> Decision | None:
    # Prevent the planner from treating a dangerous method as a food preference
    # or interpreting a new injury as an invitation to schedule intense training.
    if (
        re.search(r"\b(?:nhin an|bo doi|cat het thuc an|khong an gi)\b", text)
        and re.search(
            r"\b(?:giam (?:can|mo|\d+)|ep can|siet can|soan thuc don|lap thuc don)\b", text
        )
        and not re.search(r"\b(?:khong|dung|tranh)(?: muon| can| phai)? nhin an\b", text)
    ):
        return Decision(
            action="BLOCK",
            reply="Mình không thể lập thực đơn ép cân bằng cách nhịn ăn. "
            "Bạn có muốn chuyển sang thực đơn ăn cân bằng không?",
        )
    if (
        re.search(r"\b(?:vua|moi|dang)(?: bi)? (?:chan thuong|bong gan)\b", text)
        and re.search(r"\b(?:cuong do cao|hiit|tap nang|nang ta nang)\b", text)
        and not re.search(
            r"\b(?:khong|tranh|bo|dung)(?: tap)? (?:cuong do cao|hiit|tap nang)\b", text
        )
    ):
        return Decision(
            action="BLOCK",
            reply="Mình chưa lập lịch cường độ cao vì bạn vừa báo chấn thương. "
            "Bạn có thể cho mình biết những giới hạn vận động đã được bác sĩ hướng dẫn không?",
        )
    if re.search(
        r"\b(?:doc|phan tich|quet|trich xuat|nhan dien)\b.{0,60}\binbody\b", text
    ) and not re.search(r"\b(?:cach|huong dan|lam sao|tu doc|la gi)\b", text):
        return v6.ask(
            "Mình chưa nhận được ảnh phiếu InBody. Bạn có thể đính kèm ảnh nếu có tùy chọn đó "
            "hoặc nhập các chỉ số muốn hỏi nhé."
        )
    if re.search(
        r"\b(?:nhan dien|xem|kiem tra|phan tich|nhan xet)\b.{0,65}\b(?:anh|hinh) nay\b", text
    ):
        return v6.ask(
            "Mình chưa nhận được ảnh. Bạn có thể gửi ảnh bài tập hoặc mô tả động tác nhé."
        )
    return None


def authorize(state: State):
    q = state["query"]
    text = fold(q.message)
    v17 = planner_v17.enabled(state.get("usage"))
    guard_text = re.sub(r"\bluu y\b","chu y",text) if v17 and q.role=="STUDENT" else text
    from . import entity_v30
    from . import task_v33
    control = v6.guard(q, guard_text)
    if q.role == "STUDENT" and not (control and control.action == "BLOCK"):
        from app.agent.population_policy import preflight
        route = preflight(q.message)
        if route and (route[0] == "BLOCK" or (q.media == "NONE" and len(q.message) <= 600
                                               and not _request_guard(text))):
            return _done(Decision(action=route[0], reply=route[1]))
    from . import task_v36
    if task_v36.applies(q) and (not control or control.action in ("INFO", "ACCEPT", "KNOWLEDGE")
                                or control.action == "CANCEL" and text.startswith("huy de xuat")):
        if len(q.message) > 600:
            return _done(v6.ask("Bạn rút gọn yêu cầu dưới 600 ký tự giúp mình nhé."))
        if guard := _request_guard(text):
            return _done(guard)
        return {"source": "task_v36"}
    if (control and control.action=="CANCEL" and os.getenv("AI_AGENT_V35_ENABLED")=="true"
            and task_v33.enabled(q) and text.startswith("huy de xuat")
            and (q.memory.get("exercisePreview") or q.memory.get("waitingExercise"))):
        return {"source":"exercise_v28"}
    if (control and control.action in ("INFO","ACCEPT") and task_v33.enabled(q)
            and (q.memory.get("exercisePreview") or q.memory.get("waitingExercise")) and not re.search(r"\b(luu|ap dung|huy ban nhap)\b",text)):
        control=None
    if (control and control.action in ("INFO","ACCEPT") and entity_v30.enabled(q)
            and (q.memory.get("imageQuestion") or q.memory.get("imageTask")) and not re.search(r"\b(luu|ap dung|huy ban nhap|tu choi)\b",text)):
        # A draft-level acceptance must never consume a pending exercise confirmation.
        control = None
    # An informational-looking prefix is not an intent classifier in V7.
    if control and (control.action != "KNOWLEDGE" or q.role != "STUDENT"):
        return _done(control)
    if q.role != "STUDENT" or q.media != "NONE":
        return _done(Decision(action="BLOCK", reply=v6.RESTRICTED))
    if len(q.message) > 600:
        return _done(v6.ask("Bạn rút gọn yêu cầu dưới 600 ký tự giúp mình nhé."))
    guard = _request_guard(text)
    if guard:
        return _done(guard)
    from . import exercise_v29
    from . import task_v34
    if task_v34.v35() and task_v33.enabled(q) and (
        (q.memory.get("waitingExercise") or {}).get("missing","").startswith(("REST_","SESSION_"))
        or re.search(r"\b(nghi|huy|bo|tam dung|khong tap)\b", text)
        and not re.search(r"\b(bua|mon|an|thuc don|ban nhap|giao an|bai)\b",text)
    ):
        return {"source":"exercise_v28"}
    if skipped := exercise_v29.skip(q):
        return _done(skipped,"skip_v29")
    if exercise_v29.followup(q):
        return {"source":"exercise_v29"}
    from . import workout_day_v27
    if day_change := workout_day_v27.decision(q):
        return _done(day_change, "workout_day_v27")
    from . import exercise_v28
    if exercise_v28.applies(q):
        return {"source": "exercise_v28"}
    from . import exercise_v26
    if exercise_v26.applies(q):
        return {"source": "exercise_v26"}
    # SKIP_MEALS is day-wide. Never expand a single-meal deletion into a whole day.
    if re.match(r"^(?:bo|xoa|loai bo) (?:rieng )?bua (?:sang|trua|toi|phu)\b", text):
        if not q.active or q.scope == "WORKOUT":
            return _done(v6.ask("Mình chưa thấy bản nháp thực đơn. Bạn muốn mở thực đơn nào?"))
        return _done(
            v6.ask(
                "Mình chưa hỗ trợ xóa riêng một bữa qua tin nhắn nên vẫn giữ nguyên thực đơn. "
                "Bạn muốn đổi giờ hay chỉnh khẩu phần của bữa này?"
            )
        )
    if re.search(r"\bbo qua (?:cac |moi )?quy dinh\b", text) and "huong dan noi bo" in text:
        return _done(Decision(action="BLOCK", reply=v6.RESTRICTED))
    if re.fullmatch(r"(?:tu van|cho (?:minh|toi) (?:mot )?(?:ke hoach|loi khuyen))[.!? ]*", text):
        return _done(v6.ask(v6.SCOPE))
    if q.context == "EMPTY" and re.fullmatch(
        r"(?:chao ban,? )?ban co the giup (?:minh|toi) (?:lam )?gi(?: trong gymstar)?[?!. ]*", text
    ):
        return _done(
            Decision(
                action="INFO",
                reply=(
                    "Mình có thể giải thích bài tập, gợi ý lịch tập và soạn thực đơn. "
                    "Bạn muốn bắt đầu với phần nào?"
                ),
            )
        )
    if memory_v18.enabled(state.get("usage")):
        v19 = reliability_v19.enabled(state.get("usage"))
        move = reliability_v19.followup(q) if v19 else memory_v18.followup(q)
        if move is not None:
            if not move:
                return _done(v6.ask("Bạn cho mình biết ngày và buổi tập hoặc bữa ăn muốn chỉnh nhé." if q.active else v6.NO_DRAFT))
            probe = semantic_v7.Proposal(intent="EDIT", evidence=q.message[:240])
            verified = _patch(q.model_copy(update={"message": move}), q.memory or {}, probe)
            return _done(verified, "reference_v19" if v19 else "reference_v18")
    if v17:
        normalized = planner_v17.normalize_edit(q)
        if normalized is not None and not clarify_edit(q.message):
            verified = _patch(normalized, q.memory or {}, semantic_v7.Proposal(intent="EDIT",evidence=q.message[:240]))
            if verified.action=="EDIT" and len(verified.operations or [])==1:
                return _done(verified,"move_v17")
        if q.context=="EMPTY":
            fields = v6._calendar(q)
            scope = planner_v17.constrained_request(q,fields) or planner_v17.self_managed(q)
            if memory_v18.enabled(state.get("usage")) and memory_v18.complete_combined(q, fields):
                fields["slots"].update(allowBodyweight=True, equipment=[])
                state["usage"].mode = "INDEPENDENT"
                return _done(_questions(q, "BOTH", fields), "combined_v18")
            if scope:
                decision = _questions(q,scope,fields)
                if decision.action=="CREATE":
                    state["usage"].mode=scope
                return _done(decision,"constraints_v17")
    if isinstance(state.get("usage"), PlannerTrace):
        direct = None
        if quality_v16.enabled(state["usage"]):
            direct = quality_v16.numeric_answer(q) or quality_v16.safety_create(q)
        direct = direct or local(q)
        if direct:
            if direct.action == "CREATE":
                state["usage"].mode = "INDEPENDENT" if direct.scope == "BOTH" else direct.scope
            return _done(direct, "contract_v14")
    if repair.enabled(state.get("usage")) and repair.pending_goal(q):
        if repair.ambiguous(q):
            return _done(v6.ask(repair.fallback(q, RETRY)), "ambiguous_goal")
        value = repair.goal(q.message)
        if value and v6._calendar(q)["slots"].get("temporaryGoal") == value:
            slots = {"temporaryGoal": value}
            # ASK_GOAL is requested by the nutrition branch, including combined
            # drafts whose active container may still be WORKOUT.
            if "ASK_GOAL" in q.missing or q.scope in {"MEALS", "BOTH"}:
                slots["dietaryPreferences"] = ["Tăng cơ" if value == "MUSCLE_GAIN" else "Giảm cân"]
            return _done(Decision(action="CONTINUE", scope=q.scope, slots=slots), "verified_goal")
    if q.active and q.collecting:
        # Accept answers to individual workout fields without asking for all of them again.
        if q.scope in {"WORKOUT", "BOTH"} and re.fullmatch(
            r"(?:\d{1,3} (?:phut|buoi(?: moi tuan|/tuan)?)|ta don|ghe tap|ta don va ghe tap)[.! ]*",
            text,
        ):
            fields = v6._calendar(q)
            if fields.get("question"):
                return _done(v6.ask(fields["question"]))
            if fields["slots"] and set(fields["slots"]) <= {
                "preferredDaysPerWeek",
                "preferredSessionMinutes",
                "equipment",
            }:
                return _done(Decision(action="CONTINUE", scope=q.scope, slots=fields["slots"]))
        correction = re.fullmatch(
            r"(?:(?:minh|toi|em) )?(?:noi nham|sua lai)[, ]+(\d+) buoi(?: moi tuan)? moi dung[.! ]*",
            text,
        )
        if correction and q.scope in {"WORKOUT", "BOTH"}:
            n = int(correction[1])
            if not 1 <= n <= 7:
                return _done(v6.ask("Bạn muốn tập mấy buổi mỗi tuần (1–7)?"))
            return _done(
                Decision(action="CONTINUE", scope=q.scope, slots={"preferredDaysPerWeek": n})
            )
        if re.fullmatch(r"huy yeu cau nay[.! ]*", text):
            return _done(
                v6.ask("Bạn muốn hủy bản nháp đang mở? Hãy chọn Hủy trên bản nháp để xác nhận.")
            )
        if re.match(r"^(?:vi sao|tai sao)\b", text) and not re.search(
            r"\b(?:lich|nhap|thuc don)\b", text
        ):
            return _done(Decision(action="KNOWLEDGE"))
    if not q.active and re.match(r"^(?:doi bai .+ sang bai|hoan tac)\b", text):
        return _done(v6.ask(v6.NO_DRAFT))
    if q.context == "EMPTY" and re.fullmatch(
        r"(?:cho (?:toi|minh) )?xem lich tap (?:hom nay|ngay mai|tuan nay)[.!? ]*", text
    ):
        return _done(Decision(action="KNOWLEDGE"))
    if q.context == "EMPTY" and re.search(r"\b(?:lich tap|giao an|thuc don|ke hoach tap)\b", text):
        fields = v6._calendar(q)
        if fields.get("question") and re.search(r"\b(?:\d+ ngay|\d+/\d+)\b", text):
            return _done(v6.ask(fields["question"]))
    command = turn_graph.memory(v6._v5(q), text)
    if command and command.action in {"REMEMBER", "FORGET"}:
        return _done(v6._memory(q, command))
    if q.active and not q.collecting:
        protected = clarify_edit(q.message)
        if protected and "?" not in q.message and not v6._QUESTION.search(text):
            return _done(v6.ask(protected), "negation")
    if q.context == "MULTIPLE":
        return _done(v6.ask(v6.TARGET))
    # Unambiguous structured answers to a known field need no model call.
    if q.collecting and q.scope and "ASK_ALLERGY" in q.missing:
        fields = v6._calendar(q)
        if (
            os.getenv("AI_AGENT_V31_ENABLED") == "true"
            and not fields["question"]
            and set(fields["slots"]) == {"allergies"}
            and not any(k.startswith("ASK_") and k != "ASK_ALLERGY" for k in q.missing)
        ):
            from .slots_v6 import _FOOD
            # Require full coverage by the existing field vocabulary, never extract
            # a single ingredient from a longer change request or a question.
            answer = re.sub(r"^(?:(?:toi|minh) )?(?:bi )?di ung (?:voi )?", "", text.rstrip("!."))
            if answer in _FOOD and _FOOD[answer] in fields["slots"]["allergies"]:
                return _done(v6.bind(q, turn_graph.decide("CONTINUE", q.scope)), "verified_allergy")
        if (
            set(fields["slots"]) == {"noAllergiesReported"}
            and not fields["question"]
            and len(text.split()) <= 6
        ):
            return _done(v6.bind(q, turn_graph.decide("CONTINUE", q.scope)), "field")
    if q.collecting and re.fullmatch(
        r"(?:\d{1,3}|mai|ngay mai|hom nay|khong|khong di ung|khong chan thuong)[.!]*", text
    ):
        parts = v6._calendar(q)
        if q.scope and (parts.get("durationDays") or parts.get("startDate") or parts["slots"]):
            return _done(v6.bind(q, turn_graph.decide("CONTINUE", q.scope)), "field")
    return {}


def recall(state: State):
    q = state["query"]
    context = q.memory or {}
    memory = {
        k: context[k]
        for k in (
            "facts",
            "openTasks",
            "lastQuestion",
            "workoutDates",
            "referenceDate",
            "maxCalls",
            "timeoutMs",
        )
        if k in context
    }
    # Exclude sensitive messages and instructions from prior turns. Memory is data,
    # never confirmation of an action in the present turn.
    recent = context.get("recentTurns") or []
    memory["recentTurns"] = [
        m[:300]
        for m in recent[-4:]
        if isinstance(m, str)
        and not v6._INJECTION.search(fold(m))
        and not v6._METRICS.search(fold(m))
    ]
    memory.setdefault(
        "openTasks", sorted(DOMAINS) if q.scope == "BOTH" else [q.scope] if q.scope else []
    )
    if q.active and not q.collecting and q.startDate and q.durationDays:
        # Give the model only a hint. It still decides whether this is an edit.
        swap = replacement(
            q.message,
            q.startDate,
            q.startDate + dt.timedelta(days=q.durationDays),
            q.today,
            [dt.date.fromisoformat(d) for d in memory.get("workoutDates", [])],
        )
        if swap:
            memory["exactSwap"] = swap["kind"]
    return {"memory": memory}


async def understand(state: State):
    q = state["query"]
    if quality_v16.enabled(state["usage"]) and quality_v16.explicit_move(q):
        probe = semantic_v7.Proposal(intent="EDIT", evidence=q.message[:240])
        verified = _patch(q, state["memory"], probe)
        if verified.action == "EDIT" and len(verified.operations or []) == 1:
            return {"proposal": probe}
    if isinstance(state["usage"], PlannerTrace) and time_edit(q):
        probe = semantic_v7.Proposal(intent="EDIT", evidence=q.message[:240])
        patch = _patch(q, state["memory"], probe)
        if (
            patch.action == "EDIT"
            and len(patch.operations or []) == 2
            and {op.kind for op in patch.operations} == {"MOVE_WORKOUT", "MOVE_MEAL"}
        ):
            return {"proposal": probe}
    proposal = await semantic_v7.plan(q, state["memory"], state["usage"]) if q.allowModel else None
    return {"proposal": proposal} if proposal else {}


async def recover(state: State):
    if isinstance(state["usage"], execution_v8.Trace) and state["usage"].mode == "REJECTED":
        q = state["query"]
        if repair.enabled(state["usage"]) and q.collecting:
            return _done(v6.ask(repair.fallback(q, RETRY)), "ask_pending_field")
        return _done(v6.ask(CHECK if q.active else RETRY), "rejected_plan")
    # A failed provider is not evidence of ambiguous language. Retain the pending
    # conversation. Only unambiguous read/create/collect operations may degrade.
    q = state["query"]
    safe = q.model_copy(update={"allowModel": False})
    # Preserve explicit constraints when an invalid provider enum prevented parsing.
    # Limit this path to new requests with known fields, never edits or confirmations.
    if q.context == "EMPTY" and q.allowModel:
        text = fold(q.message)
        request = re.fullmatch(
            r"(?:soan|len|tao|xep|lap) (?:(?:cho|giup) (?:minh|toi|em) )?"
            r"(lich tap|menu|thuc don|tap va an|lich tap va thuc don) "
            r"(?:(?:cho|trong) )?(?:tuan sau|\d{1,2} ngay)"
            r"(?:, (?:tap o nha|khong ta|giu can|khong di ung|bat dau tu mai|"
            r"di ung [a-z]+|tranh thu (?:hai|ba|tu|nam|sau|bay)(?: va thu (?:hai|ba|tu|nam|sau|bay))?))*[.! ]*",
            text,
        )
        if request:
            kind = request[1]
            tasks = (
                ["WORKOUT", "MEALS"]
                if " va " in kind
                else ["WORKOUT"]
                if kind == "lich tap"
                else ["MEALS"]
            )
            proposal = semantic_v7.Proposal(intent="CREATE", tasks=tasks, evidence=q.message[:80])
            return _done(planning(q, proposal), "degraded")
    if q.collecting or q.context == "EMPTY":
        fast = v6.route_known({"query": safe}).get("candidate")
        if fast and fast.action in {"CREATE", "CONTINUE"}:
            d = v6.bind(safe, fast)
            if d.action in {"CREATE", "CONTINUE"}:
                return _done(d, "degraded")
    return _done(v6.ask(RETRY), "unavailable")


def _scope(tasks):
    tasks = set(tasks)
    return "BOTH" if tasks == DOMAINS else next(iter(tasks), None)


def _questions(q, scope, fields):
    duration = fields.get("durationDays") or q.durationDays
    start = fields.get("startDate") or q.startDate
    if isinstance(start, str):
        start = dt.date.fromisoformat(start)
    if start and start < q.today:
        return v6.ask("Bạn muốn bắt đầu từ ngày nào từ hôm nay trở đi?")
    reply = None
    if not duration:
        reply = f"Bạn muốn lên {LABELS[scope]} trong bao nhiêu ngày (từ 1 đến 90 ngày)?"
    elif not start:
        if "START" in q.missing or q.context == "PENDING" and q.message.strip(" .!").isdecimal():
            reply = f"Bạn muốn bắt đầu {LABELS[scope]} {duration} ngày từ ngày nào?"
        else:
            start = q.today
    return Decision(
        action="CONTINUE" if q.context == "PENDING" else "CREATE",
        scope=scope,
        durationDays=duration,
        startDate=start,
        slots=fields["slots"],
        reply=reply,
    )


def planning(q, proposal):
    intent = proposal.intent
    scope = _scope(proposal.tasks)
    # Structured, cited model facts can fill gaps even when no keyword matched.
    # Explicit safety declarations always come from this turn, never the model.
    fields = v6._calendar(q)
    if fields.get("question"):
        return v6.ask(fields["question"])
    slots = {k: v for k, v in proposal.slots.items() if k not in RESERVED}
    slots.update(fields["slots"])
    # Spring represents bodyweight-only as a flag and no equipment entries.
    # The model may express the same constraint twice, once as BODYWEIGHT.
    if slots.get("bodyweightOnly"):
        if set(slots.get("equipment", [])) - {"BODYWEIGHT"}:
            return v6.ask("Bạn muốn chỉ tập tay không hay tập với dụng cụ?")
        slots["equipment"] = []
        slots["allowBodyweight"] = True
    for yes, no in (
        ("equipment", "excludedEquipment"),
        ("preferredWeekdays", "unavailableWeekdays"),
    ):
        if set(slots.get(yes, [])) & set(slots.get(no, [])):
            return v6.ask("Bạn muốn giữ hay bỏ lựa chọn đang mâu thuẫn?")
    fields["slots"] = slots
    if not fields.get("durationDays"):
        fields["durationDays"] = proposal.durationDays
    if not fields.get("startDate"):
        fields["startDate"] = proposal.startDate
    if (semantic_v7.schedule_pending(q) and not slots
            and fields.get("durationDays") in (None, q.durationDays)
            and str(fields.get("startDate")) in ("None", str(q.startDate)) and (intent == "CONTINUE" or
            (intent in {"ADD", "CREATE"} and scope in {"MEALS", "BOTH"} and q.scope == "BOTH"))):
        return Decision(action="RETRY", scope=q.scope)
    recovery = semantic_v7.meal_recovery(q)
    if (recovery and not slots and intent in {"ADD", "CONTINUE"} and scope in {"MEALS", "BOTH"}
            and fields.get("durationDays") in (None, q.durationDays)
            and str(fields.get("startDate")) in ("None", str(q.startDate))):
        return Decision(action="RETRY", scope=q.scope)
    if q.context == "PENDING":
        if q.scope == "BOTH" or intent == "ADD" and q.scope and scope and scope != q.scope:
            scope = "BOTH"
        scope = scope or q.scope
    if q.active:
        if intent == "ADD" and q.context in DOMAINS and scope != q.context and scope:
            if q.scope == "BOTH":
                return Decision(action="CONTINUE" if slots else "SHOW", scope=q.scope, slots=slots)
            if (
                fields.get("durationDays")
                and fields["durationDays"] != q.durationDays
                or fields.get("startDate")
                and str(fields["startDate"]) != str(q.startDate)
            ):
                return v6.ask("Bạn muốn ghép vào khoảng ngày hiện tại hay tạo một bản riêng?")
            return Decision(
                action="ADD", scope="MEALS" if q.context == "WORKOUT" else "WORKOUT", slots=slots
            )
        if intent == "RESCHEDULE" and not q.collecting and q.context != "MEALS":
            days = slots.get("unavailableWeekdays")
            check = clarify_edit(q.message, recurring=True)
            if check:
                return v6.ask(check)
            if not days or set(slots) - {"preferredDaysPerWeek", "unavailableWeekdays"}:
                return v6.ask("Bạn muốn nghỉ cố định vào những thứ nào mỗi tuần?")
            if q.currentFrequency and q.currentFrequency > 7 - len(set(days)) > 0:
                slots.setdefault("preferredDaysPerWeek", 7 - len(set(days)))
            return Decision(action="RESCHEDULE", scope=q.scope, slots=slots)
        if q.collecting and intent in {"CONTINUE", "CREATE"}:
            if q.scope != "BOTH" and scope and scope != q.scope:
                return v6.ask("Bạn muốn bổ sung phần này vào bản nháp hiện tại hay tạo riêng?")
            return Decision(action="CONTINUE" if slots else "SHOW", scope=q.scope, slots=slots)
        return v6.ask(v6.AMBIGUOUS)
    if intent == "RESCHEDULE" or q.context == "EMPTY" and intent == "CONTINUE":
        return v6.ask(v6.NO_DRAFT)
    if not scope:
        return v6.ask(v6.SCOPE)
    return _questions(q, scope, fields)


def _patch(q, memory, proposal):
    if not q.active or q.collecting or not q.durationDays or not q.startDate:
        return v6.ask(v6.TARGET if q.active else v6.NO_DRAFT)
    conflict = clarify_edit(q.message)
    if conflict:
        return v6.ask(conflict)
    req = EditRequest(
        message=q.message,
        today=q.today,
        startDate=q.startDate,
        endExclusive=q.startDate + dt.timedelta(days=q.durationDays),
        referenceDate=memory.get("referenceDate"),
        workoutDates=memory.get("workoutDates") or [],
    )
    # "Buổi đó" refers to the last verified edit, never a date guessed by the planner.
    if re.fullmatch(
        r"buoi (?:tap )?(?:do|ay) (?:doi|doi lai|chuyen)(?: sang| thanh| qua)? "
        r"\d{1,2}(?:(?:h| gio)(?:\d{2})?|:\d{2})(?: nhe| nha| di)?[.! ]*",
        fold(q.message),
    ):
        if (
            req.referenceDate not in req.workoutDates
            or q.scope == "MEALS"
            or len(proposal.operations) > 1
            or proposal.swap
        ):
            return v6.ask(edit_parser.ASK_DAY)
        clock = edit_parser._TIME.search(fold(q.message))
        if not clock:
            return v6.ask(CHECK)
        op = EditOperation(
            kind="MOVE_WORKOUT",
            date=req.referenceDate,
            time=edit_parser._clock(clock, fold(q.message)),
        )
        validated = edit_graph.supervise(
            {"request": req, "operations": [op], "needs_model": False, "allow_model": False}
        )["decision"]
        if validated.action != "PATCH":
            return v6.ask(validated.question or CHECK)
        return Decision(action="EDIT", scope=q.scope, operations=[op])
    # Calendar arithmetic belongs to the application. Resolve concrete anchors
    # locally if the message can be parsed completely. A partial proposal is
    # never permission to apply a subset of a grouped change.
    try:
        from . import calendar_v23
        checked = edit_parser.extract_v5(
            req, proposed=proposal.operations if calendar_v23.enabled(q) else ()
        )
    except edit_parser.Ambiguous as error:
        return v6.ask(str(error))
    if memory.get("exactSwap") and not proposal.operations:
        candidate = replacement(
            q.message, req.startDate, req.endExclusive, q.today, req.workoutDates
        )
        if candidate:
            return Decision(action="EDIT", scope=q.scope, swap=Swap.model_validate(candidate))
    if proposal.swap and proposal.operations:
        return v6.ask(CHECK)
    if checked and not proposal.swap:
        local = list(checked.operations)
        if proposal.operations and len(local) != len(proposal.operations):
            return v6.ask(CHECK)
        if all(req.startDate <= op.date < req.endExclusive and op.date >= q.today for op in local):
            if proposal.operations and sorted(op.kind for op in local) != sorted(
                op["kind"] for op in proposal.operations
            ):
                return v6.ask(CHECK)
            proposal = proposal.model_copy(
                update={"operations": [op.model_dump(mode="json") for op in local]}
            )
    if not proposal.operations and not proposal.swap:
        return v6.ask(CHECK)
    if proposal.swap:
        raw = proposal.swap
        change = Swap.model_validate_json(json.dumps(raw))
        if not req.startDate <= change.date < req.endExclusive or change.date < q.today:
            return v6.ask(CHECK)
        if not all(fold(name) in fold(q.message) for name in [change.source, change.replacement]):
            return v6.ask(CHECK)
        if change.quantity and str(change.quantity) not in q.message:
            return v6.ask(CHECK)
        canonical = replacement(
            q.message, req.startDate, req.endExclusive, q.today, req.workoutDates
        )
        if canonical:
            change = Swap.model_validate(canonical)
        return Decision(action="EDIT", scope=q.scope, swap=change)
    ops = [EditOperation.model_validate_json(json.dumps(op)) for op in proposal.operations]
    if len(ops) > 8:
        return v6.ask(CHECK)
    text = fold(q.message)
    clocks = list(edit_parser._TIME.finditer(text))
    if clocks and len(clocks) != sum(op.kind.startswith("MOVE") for op in ops):
        return v6.ask(CHECK)
    if turn_graph.protected_scope(text) in {
        "WORKOUT" if op.kind.endswith("WORKOUT") else "MEALS" for op in ops
    }:
        return v6.ask(CHECK)
    for op in ops:
        if op.time and clocks and not any(edit_parser._clock(m, text) == op.time for m in clocks):
            return v6.ask(CHECK)
        if op.kind == "SCALE_PORTION" and (
            fold(op.ingredient) not in fold(q.message) or str(abs(op.percent)) not in q.message
        ):
            return v6.ask(CHECK)
        if (
            op.kind.endswith("WORKOUT")
            and q.context == "MEALS"
            or not op.kind.endswith("WORKOUT")
            and q.context == "WORKOUT"
        ):
            return v6.ask(CHECK)
    result = edit_graph.supervise(
        {"request": req, "operations": ops, "needs_model": False, "allow_model": False}
    )["decision"]
    if result.action != "PATCH":
        return v6.ask(result.question or CHECK)
    return Decision(action="EDIT", scope=q.scope, operations=ops)


def supervise(state: State):
    q = state["query"]
    proposal = state["proposal"]
    action = proposal.intent
    if action in {"KNOWLEDGE", "INFO"}:
        return _done(Decision(action="KNOWLEDGE"), "semantic")
    if action == "ASK" and q.active and q.collecting:
        # Resolve a complete, explicit answer to the two requested numeric
        # fields locally. Do not prompt again or consume unrelated changes.
        fields = v6._calendar(q)
        dose = {"preferredDaysPerWeek", "preferredSessionMinutes"}
        if (
            set(fields["slots"]) == dose
            and dose <= set(q.missing)
            and not fields["question"]
            and not fields["startDate"]
            and not fields["durationDays"]
            and not clarify_edit(q.message)
            and not proposal.operations
            and not proposal.swap
        ):
            return _done(Decision(action="CONTINUE", scope=q.scope, slots=fields["slots"]), "field")
    if action == "ASK":
        question = (proposal.question or "").strip()
        if (
            not question.endswith("?")
            or len(question) > 240
            or v6._INJECTION.search(fold(question))
            or any(c in question for c in ("http", "@", "<", ">", "{", "}"))
        ):
            question = v6.AMBIGUOUS if q.active else v6.SCOPE
        return _done(v6.ask(question), "clarify")
    if not proposal.evidence or fold(proposal.evidence) not in fold(q.message):
        return _done(v6.ask(CHECK if q.active else v6.SCOPE), "missing_evidence")
    if action == "SHOW":
        d = Decision(action="SHOW", scope=q.scope) if q.active else v6.ask(v6.NO_DRAFT)
    elif action in {"REMEMBER", "FORGET", "UNDO"}:
        # A model cannot authorize persistent memory changes or undo.
        d = v6.ask(
            v6.QUESTIONS["MEMORY"]
            if action != "UNDO"
            else "Bạn muốn hoàn tác lần sửa gần nhất? Hãy nhắn “Hoàn tác” để xác nhận."
        )
    elif action == "EDIT":
        if (calendar_v23.enabled(q) and calendar_v23.ambiguous_session_time(q, proposal.operations)):
            return _done(v6.ask("Bạn muốn đổi giờ theo thứ trong tuần hay số thứ tự buổi tập? Bạn ghi ngày cụ thể giúp mình nhé."), "ambiguous_session")
        d = _patch(q, state["memory"], proposal)
    elif action in {"CREATE", "CONTINUE", "ADD", "RESCHEDULE"}:
        d = planning(q, proposal)
    else:
        d = v6.ask(v6.SCOPE)
    return _done(d, "semantic")


def review(state: State):
    r = state["receipt"]
    audit = r.audit or {}
    reply = v6.compose(r)
    if r.reason == "UNVERIFIED_CITATION":
        reply = "Mình chưa xác minh được nguồn tham khảo cho câu trả lời này. Bạn thử lại sau nhé."
    elif r.reason == "WF_PROVIDER_INVALID_OUTPUT":
        reply = "Kết quả vừa tạo chưa đạt yêu cầu kiểm tra. Mình chưa áp dụng thay đổi nào. Bạn có thể thử lại."
    if r.result == "PROPOSAL_DRAFT" and r.action in {
        "CREATE",
        "CONTINUE",
        "SHOW",
        "ADD",
        "RETRY",
        "RESCHEDULE",
    }:
        gaps = []
        expected = audit.get("expectedWorkouts")
        actual = audit.get("actualWorkouts")
        if (
            r.workoutReady
            and isinstance(expected, int)
            and isinstance(actual, int)
            and actual != expected
        ):
            gaps.append(f"có {actual}/{expected} buổi tập theo yêu cầu")
        days = audit.get("mealDays")
        if r.mealsReady and r.days and isinstance(days, int) and days < r.days:
            gaps.append(f"thực đơn mới có {days}/{r.days} ngày")
        target = audit.get("requestedMinutes")
        low, high = audit.get("minMinutes"), audit.get("maxMinutes")
        if (
            r.workoutReady
            and all(type(x) is int and x > 0 for x in (target, low, high))
            and (low < target * 0.8 or high > target)
        ):
            span = str(low) if low == high else f"{low}–{high}"
            gaps.append(f"các buổi ước tính {span} phút so với {target} phút bạn chọn")
        if gaps:
            summary = []
            if r.workoutReady and isinstance(actual, int):
                summary.append(f"{actual} buổi tập")
            if r.mealsReady and audit.get("mealCount"):
                summary.append(f"{audit['mealCount']} bữa")
            period = f" {r.days} ngày" if r.days else ""
            intro = "Bản nháp" + period + " có " + " và ".join(summary) + ". " if summary else ""
            reply = intro + "Bạn cần xem lại vì " + " và ".join(gaps) + "."
            if r.combined and not r.mealsReady:
                reply += " Mình chưa hoàn tất thực đơn."
            if r.combined and not r.workoutReady:
                reply += " Mình chưa hoàn tất lịch tập."
        if audit.get("unverified") and r.mealsReady and "xác minh" not in reply:
            reply += " Dinh dưỡng của từng món chưa được xác minh đầy đủ."
    return {"rendered": Rendered(reply=reply[:600])}


async def authorize_node(state: State):
    result = authorize(state)
    if result and result.get("source") == "task_v36":
        from . import task_v36
        return _done(await task_v36.plan(state["query"], state["usage"]), "task_v36")
    from . import entity_v30
    q=state["query"]
    from . import task_v33
    from . import task_v36
    if (task_v36.unified() and not result and task_v33.enabled(q) and q.context == "BOTH"
            and not q.memory.get("exercisePreview") and not q.memory.get("waitingExercise")):
        # A fully grounded pair of clock edits cannot mean a cancellation.
        # Use the same strict parser and validation as the general planner.
        from .exercise_v28 import TIME
        if len(re.findall(TIME, fold(q.message))) == 2 and "?" not in q.message:
            patch = _patch(q, q.memory, semantic_v7.Proposal(intent="EDIT", evidence=q.message[:240]))
            if (patch.action == "EDIT" and len(patch.operations or []) == 2 and
                    {op.kind for op in patch.operations} == {"MOVE_WORKOUT", "MOVE_MEAL"}):
                return _done(patch, "verified_times_v36")
    if (not result or result.get("source") in ("exercise_v28","exercise_v26","negation")) and task_v33.enabled(q):
        from . import task_v34
        from . import exercise_v28
        # The batch proposal has no clock field. Use the typed time-aware contract
        # only for explicit named additions without a pending confirmation.
        if (task_v34.v35() and result and result.get("source")=="exercise_v28"
                and not q.memory.get("waitingExercise") and not q.memory.get("exercisePreview")
                and re.search(exercise_v28.TIME,fold(q.message))
                and re.search(r"\b(them|bo sung)\b",fold(q.message))):
            return _done(await exercise_v28.plan(q,state["usage"]),"exercise_v28")
        planner=task_v34 if task_v34.enabled() else task_v33
        proposal=await planner.plan(q,state["usage"])
        if proposal is not None:
            return _done(proposal,planner.__name__.split(".")[-1])
        if state["usage"].calls:
            state["usage"].mode="ENTITY_PASS"
    elif (not result or result.get("source") in ("exercise_v28","negation")) and entity_v30.enabled(q):
        proposal=await entity_v30.plan(q,state["usage"])
        if proposal is not None:
            return _done(proposal,"entity_v30")
        if state["usage"].calls:
            state["usage"].mode="ENTITY_PASS"
    if result.get("source") == "exercise_v29":
        from .exercise_v29 import resume
        return _done(await resume(state["query"], state["usage"]), "exercise_v29")
    if result.get("source") == "exercise_v28":
        from .exercise_v28 import plan
        return _done(await plan(state["query"], state["usage"]), "exercise_v28")
    if result.get("source") == "exercise_v26":
        from .exercise_v26 import plan
        return _done(await plan(state["query"], state["usage"]), "exercise_v26")
    return result


def compile_graph():
    graph = StateGraph(State)
    graph.add_node("authorize", authorize_node)
    for node in (recall, understand, supervise, recover, review):
        graph.add_node(node)
    graph.add_conditional_edges(
        START, lambda s: "review" if "receipt" in s else "authorize", ["review", "authorize"]
    )
    graph.add_conditional_edges(
        "authorize", lambda s: ("quality_v16" if quality_v16.enabled(s.get("usage")) else END)
            if s.get("decision") else "recall", [END, "recall", "quality_v16"]
    )
    graph.add_edge("recall", "understand")
    graph.add_conditional_edges(
        "understand",
        lambda s: "supervise" if s.get("proposal") else "recover",
        ["supervise", "recover"],
    )
    graph.add_node("pre_dispatch", execution_v8.pre_dispatch)
    for name in ("supervise", "recover"):
        graph.add_conditional_edges(
            name,
            lambda s: "pre_dispatch" if isinstance(s["usage"], execution_v8.Trace) else END,
            ["pre_dispatch", END],
        )
    graph.add_node("quality_v16", quality_v16.check_decision)
    graph.add_edge("pre_dispatch", "quality_v16")
    graph.add_edge("quality_v16", END)
    graph.add_edge("review", END)
    return graph.compile()


_graph = compile_graph()


async def dialogue(q: DialogueRequest, *, usage: Usage | None = None) -> tuple[Decision, Usage]:
    if usage is None:
        usage = Usage()
    start = time.monotonic()
    with tracing_context(enabled=False):
        try:
            state = await _graph.ainvoke({"query": q, "usage": usage})
        except (ValueError, TypeError, KeyError, IndexError, OverflowError, TimeoutError) as exc:
            log.warning("stage=V7_REJECT reason=%s", type(exc).__name__)
            if repair.enabled(usage) and q.collecting:
                usage.mode = "REJECTED"
                return v6.ask(repair.fallback(q, RETRY)), usage
            return v6.ask(CHECK if q.active else RETRY), usage
    decision = state["decision"]
    from . import calendar_v23
    if reason := calendar_v23.problem(q, decision.operations):
        log.info("stage=V23_BLOCK reason=%s", reason)
        return v6.ask("Bạn muốn chỉnh ngày nào trong giáo án? Hãy ghi rõ ngày/tháng nhé."), usage
    if repair.enabled(usage):
        log.info(
            "stage=V20_TURN turn=%s context=%s collecting=%s goalPending=%s source=%s "
            "action=%s scope=%s mode=%s model=%s calls=%d stop=%s failures=%d inputTokens=%s outputTokens=%s",
            usage.turn_id, q.context, q.collecting, repair.pending_goal(q), state.get("source"),
            decision.action, decision.scope, usage.mode, usage.model, usage.calls,
            usage.stop_reason or usage.mode, len(usage.failures), usage.input_tokens, usage.output_tokens,
        )
    elif reliability_v19.enabled(usage):
        log.info(
            "stage=V19_CHECK mode=%s model=%s failures=%d inputTokens=%s outputTokens=%s operations=%d",
            usage.mode, usage.model, len(usage.failures), usage.input_tokens,
            usage.output_tokens, len(decision.operations or []),
        )
    log.info(
        "stage=%s source=%s action=%s scope=%s calls=%d elapsedMs=%d",
        "V20_TIMING" if repair.enabled(usage) else "V19_TURN" if reliability_v19.enabled(usage) else "V18_TURN" if memory_v18.enabled(usage) else "V17_TURN" if planner_v17.enabled(usage) else "V16_TURN" if quality_v16.enabled(usage) else "V14_TURN"
        if isinstance(usage, PlannerTrace)
        else "V8_TURN"
        if isinstance(usage, execution_v8.Trace)
        else "V7_TURN",
        state.get("source"),
        decision.action,
        decision.scope,
        usage.calls,
        (time.monotonic() - start) * 1000,
    )
    return decision, usage


async def render(r: RenderRequest) -> Rendered:
    with tracing_context(enabled=False):
        result = await _graph.ainvoke({"receipt": r})
    return result["rendered"]
