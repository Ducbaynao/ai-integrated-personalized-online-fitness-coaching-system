"""Turn-local deterministic feedback. Never persist rejected model text."""

import json
import os
import re
from dataclasses import dataclass, field

from app.agent_v2 import reliability_v19
from app.agent_v2.draft import fold
from app.agent_v2.slots_v6 import _GOALS


def enabled(trace):
    return os.getenv("AI_AGENT_V20_ENABLED", "").lower() == "true" and reliability_v19.enabled(
        trace
    )


def pending_goal(q):
    return (
        q.active
        and q.collecting
        and q.missing[:1] == ["temporaryGoal"]
        and (
            "ASK_GOAL" in q.missing
            or q.missing == ["temporaryGoal"]
            or "WF_MISSING_NUTRITION_TARGET" in q.missing
        )
    )


def goal(text):
    normalized = fold(text).strip(" .!")
    for label, value in (("Tăng cơ", "MUSCLE_GAIN"), ("Giảm cân", "WEIGHT_LOSS")):
        if re.fullmatch(
            r"(?:(?:muc tieu (?:cua (?:toi|minh|em) )?la |(?:toi |minh |em )?"
            r"(?:chon |muon |can |uu tien |muon duoc )))?(?:" + _GOALS[label] + r")(?: nhe| a)?",
            normalized,
        ):
            return value
    return None


def ambiguous(q):
    text = fold(q.message)
    return pending_goal(q) and bool(
        re.search(r"\b(?:tang co|giam can|giam mo|tang khoi co)\b", text)
        and (
            re.search(r"\b(khong|ko|chua|hay|dung|thay vi)\b|[?]", text)
            or ("tang co" in text and ("giam can" in text or "giam mo" in text))
        )
    )


def fallback(q, default):
    if not q.collecting:
        return default
    questions = {
        "temporaryGoal": "Mục tiêu của bạn là tăng cơ hay giảm cân?",
        "preferredDaysPerWeek": "Bạn muốn tập bao nhiêu buổi mỗi tuần?",
        "preferredSessionMinutes": "Mỗi buổi bạn muốn tập bao nhiêu phút?",
        "equipment": "Bạn có những dụng cụ tập nào?",
        "ASK_ALLERGY": "Bạn có dị ứng thực phẩm nào không?",
        "START": "Bạn muốn bắt đầu từ ngày nào?",
    }
    return questions.get(
        next(iter(q.missing), ""),
        "Mình chưa ghi nhận được câu trả lời. Bạn gửi lại thông tin vừa rồi nhé?",
    )


@dataclass(frozen=True)
class Issue(ValueError):
    code: str
    rule: str
    path: str
    key: str = "-"


def check_fact(i, fact, message, grounded, choices):
    value = fact.value.strip()
    path = f"facts[{i}]"
    if not grounded:
        rule = "QUOTE_NOT_IN_CURRENT_MESSAGE" if fact.quote.strip() else "QUOTE_EMPTY"
        raise Issue("UNGROUNDED_FACT", rule, path + ".quote", fact.key)
    if not 1 <= len(value) <= 100:
        raise Issue(
            "UNGROUNDED_FACT",
            "VALUE_EMPTY" if not value else "VALUE_TOO_LONG",
            path + ".value",
            fact.key,
        )
    if choices and value not in choices:
        raise Issue("INVALID_ENUM", "VALUE_NOT_ALLOWED", path + ".value", fact.key)
    if fact.key == "temporaryGoal":
        expected = goal(message) or goal(fact.quote)
        if expected and expected != value:
            raise Issue(
                "FACT_CONTRADICTION", "VALUE_CONFLICTS_WITH_EVIDENCE", path + ".value", fact.key
            )


def validate_candidate(q, args):
    if not q.collecting:
        return
    if pending_goal(q) and any(f.key == "temporaryGoal" for f in args.facts):
        from app.agent_v2 import dialogue_v6

        trusted = dialogue_v6._calendar(q)["slots"].get("temporaryGoal")
        if not trusted or ambiguous(q):
            raise Issue("NO_GOAL_EVIDENCE", "INSUFFICIENT_EVIDENCE", "facts", "temporaryGoal")
        if any(f.value.strip() != trusted for f in args.facts if f.key == "temporaryGoal"):
            raise Issue(
                "FACT_CONTRADICTION", "VALUE_CONFLICTS_WITH_EVIDENCE", "facts", "temporaryGoal"
            )
    if args.intent == "EDIT":
        raise Issue("INVALID_INTENT", "EDIT_WHILE_COLLECTING", "intent")
    if pending_goal(q) and goal(q.message):
        if args.durationDays or args.startDate:
            raise Issue("INVALID_INTENT", "UNREQUESTED_CALENDAR", "calendar")
        if args.intent != "CONTINUE":
            raise Issue("INVALID_INTENT", "PRESERVE_DRAFT", "intent")
        if len(args.facts) != 1 or args.facts[0].key != "temporaryGoal":
            raise Issue("UNGROUNDED_FACT", "EXPECTED_GOAL_ONLY", "facts", "temporaryGoal")


