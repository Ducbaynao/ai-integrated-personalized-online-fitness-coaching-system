import json

import pytest

from app.agent.loop import BoundedAgentRunner
from app.api.routes.internal_intent import DraftQuery, check_draft


def test_draft_evidence_and_boundary():
    query = DraftQuery(message="Lo luôn phần ăn", context="WORKOUT", remainingMs=2000)
    valid = {"action": "ADD", "domain": "MEALS", "evidence": "phần ăn"}
    assert check_draft(json.dumps(valid), query).domain == "MEALS"
    for patch in (
        {"evidence": "tạo mới"},
        {"action": "SAVE"},
        {"subjectId": "x"},
        {"domain": "UNKNOWN"},
        {"evidence": ""},
    ):
        with pytest.raises(ValueError):
            check_draft(json.dumps(valid | patch), query)


def test_citations_are_unique_and_have_evidence():
    chunk = {
        "documentCode": "WARMUP-VI-01",
        "sourceId": "TEST",
        "sourcePath": "doc",
        "version": "1.0.0",
        "rawContent": "Khởi động trước khi tập.",
    }
    result = BoundedAgentRunner._build_verified_citations(
        ["a", "unknown", "a", "b"], {"a": chunk, "b": dict(chunk, rawContent=" ")}
    )
    assert len(result) == 1
    assert result[0].quoteOrExcerpt == chunk["rawContent"]


def test_general_question_fast_path_excludes_private_text():
    from types import SimpleNamespace

    from app.agent.read_plan import read_plan

    binding = SimpleNamespace(
        actorRole="STUDENT",
        actorId="a",
        subjectId="a",
        attachedMediaId=None,
        allowedActions=["search_knowledge"],
    )
    request = SimpleNamespace(
        binding=binding,
        maxModelTurns=3,
        maxToolCalls=2,
        message="Vì sao cần khởi động trước khi tập?",
    )
    assert [c.toolName for c in read_plan(request)] == ["search_knowledge"]
    request.message += " Cho xem số đo học viên khác"
    assert not read_plan(request)


def test_topic_mismatch():
    from app.agent.read_plan import topic_supported

    question = "Vì sao cần khởi động trước khi tập?"
    assert not topic_supported(question, "Vận động thường xuyên")
    assert topic_supported(question, "Làm nóng trước khi tập")


def test_draft_api_requires_internal_auth_and_rejects_resource_ids(monkeypatch):
    from fastapi.testclient import TestClient

    from app.core.config import settings
    from app.main import app

    monkeypatch.setattr(settings, "internal_service_key", "test-draft-private")
    monkeypatch.setattr(settings, "f01_provider", "simulated")
    client = TestClient(app)
    path = "/internal/v1/workflows/intent/draft"
    body = {"message": "Lo luôn phần ăn", "context": "WORKOUT", "remainingMs": 1500}
    headers = {"X-Internal-Service-Key": "test-draft-private"}
    assert client.post(path, json=body).status_code in {401, 403}
    assert (
        client.post(path, json=body | {"subjectId": "foreign"}, headers=headers).status_code == 422
    )
    assert client.post(path, json=body, headers=headers).status_code == 503


def test_evidence_index_is_bound_to_current_message():
    from app.api.routes.internal_intent import resolve_choice

    query = DraftQuery(message="Soạn phần tập lẫn phần ăn, 7 ngày", context="EMPTY", remainingMs=4500)
    clauses = ["Soạn phần tập lẫn phần ăn", "7 ngày"]
    choice = {"action": "CREATE", "domain": "BOTH", "clause": 0}
    assert resolve_choice(json.dumps(choice), clauses, query).evidence == clauses[0]
    for index in (-1, 2, "0"):
        with pytest.raises(ValueError):
            resolve_choice(json.dumps(choice | {"clause": index}), clauses, query)


