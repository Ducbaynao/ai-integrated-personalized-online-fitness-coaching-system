import hashlib
from dataclasses import replace
from pathlib import Path

import pytest

from app.evaluation.conversation import Context, Shadow, extract

path = Path(__file__).resolve().parents[3] / "reports/agent-conversation-m4.2f-20261213/chains.txt"
cases = path.read_text(encoding="utf8").strip().split("\n\n")
ctx = Context("a", "c", "s", 1, frozenset("AB"), 10)


def run(chain):
    agent = Shadow()
    for line in chain.splitlines():
        msg, expected, ask = line.split("|")
        f = agent.turn(ctx, 1, choose=msg[1:]) if msg.startswith("@") else agent.turn(ctx, 1, msg)
        errors = []
        for pair in expected.split():
            k, _, v = pair.partition("=")
            if k.startswith("!"):
                if k[1:] in f.slots:
                    errors.append(pair)
            elif f.slots.get(k) != v:
                errors.append(pair)
        yield (msg, f, ask, errors)


@pytest.mark.parametrize("chain", cases)
def test_chain(chain):
    assert (
        hashlib.sha256(path.read_bytes()).hexdigest()
        == "1c0941ba98db85a392147df9a18e2e87a0005c516f4f09d5171e0c1e86c6b49d"
    )
    for msg, f, ask, errors in run(chain):
        assert not f.executable
        assert not errors, (msg, errors, f.slots)
        assert f.missing == ask, msg


@pytest.mark.parametrize(
    "msg,key,yes,no",
    [
        ("Không phải thứ ba mà thứ năm", "weekday", "THU", "TUE"),
        ("khong phai 4 buoi, toi chi tap duoc 3 buoi", "frequency", "3", "4"),
        (
            "Tôi tập ở nhà lúc 18h, không có tạ, chỉ có dây kháng lực",
            "equipment",
            "BAND",
            "WEIGHTS",
        ),
        ("chỉ có dây đàn hồi, ko có tạ", "equipment", "BAND", "WEIGHTS"),
        ("Tôi không dị ứng trứng nhưng dị ứng đậu phộng", "allergy", "PEANUT", "EGG"),
        ("dị ứng lạc, không dị ứng trứng", "allergy", "PEANUT", "EGG"),
    ],
)
def test_local(msg, key, yes, no):
    f = extract(msg)
    assert f.slots[key] == yes and (key, no) in f.negative


def test_isolation():
    a = Shadow()
    a.turn(ctx, 1, "đổi giờ buổi 2 sang 6h")
    for k in ["actor", "subject", "conversation"]:
        with pytest.raises(PermissionError):
            a.turn(replace(ctx, **{k: "other"}), 2, "tiếp tục")
    with pytest.raises(PermissionError):
        a.turn(ctx, 2, choose="X")
    assert not a.turn(replace(ctx, revision=2), 2, choose="A").slots
    with pytest.raises(ValueError):
        a.turn(ctx, 2, "tiếp tục")
    with pytest.raises(ValueError):
        a.turn(replace(ctx, revision=2), 11, "tiếp tục")


def test_scope():
    f = extract("Đừng chuyển cả tuần, chỉ chuyển buổi cuối")
    assert ("scope", "WEEK") in f.negative and f.scope == "SESSION"
    f = extract("Giảm cơm bữa trưa, giữ nguyên món tối")
    assert f.slots["meal"] == "LUNCH" and "DINNER" in f.preserve
    f = extract("Tôi muốn tập lại sau hai tháng nhưng tránh chạy nhảy")
    assert f.intent == "CREATE" and f.slots["avoid"] == "RUN_JUMP"


def test_real_validator_fake_transport():
    import json

    def fake(q):
        return json.dumps(
            {
                "intent": "UPDATE",
                "domain": "WORKOUT",
                "scope": "SESSION",
                "negated": False,
                "correction": False,
                "requiresClarification": False,
                "missingInformation": [],
                "slots": [
                    {
                        "name": "sessionDurationMinutes",
                        "value": "45",
                        "evidence": "45 phút",
                        "scope": "SESSION",
                        "negated": False,
                        "correction": False,
                        "confidence": 0.95,
                        "requiresClarification": False,
                    }
                ],
            }
        )

    f = Shadow().turn(ctx, 1, "Đổi buổi 2 thành 45 phút", semantic=fake)
    assert f.slots == {"session": "2", "minutes": "45"} and f.missing == "target"
    f = Shadow().turn(ctx, 1, "Đổi buổi 2 thành 35 phút", semantic=fake)
    assert f.rejected and "minutes" not in f.slots
    for text in (
        "doi gio buoi 2 sang 6h",
        "Đừng chuyển cả tuần, chỉ buổi cuối",
        "đổi trưa ngày 4 sang 120g đậu",
    ):
        assert Shadow().turn(ctx, 1, text, semantic=lambda q: "{}").rejected == ["validation"]
    assert not Shadow().turn(ctx, 1, "ở nhà", semantic=lambda q: "{}").rejected


def test_diagnostics():
    from app.evaluation.safe_diagnostics import diagnostic

    log = diagnostic(
        "generation",
        400,
        b"private",
        {},
        {"message": "private", "type": "private", "param": "private", "code": "invalid_value"},
    )
    assert "private" not in str(log) and log["code"] == "invalid_value" and (log["bytes"] == 7)


def test_multiple_negations():
    f = extract("ở nhà lúc 18h, không có tạ, không dị ứng trứng nhưng dị ứng lạc")
    assert f.slots == {"location": "HOME", "time": "18:00", "allergy": "PEANUT"}
    assert len(f.negative) == 2
    assert extract("doii gio buoi 3").intent == "UPDATE"
    assert extract("tạo giáo án tập và ăn uống").domain == "BOTH"


