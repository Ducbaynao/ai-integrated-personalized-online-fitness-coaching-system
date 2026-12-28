"""Grounded edits, with an in-process model stub and no outbound calls."""

import asyncio
import datetime as dt
import json

import httpx
import pytest
from pydantic import SecretStr

from app.agent_v2 import edit_graph
from app.agent_v2.edit_contracts import EditRequest
from app.core.config import settings

DATES = {"today": "2026-12-30", "startDate": "2026-12-31", "endExclusive": "2027-01-15"}
BUSY = "tuần sau mình bận thứ 3 với thứ 5, hai hôm đó nghỉ tập nhé, phần ăn vẫn giữ nguyên"
SHIFT = "mai cho mình tập lúc 17h, bữa tối lúc 19h nhé"
CLAIMS = [
    {"kind": "MOVE_WORKOUT", "dateQuote": "mai", "targetQuote": "tập", "timeQuote": "17h"},
    {"kind": "MOVE_MEAL", "dateQuote": "mai", "targetQuote": "bữa tối", "timeQuote": "19h"},
]


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V5_ENABLED", "true")
    monkeypatch.setattr(settings, "qa_stop_outbound", True)


def run(message, model=False, **dates):
    req = EditRequest(message=message, **(DATES | dates))
    return asyncio.run(edit_graph.edit(req, allow_model=model))


@pytest.mark.parametrize(
    "message",
    [
        BUSY,
        "Tuần tới nghỉ tập thứ ba và thứ năm. Giữ nguyên thực đơn.",
        "T3 với T5 tuần sau không tập, menu giữ nguyên!",
        "tuan sau minh ban thu 3 voi thu 5, hai hom do nghi tap nhe, phan an van giu nguyen",
    ],
)
def test_busy_date_group_preserves_meals(message):
    decision, usage = run(message)
    assert usage.calls == 0 and decision.action == "PATCH"
    assert [(op.kind, op.date.isoformat()) for op in decision.operations] == [
        ("SKIP_WORKOUT", "2027-01-05"),
        ("SKIP_WORKOUT", "2027-01-07"),
    ]


@pytest.mark.parametrize(
    "message",
    [
        BUSY + ", tiện thay cá bằng đậu phụ",
        BUSY + ", nhớ nhắc uống nước",
        BUSY + ", đổi cá sang thịt gà",
        BUSY + ", dời bữa trưa sang 12h",
        "Tuần sau bỏ tập thứ ba và thứ ba",
        "Tuần sau bỏ tập thứ ba hoặc thứ năm",
        "Tuần sau nếu bận thứ ba thì nghỉ tập",
        "Tuần sau nghỉ tập từ thứ ba đến thứ năm",
        "Tuần sau bỏ tập thứ ba, lịch tập giữ nguyên",
        "Không nghỉ tập thứ 3 tuần sau",
        "Tuần này nghỉ tập thứ ba",
        "Tuần sau nghỉ tập thứ ba, mai nữa",
        "Mai dời tập sang 17h, thay cá hồi bằng bò",
        "Mai đổi tập sang 16h rồi gửi cho HLV",
        "Mai dời tập sang 17h, phần tập giữ nguyên",
        "Mai dời tập sang 17h, thêm món gà",
        "Mai dời tập sang 17h, bữa tối sang 99h",
        "Mai dời tập sang 17h, bữa tối 18h, bữa tối 19h",
        "Mai chuyển lịch tập sang 17h và ăn ít cá hơn",
        "Ngày mai nghỉ tập, thay món cá cho mình",
        "Dời lịch tập ngày mai sang 17h?",
        "Dời buổi tập hôm đó sang 16h",
    ],
)
def test_atomic_negative_cases(message):
    decision, usage = run(message)
    assert decision.action != "PATCH" and decision.operations == [] and usage.calls == 0


def test_all_dates_must_fit():
    decision, _ = run(BUSY, endExclusive="2027-01-07")
    assert decision.action == "ASK" and not decision.operations


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Mai dời buổi tập sang 5h chiều, bữa tối chuyển sang 19h30", ["17:00", "19:30"]),
        ("Ngày mai chuyển lịch tập qua 17:30 và dời bữa trưa sang 12h45", ["17:30", "12:45"]),
        ("Ngày đầu dời giờ tập sang 18h, phần ăn giữ nguyên", ["18:00"]),
        ("Ngày mai lùi bữa trưa sang 13h và bữa tối sang 20h", ["13:00", "20:00"]),
    ],
)
def test_natural_shifts(message, expected):
    decision, usage = run(message)
    assert decision.action == "PATCH" and usage.calls == 0
    assert [op.time for op in decision.operations] == expected
    assert all(op.date == dt.date(2026, 12, 31) for op in decision.operations)


def test_reference_date():
    decision, _ = run("Dời buổi tập hôm đó sang 16h", referenceDate="2027-01-10")
    assert decision.operations[0].date == dt.date(2027, 1, 10)


def test_v5_opt_in(monkeypatch):
    monkeypatch.delenv("AI_AGENT_V5_ENABLED")
    assert run(BUSY)[0].action == "PASS"
    monkeypatch.setenv("AI_AGENT_V5_ENABLED", "false")
    assert run(BUSY)[0].action == "PASS"


@pytest.mark.parametrize(
    ("claims", "expected"),
    [
        (CLAIMS, "PATCH"),
        (CLAIMS[:1], "ASK"),
        ([CLAIMS[0], CLAIMS[0]], "ASK"),
        ([CLAIMS[0], {**CLAIMS[1], "timeQuote": "20h"}], "ASK"),
        ([CLAIMS[0], {**CLAIMS[1], "dateQuote": "hôm sau"}], "ASK"),
        ([CLAIMS[0], {**CLAIMS[1], "kind": "SKIP_MEALS"}], "ASK"),
    ],
)
def test_semantic_shifts_require_complete_literal_claims(monkeypatch, claims, expected):
    requests = []

    def handler(request):
        body = json.loads(request.content)
        requests.append(body)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "content": json.dumps({"decision": "PATCH", "operations": claims})
                        },
                    }
                ],
                "usage": {"prompt_tokens": 100, "completion_tokens": 63},
            },
        )

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handler), **kw)
    )
    monkeypatch.setattr(settings, "qa_stop_outbound", False)
    monkeypatch.setattr(settings, "openai_api_url", edit_graph.ENDPOINT)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("offline"))
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "semantic_qa_approved", False)
    monkeypatch.setattr(settings, "f01_provider", "openai")
    decision, usage = run(SHIFT, model=True)
    assert decision.action == expected and usage.calls == len(requests) == 1
    assert requests[0]["response_format"]["json_schema"]["name"] == "extract_shifts"
    assert usage.output_tokens == 63
    assert [op.time for op in decision.operations] == (
        ["17:00", "19:00"] if expected == "PATCH" else []
    )


def test_no_model_fails_closed():
    assert run(SHIFT)[0].action == "ASK"


def test_keep_menu_and_replace_meat_asks_about_conflict_only():
    decision, usage = run(
        BUSY + ", tiện đổi mấy món có cá sang thịt gà giúp mình, đừng thay đổi tổng calo nhiều quá."
    )
    assert decision.action == "ASK" and not decision.operations
    assert "giữ giờ ăn" in decision.question
    assert usage.calls == 0