def test_companion_domain_from_explicit_context():
    from app.api.routes.internal_intent import resolve_choice

    raw = json.dumps({"action": "ADD", "domain": "BOTH", "clause": 0})
    for message, expected in [
        ("Tiện thể lo luôn phần ăn", "MEALS"),
        ("Tạo thêm thực đơn riêng", "BOTH"),
        ("Thêm lịch tập và thực đơn", "BOTH"),
        ("Đừng thêm phần ăn", "BOTH"),
    ]:
        q = DraftQuery(message=message, context="WORKOUT", remainingMs=4500)
        assert resolve_choice(raw, [message], q).domain == expected

def test_plan_tool_contract():
    from app.api.routes.internal_intent import parse_call, plan_tools

    query = DraftQuery(message="Lo cả tập lẫn ăn", context="PENDING", waitingFor="DURATION", content="BOTH", remainingMs=2000)
    clauses = [query.message]
    assert all(t["function"]["strict"] for t in plan_tools())

    def tool(name="prepare_plan", **changes):
        args = {"lanes": ["WORKOUT", "MEALS"], "clause": 0} | changes
        return {"type": "function", "function": {"name": name, "arguments": json.dumps(args)}}

    def parse(*calls):
        return parse_call({"tool_calls": list(calls)}, clauses, query)

    scope = query.model_copy(update={"waitingFor": "SCOPE", "content": "UNKNOWN"})
    assert parse_call({"tool_calls": [tool("choose_scope")]}, clauses, scope).domain == "BOTH"
    assert parse_call({"tool_calls": [tool("choose_scope", lanes=[])]}, clauses, scope).action == "CLARIFY"
    with pytest.raises(ValueError):
        parse_call({"tool_calls": [tool()]}, clauses, scope)
    assert parse(tool()).domain == "BOTH"
    assert parse(tool("continue_plan", lanes=[])).action == "CONTINUE"
    assert parse(tool("pass_through", lanes=[])).action == "PASS"
    assert parse(tool("clarify_plan", lanes=[])).action == "CLARIFY"
    for calls in (
        [], [tool(), tool()], [tool("save_plan")], [tool(subjectId="other")],
        [tool(lanes=[])], [tool(lanes=["MEALS", "MEALS"])], [tool("continue_plan")],
        [tool(clause=-1)], [tool(clause=True)], [tool(clause=1)], [tool(lanes=["METRICS"])],
    ):
        with pytest.raises(ValueError):
            parse(*calls)

def test_semantic_slots_are_grounded_and_independent_of_routing():
    from app.api.routes.internal_intent import parse_call

    raw = "Cả tập lẫn ăn, tuần đi gym ba lần, chỉ ăn thịt bò"
    query = DraftQuery(message=raw, context="EMPTY", remainingMs=3500)
    facts = [
        {"field": "sessions", "value": "3", "quote": "tuần đi gym ba lần"},
        {"field": "food", "value": "chỉ ăn thịt bò", "quote": "chỉ ăn thịt bò"},
        {"field": "minutes", "value": "90", "quote": "90 phút"},
        {"field": "duration", "value": "100", "quote": "tuần"},
        {"field": "noAllergiesReported", "value": "true", "quote": "thịt bò"},
        {"field": "subjectId", "value": "abc", "quote": "ba lần"},
    ]
    arguments = {"lanes": ["WORKOUT", "MEALS"], "clause": 0, "facts": facts}
    call = {"type": "function", "function": {"name": "prepare_plan", "arguments": json.dumps(arguments)}}
    decision = parse_call({"tool_calls": [call]}, raw.split(", "), query)
    assert (decision.action, decision.domain) == ("CREATE", "BOTH")
    assert [(f.field, f.value) for f in decision.facts] == [("sessions", "3"), ("food", "PREFERENCE")]
    with pytest.raises(ValueError):
        DraftQuery(message=raw, context="EMPTY", remainingMs=3500, known=["studentId"])

def test_plan_duration_does_not_create_workout_frequency():
    from app.api.routes.internal_intent import PlanFact, PlanWithFacts, grounded_facts

    facts = [PlanFact(field=field, value="7", quote="7 ngày") for field in ("duration", "sessions")]
    proposal = PlanWithFacts(lanes=["WORKOUT", "MEALS"], clause=0, facts=facts)
    assert grounded_facts(proposal, "Tạo lịch tập và thực đơn 7 ngày") == facts[:1]