def test_calendar_not_meal():
    assert "meal" not in extract("từ tuần tới vận động nhẹ trở lại").slots
    assert "meal" not in extract("đổi ngày bắt đầu sang cuối tháng").slots
    assert extract("đừng đổi cả tuần").intent != "UPDATE"


def test_pending_and_observation():
    a = Shadow()
    a.turn(ctx, 1, "đổi buổi 2 sang 6h")
    a.turn(ctx, 1, "thứ tư bận, thứ năm rảnh")
    a.turn(ctx, 1, "tạm dừng")
    a.turn(ctx, 1, "9h")
    f = a.turn(ctx, 1, "tiếp tục giáo án")
    assert f.slots["time"] == "06:00" and f.calendar == {"WED": "busy", "THU": "free"}
    assert f.missing == "target"
    f = a.turn(ctx, 1, "đổi trưa ngày 4 sang 120g đậu")
    assert "time" not in f.slots and "session" not in f.slots
    assert f.scope == "DISH"


def test_qa_off(monkeypatch):
    monkeypatch.delenv("AI_TEST_MODE", raising=False)
    with pytest.raises(PermissionError):
        Shadow()


@pytest.mark.parametrize(
    ("message", "expected", "rejected", "corrected"),
    [
        ("Đừng chuyển cả tuần, chỉ buổi cuối", {"session": "LAST"}, ("scope", "WEEK"), True),
        ("Không phải thứ ba mà thứ năm", {"weekday": "THU"}, ("weekday", "TUE"), True),
        (
            "Đừng đổi món tối, giảm cơm trưa đi",
            {"meal": "LUNCH", "food": "RICE"},
            ("meal", "DINNER"),
            True,
        ),
        (
            "Tập 2 tuần từ cuối tháng, nghỉ chủ nhật",
            {"rest": "SUN", "days": "14"},
            ("weekday", "SUN"),
            False,
        ),
        (
            "Tập lại sau hai tháng nghỉ, tránh chạy và nhảy",
            {"return": "YES", "avoid": "RUN_JUMP"},
            ("activity", "RUN_JUMP"),
            False,
        ),
    ],
)
def test_outcomes(message, expected, rejected, corrected):
    f = extract(message)
    assert f.correction is corrected and rejected in f.negative
    assert expected.items() <= f.slots.items()
    assert f.slots.get(rejected[0]) != rejected[1]


def test_follow_up_does_not_revive_rejected_values():
    a = Shadow()
    a.turn(ctx, 1, "4 buổi, ở nhà, 18h")
    a.turn(ctx, 1, "không phải 4 buổi mà 3 buổi")
    f = a.turn(ctx, 1, "chỉ có dây kháng lực, không có tạ")
    assert f.slots == {"frequency": "3", "location": "HOME", "time": "18:00", "equipment": "BAND"}


def test_topic_and_location():
    f = extract("Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ")
    assert "location" not in f.slots and f.slots["count"] == "2"
    assert extract("xem lịch").intent == "READ"
    assert extract("ghi nhật ký bữa trưa").intent == "LOG"
    assert extract("quay lại giáo án vừa tạo").intent == "RESUME"
    assert extract("cho minh an chay 1t").missing == "unit"
    assert extract("thứ tư tăng ca, thứ năm rảnh").intent == "AVAILABILITY"


def test_interpret_shadow_round_trip(monkeypatch):
    import json

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import internal_interpretation as api
    from app.evaluation.conversation import interpretation_adapter

    app = FastAPI()
    app.include_router(api.router)
    monkeypatch.setattr(api.settings, "environment", "qa")
    monkeypatch.setattr(api.settings, "internal_service_key", "fixture-only")

    async def synthetic(body):
        assert json.loads(body["input"])["pending"] is False
        return json.dumps(
            {
                "version": api.VERSION,
                "availability": [],
                "planWeekOrdinal": None,
                "explicitAction": True,
                "intent": "UPDATE",
                "domain": "WORKOUT",
                "scope": "SESSION",
                "negated": False,
                "correction": False,
                "requiresClarification": False,
                "missingInformation": [],
                "slots": [
                    {
                        "name": "sessionDurationMinutes",
                        "value": "35",
                        "scope": "SESSION",
                        "confidence": 0.91,
                        "negated": False,
                        "correction": False,
                        "requiresClarification": False,
                        "evidence": "35 phút",
                    }
                ],
            }
        )

    app.state.synthetic_interpreter = synthetic
    with TestClient(app) as client:

        def send(request):
            response = client.post(
                "/internal/v1/workflows/intent/interpret",
                json=request.model_dump(),
                headers={"X-Internal-Service-Key": "fixture-only"},
            )
            assert response.status_code == 200
            return response.text

        bridge = interpretation_adapter(send, pending=False, domain="WORKOUT")
        a = Shadow()
        f = a.turn(ctx, 1, "Đổi buổi 2 thành 35 phút", semantic=bridge)
        assert f.missing == "target" and not f.executable
        assert a.turn(ctx, 2, choose="B").slots == {"session": "2", "minutes": "35"}


def test_forbidden_change():
    f = extract("đừng chuyển buổi 2 sang 6h")
    assert f.intent == "INFORM" and "time" not in f.slots
    a = Shadow()
    a.turn(ctx, 1, "18h")
    assert "CONTEXT_CONFLICT" in a.turn(ctx, 2, "20h").reasons


def test_negative_action_local():
    f = extract("ở nhà lúc 18h, đừng chuyển buổi 3")
    assert f.slots == {"location": "HOME", "time": "18:00"}
