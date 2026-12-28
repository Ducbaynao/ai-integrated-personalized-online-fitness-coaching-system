"""Plan independent, scoped reads. The normal gateway enforces identity and authorization."""
import re
import unicodedata

from app.agent.schemas import AgentTurnRequest, ToolCallRequest


def normalized(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
                   if not unicodedata.combining(c))


def requests_private_metrics(req: AgentTurnRequest) -> bool:
    return (req.binding.actorRole == "TRAINER" and req.binding.subjectId not in (None, req.binding.actorId)
            and bool(re.search(r"\b(hoc vien|ho so|moi nhat|ban ay|nguoi nay|cua ban|cua anh|cua chi)\b",
                               normalized(req.message)))
            and bool(re.search(r"\b(can nang|so do|chi so co the|inbody|bmi|ty le mo|chieu cao)\b",
                               normalized(req.message))))


def schedule_only(text: str) -> bool:
    return bool(re.fullmatch(
        r"(?:xem |cho (?:toi|minh) xem )?lich(?: tap)? [1-9][0-9]? ngay (?:sap )?toi"
        r"(?: cua (?:toi|minh|hoc vien nay))?[.?!]*", normalized(text).strip()
    ))


def read_plan(req: AgentTurnRequest) -> list[ToolCallRequest]:
    # Never initiate automatic student reads with someone else's subject binding.
    if req.binding.actorRole == "STUDENT" and req.binding.subjectId not in (None, req.binding.actorId):
        return []
    text = normalized(req.message)
    if req.binding.attachedMediaId or re.search(
        r'["“”]|(?:^|\s)(?:khong can|dung xem|bo qua|tao|xoa|doi lich|sua|huy|ghi lai|dat lich)\b', text
    ):
        return []
    calls = []
    if re.search(r"\b(giao an|ke hoach tap hien tai)\b", text):
        calls.append(ToolCallRequest(toolName="get_current_plan"))
    past = re.findall(r"(?<![-\d])(\d{1,2}) ngay (?:qua|vua qua|vua roi|tro lai day)\b", text)
    future = re.findall(r"(?<![-\d])(\d{1,2}) ngay (?:sap )?toi\b", text)
    if len(past) == 1 and 1 <= int(past[0]) <= 90 and re.search(r"\b(tien do|da tap|lich su|hoan thanh|buoi tap)\b", text):
        calls.append(ToolCallRequest(toolName="get_progress_summary", arguments={"windowDays": int(past[0])}))
    if len(future) == 1 and 1 <= int(future[0]) <= 30 and re.search(r"\b(lich|buoi)\b", text):
        calls.append(ToolCallRequest(toolName="get_availability", arguments={"days": int(future[0])}))
    if len(calls) < 2 and not schedule_only(text) and not requests_private_metrics(req):
        calls.clear()
    # One public knowledge lookup before generation for clearly general questions.
    # Never forward a personal follow-up verbatim as a search query.
    general = not calls and req.binding.actorRole == "STUDENT" and GENERAL_TOPIC.fullmatch(text.strip())
    if not requests_private_metrics(req) and (
        general or (re.search(r"\btai lieu\b", text) and document_code(req.message))
    ):
        calls.append(ToolCallRequest(toolName="search_knowledge", arguments={"query": req.message[:300], "limit": 5}))
    if len(calls) >= req.maxModelTurns or len(calls) > req.maxToolCalls:
        return []
    return [call for call in calls if call.toolName in req.binding.allowedActions]


def document_code(text: str) -> str | None:
    match = re.search(r"\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+){2,}\b", text.upper())
    return match.group() if match else None


GENERAL_TOPIC = re.compile(
    r"(?:vi sao|tai sao|loi ich cua|the nao la|giai thich)"
    r" (?:can |nen |phai )?(khoi dong|gian co|tap suc manh|cardio|squat)"
    r"(?: truoc khi tap| sau khi tap| khi tap| la gi)?[.?!]*"
)


def topic_supported(query: str, excerpt: str) -> bool:
    """Check named activities in short, single-topic educational questions."""
    match = GENERAL_TOPIC.fullmatch(normalized(query).strip())
    if not match:
        return True
    terms = {
        "khoi dong": ("khoi dong", "warm-up", "warm up", "lam nong"),
        "gian co": ("gian co", "stretching"),
        "tap suc manh": ("suc manh", "tang cuong co", "khang luc"),
        "cardio": ("cardio", "aerobic", "ua khi"),
        "squat": ("squat", "ngoi xom"),
    }
    return any(term in normalized(excerpt) for term in terms[match[1]])


def evidence_excerpt(content: str, answer: str) -> str:
    """Choose a verbatim span around the best matching evidence, excluding metadata."""
    words = set(re.findall(r"\w+", answer.casefold()))
    choices = []
    for match in re.finditer(r"[^\n]+", content):
        line = match.group().strip()
        if (not line or line.startswith(("#", "|---", "Document ID:", "Trạng thái:", "Mục nguồn:"))
                or "DRAFT" in line):
            continue
        overlap = words.intersection(re.findall(r"\w+", line.casefold()))
        score = sum(5 if word.isdecimal() else 1 for word in overlap)
        choices.append((score, match.start(), line))
    if not choices:
        return ""
    _, start, line = max(choices, key=lambda item: item[0])
    if line.startswith("|"):
        # Keep adjacent recommendations when both are evidence for the answer.
        return content[start:start + 600].split("\n\n")[0].strip()
    return line[:500]
