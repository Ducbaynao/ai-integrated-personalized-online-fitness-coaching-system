import pytest

from app.api.routes import context_qa as qa
from app.rules.conversation import extract
from app.rules.semantic_validation import Status, verify


def query(text):
    return qa.Snapshot(
        version="cv13-context-qa1",
        message=text,
        language="vi",
        today="2026-12-13",
        timezone="Asia/Ho_Chi_Minh",
        domain="UNKNOWN",
        pending=False,
        waiting=None,
        confirmed={},
        temporary={},
        target="UNKNOWN",
        scope="PLAN",
        drafts="NONE",
        reference="NONE",
    )


def proposal(*facts):
    return {
        "version": "cv13-context-qa1",
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "operation": "CHANGE_TIME",
        "target": "SESSION",
        "reference": "",
        "scope": "SESSION",
        "facts": [
            {
                "name": k,
                "value": v,
                "evidence": e,
                "confidence": 0.94,
                "negative": False,
                "corrected": False,
                "source": "DIRECT",
            }
            for k, v, e in facts
        ],
        "constraints": [],
        "preserved": [],
        "changes": [],
        "conflicts": [],
        "missing": [],
        "clarify": False,
    }


@pytest.fixture(autouse=True)
def never_recompute(monkeypatch):
    monkeypatch.setattr(qa, "rules", lambda q: pytest.fail("reference extractor reached"))


def test_novel_information():
    q = query("Mình chỉ xoay xở được trong phòng khách, tầm 35 min.")
    assert "location" not in extract(q.message).slots
    out = qa.checked(proposal(("location", "HOME", "phòng khách"), ("minutes", "35", "35 min")), q)
    assert [x.value for x in out.facts] == ["HOME", "35"]
    assert verify(out.facts[0], q) == Status.NORMALIZED


def test_valid_alias():
    q = query("Đổi buổi 2 sang 6h")
    out = qa.checked(proposal(("session", "2", "buổi 2"), ("time", "06:00", "sang 6h")), q)
    assert len(out.facts) == 2
    assert extract(q.message).slots["time"] == out.facts[1].value


@pytest.mark.parametrize(
    "bad",
    [
        ("time", "07:00", "6h"),
        ("time", "08:00", "8h"),
        ("time", "99:65", "6h"),
        ("location", "HOME", "buổi 2"),
    ],
)
def test_reject_independently(bad):
    out = qa.checked(proposal(("session", "2", "buổi 2"), bad), query("Đổi buổi 2 sang 6h"))
    assert len(out.facts) == 1 and out.facts[0].name == "session" and out.clarify


def test_ambiguous():
    out = qa.checked(proposal(("time", "06:00", "6h"), ("time", "07:00", "7h")), query("6h hay 7h"))
    assert not out.facts and out.conflicts == ["time"]


@pytest.mark.parametrize(
    "update",
    [
        {"targetId": "invented"},
        {"operation": "APPLY"},
        {"domain": "MEALS"},
        {"scope": "PLAN", "target": "PLAN"},
        {"reference": "draftId:1"},
        {"version": "v99"},
    ],
)
def test_envelope(update):
    with pytest.raises(ValueError):
        qa.checked(proposal(("session", "2", "buổi 2")) | update, query("đổi buổi 2 sang 6h"))


def test_negation_is_not_global():
    data = proposal(("equipment", "BAND", "dây kháng lực"))
    data["facts"][0]["negative"] = True
    out = qa.checked(data, query("Không có tạ, chỉ có dây kháng lực"))
    assert not out.facts and out.clarify


def test_confirmed_first_session_conflict():
    q = query("buổi đầu tiên").model_copy(update={"confirmed": {"session": ["2"]}})
    assert not qa.checked(proposal(("session", "1", "buổi đầu tiên")), q).facts


def test_oversize_envelope():
    with pytest.raises(ValueError):
        qa.checked(proposal() | {"missing": ["time"] * 65}, query("6h"))


@pytest.mark.parametrize(
    ("msg", "name", "value"),
    [
        ("chỉ có dây kháng lực, không có tạ", "equipment", "WEIGHTS"),
        ("khong phai 4 buoi, chi 3 buoi", "frequency", "4"),
    ],
)
def test_whole_sentence_negative(msg, name, value):
    data = proposal((name, value, msg))
    data["facts"][0]["negative"] = True
    assert qa.checked(data, query(msg)).facts