@dataclass
class RepairState:
    seen: set = field(default_factory=set)
    stop: str = ""

    def reflect(self, q, issue, choices):
        signature = (issue.code, issue.rule, issue.key, re.sub(r"\d+", "#", issue.path))
        if signature in self.seen:
            self.stop = "REPEATED_FAILURE"
            return None
        self.seen.add(signature)
        if issue.code in {"REFUSED", "NO_GOAL_EVIDENCE"} or not q.message.strip() or ambiguous(q):
            self.stop = "REFUSED" if issue.code == "REFUSED" else "INSUFFICIENT_EVIDENCE"
            return None
        strategy = {
            "INVALID_CALENDAR": "MATCH_WEEKDAY_IN_WEEKDAYSBYDATE_OR_ASK",
            "INVALID_EVIDENCE": "COPY_COMPLETE_WEEKDAY_FROM_ENUM",
            "INVALID_ENUM": "USE_SUPPORTED_ENUM_OR_OMIT",
            "UNGROUNDED_FACT": "REEXTRACT_FROM_CURRENT_MESSAGE_OR_OMIT",
            "FACT_CONTRADICTION": "MATCH_VALUE_TO_EVIDENCE",
            "INVALID_INTENT": "PRESERVE_PENDING_WORKFLOW",
            "BAD_DEPENDENCY": "CHECK_WORKER_ORDER",
            "SCHEMA": "REBUILD_USING_SCHEMA",
        }.get(issue.code, "REBUILD_OR_ASK")
        feedback = {
            "code": issue.code,
            "rule": issue.rule,
            "path": issue.path,
            "field": issue.key,
            "strategy": strategy,
            "allowed": sorted(choices.get(issue.key, [])),
            "collecting": q.collecting,
            "scope": q.scope,
        }
        if pending_goal(q):
            feedback["expectedField"] = "temporaryGoal"
            verified = goal(q.message)
            if verified:
                feedback.update(verifiedGoal=verified, evidenceSpan=[0, len(q.message)])
            elif issue.key == "temporaryGoal":
                from app.agent_v2 import dialogue_v6

                fields = dialogue_v6._calendar(q)
                trusted = fields["slots"].get("temporaryGoal")
                if not trusted or fields.get("question"):
                    self.stop = "INSUFFICIENT_EVIDENCE"
                    return None
                feedback["supportedGoal"] = trusted
                feedback["strategy"] = "COPY_EXACT_GOAL_PHRASE_FROM_CURRENT_MESSAGE"
        return feedback


def constrain_retry(q, payload, feedback):
    """Narrow only a verified single-field reply. Never relax normal validation."""
    if feedback.get("rule") == "OPERATIONS_REQUIRE_EDIT":
        from .calendar_v23 import anchors, enabled
        if enabled(q) and re.search(r"\b(?:hang|moi) tuan\b", fold(q.message)) and list(anchors(q.message)):
            props = payload["tools"][0]["function"]["parameters"]["properties"]
            props["operations"]["maxItems"] = 0
            feedback["strategy"] = "RECURRING_USE_RESCHEDULE_UNAVAILABLE_WEEKDAYS_FACTS_NO_OPERATIONS_OR_ASK"
        return
    if not feedback.get("verifiedGoal"):
        return
    schema = payload["tools"][0]["function"]["parameters"]
    props = schema["properties"]
    if "facts" not in props:
        return
    props["intent"]["enum"] = ["CONTINUE", "ASK"]
    for name in ("durationDays", "startDate", "swap"):
        props[name] = {"type": "null"}
    for name in ("tasks", "operations"):
        props[name]["maxItems"] = 0
    props["facts"]["maxItems"] = 1
    fact = schema["$defs"]["_Fact"]["properties"]
    fact["key"]["enum"] = ["temporaryGoal"]
    fact["value"]["enum"] = ["MUSCLE_GAIN", "WEIGHT_LOSS"]
    fact["quote"]["enum"] = [q.message]


def repair_instruction(feedback):
    return (
        " Validation feedback: "
        + json.dumps(feedback, separators=(",", ":"))
        + ". Rebuild one complete propose_turn. Use only exact current-message evidence. "
        "Preserve verified fields and existing scope. For a verified pending goal return "
        "CONTINUE, tasks=[], only temporaryGoal, no calendar. ASK if unsupported."
    )
