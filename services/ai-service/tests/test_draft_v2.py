"""V2 draft interpreter contracts with synthetic function calls. No live provider."""

import asyncio
import json

import httpx
import pytest
from pydantic import SecretStr

from app.api.routes import internal_intent as route
from app.core.config import settings
from app.core.model_profiles import ENDPOINT


@pytest.fixture(autouse=True)
def v2(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V2_ENABLED", "true")


def call(name, lanes, facts=None):
    args = {"lanes": lanes, "clause": 0}
    if facts is not None:
        args["facts"] = facts
    return {
        "tool_calls": [
            {
                "type": "function",
                "function": {
                    "name": name,
                    "arguments": json.dumps(args),
                },
            }
        ]
    }


@pytest.mark.parametrize(
    "text,context,waiting,name,lanes,expected",
    [
        ("Lo cả tập lẫn ăn nha", "EMPTY", "NONE", "prepare_plan", ["WORKOUT", "MEALS"], "CREATE"),
        ("Cho xin cái menu, mình tập gym", "EMPTY", "NONE", "prepare_plan", ["MEALS"], "CREATE"),
        ("Tiện lo nốt phần tập", "MEALS", "NONE", "prepare_plan", ["WORKOUT"], "ADD"),
        ("combo luôn", "PENDING", "SCOPE", "choose_scope", ["WORKOUT", "MEALS"], "CREATE"),
        ("tập thôi, khỏi menu", "PENDING", "SCOPE", "choose_scope", ["WORKOUT"], "CREATE"),
        ("mình muốn lên cơ", "WORKOUT", "DETAILS", "continue_plan", [], "CONTINUE"),
        ("ko rõ", "PENDING", "SCOPE", "choose_scope", [], "CLARIFY"),
        ("Giảm mỡ là gì", "EMPTY", "NONE", "pass_through", [], "PASS"),
    ],
)
def test_single_live_route_payload_with_mocked_provider(
    monkeypatch,
    text,
    context,
    waiting,
    name,
    lanes,
    expected,
):
    original = httpx.AsyncClient
    requests = []

    def respond(request):
        payload = json.loads(request.content)
        requests.append(payload)
        assert payload["parallel_tool_calls"] is False and payload["tool_choice"] == "required"
        assert payload["store"] is False
        assert name in [tool["function"]["name"] for tool in payload["tools"]]
        assert payload["messages"][0]["content"].endswith(
            route.v2_draft.SCOPE_HINT if waiting == "SCOPE" else route.v2_draft.DRAFT_HINT
        )
        assert text not in payload["messages"][0]["content"] or text in route.v2_draft.SCOPE_HINT
        facts = [] if name in ("continue_plan", "prepare_plan") else None
        return httpx.Response(
            200,
            json={
                "choices": [{"finish_reason": "tool_calls", "message": call(name, lanes, facts)}],
                "usage": {"prompt_tokens": 1240, "completion_tokens": 52},
            },
        )

    monkeypatch.setattr(
        route.httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(respond), **kw),
    )
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "semantic_qa_approved", False)
    monkeypatch.setattr(settings, "qa_stop_outbound", False)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("offline"))
    monkeypatch.setattr(settings, "openai_api_url", ENDPOINT)
    monkeypatch.setattr(settings, "f01_provider", "openai")
    query = route.DraftQuery(message=text, context=context, waitingFor=waiting, remainingMs=2000)
    result = asyncio.run(route.draft(query))
    assert len(requests) == 1
    assert result.proposal.action == expected
    assert result.proposal.domain == (
        "BOTH" if len(lanes) == 2 else lanes[0] if lanes else "UNKNOWN"
    )
    assert result.inputTokens == 1240 and result.outputTokens == 52


def parse(message, field, value, quote, **extra):
    query = route.DraftQuery(message=message, context="EMPTY", remainingMs=2500, **extra)
    tool = call(
        "prepare_plan", ["WORKOUT", "MEALS"], [{"field": field, "value": value, "quote": quote}]
    )
    return route.parse_call(tool, [message], query).facts


@pytest.mark.parametrize(
    "field,value,quote",
    [
        ("goal", "GAIN", "lên cơ"),
        ("goal", "GAIN", "build co"),
        ("goal", "LOSE", "xuống ký"),
        ("goal", "MAINTAIN", "giữ dáng"),
        ("goal", "BALANCED", "ăn cân bằng"),
        ("goal", "ENDURANCE", "tăng sức bền"),
        ("sessions", "3", "tuần đi gym ba lần"),
        ("duration", "14", "hai tuần"),
        ("minutes", "60", "một tiếng"),
        ("equipment", "DUMBBELL", "tạ đơn"),
        ("equipment", "BARBELL", "tạ đòn"),
    ],
)
def test_new_grounded_facts(field, value, quote):
    facts = parse("Xếp cho mình cả tập lẫn ăn, " + quote, field, value, quote)
    assert [fact.value for fact in facts] == [value]


@pytest.mark.parametrize(
    "message,field,value,quote",
    [
        ("ko muốn lên cơ", "goal", "GAIN", "lên cơ"),
        ("đừng giảm cân", "goal", "LOSE", "giảm cân"),
        ("tăng cân", "goal", "GAIN", "tăng cân"),
        ("giữ dáng", "goal", "LOSE", "giữ dáng"),
        ("ăn nhiều rau", "goal", "GAIN", "ăn nhiều rau"),
        ("chạy 3 buổi", "sessions", "5", "3 buổi"),
        ("hai tuần", "duration", "2", "hai tuần"),
        ("3-4 buổi", "sessions", "4", "4 buổi"),
        ("3 ngày/tuần", "duration", "3", "3 ngày"),
        ("ở nhà", "equipment", "DUMBBELL", "ở nhà"),
        ("tạ đơn", "equipment", "BARBELL", "tạ đơn"),
        ("tạ đòn", "equipment", "DUMBBELL", "tạ đòn"),
    ],
)
def test_invented_or_negated_facts(message, field, value, quote):
    assert parse(message, field, value, quote) == []


def test_known_field_and_v1_gate(monkeypatch):
    assert not parse("lên cơ", "goal", "GAIN", "lên cơ", known=["goal"])
    monkeypatch.delenv("AI_AGENT_V2_ENABLED")
    assert parse("lên cơ", "goal", "GAIN", "lên cơ", known=["goal"])
