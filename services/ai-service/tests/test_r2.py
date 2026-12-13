import json
import time
from functools import partial

import httpx
import pytest

from app.api.routes.context_qa import Snapshot
from app.qa.ledger import digest
from app.qa.r2.contract import Result2, Snapshot2, evaluate
from app.qa.r2.diagnostics import Stop, Trace
from app.qa.r2.fake import envelope, proposal, variant
from app.qa.r2.normalize import canonical
from app.qa.r2.session import Recovery, bodies, stream

Q = Snapshot(
    version="cv13-context-qa1",
    message="Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.",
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


@pytest.mark.parametrize("case", list("ABCDEFGHIJKLMNOPQRSTUV"))
def test_matrix(tmp_path, case):
    msg, obj = variant(case)
    facts = obj["facts"]
    q = Q.model_copy(update={"message": msg})
    book = Recovery(tmp_path / "test.db", "fake")
    order = [
        ["IB01." + s, digest(b)] for s, b in zip(("count", "generation"), bodies(q), strict=True)
    ]

    def handle(req):
        return httpx.Response(
            200,
            json={"input_tokens": 805} if req.url.path.endswith("input_tokens") else envelope(obj),
        )

    fatal = case in "KNOP"
    with httpx.Client(
        transport=httpx.MockTransport(handle), base_url="http://127.0.0.1/v1/"
    ) as client:
        try:
            book.execute(q, partial(stream, client), time.time() + 60, order)
        except Stop:
            assert fatal
        else:
            assert not fatal
    rows = book.replay()
    assert len(rows) == 2 and book.halt.exists()
    trace = book.trace("generation").read_text()
    assert "PRIVATE_CANARY" not in trace and "tăng cơ" not in trace
    t = json.loads(trace)
    assert t["usage"] == "VERIFIED" and t["schema"] == "OK"
    if fatal:
        assert t["decision"] == "STOP" and t["proposal"] == "REJECTED"
        return
    result = Result2.model_validate(rows[-1]["result"]["answer"])
    assert result.clarify and not result.executable
    assert all(f.confidence is None and f.verified and f.origin == "PROVIDER" for f in result.facts)
    accepted = {f.name: f.value for f in result.facts if not f.negative}
    assert (
        accepted["location"] == "HOME" and accepted["days"] == "35" and accepted["frequency"] == "3"
    )
    assert any(f.source == "DERIVED" and f.name == "days" for f in result.facts)
    assert len(t["fields"]) == len(facts)
    if case in "JLMQT":
        assert t["decision"] == "STOP_PARTIAL" and result.decision == "PARTIAL"
        assert ("time" if case == "Q" else "goal") not in accepted
        assert any(d["decision"] == "FIELD_REJECTED" for d in t["fields"])
    else:
        assert (
            result.decision == "VALID"
            and accepted["goal"] == "GAIN"
            and t["decision"] == "STOP_AFTER_IB01"
        )
    if case == "U":
        assert accepted["food"] == "cá hồi áp chảo"
    if case == "V":
        assert any(f.negative and f.value == "4" for f in result.facts)


@pytest.mark.parametrize(
    "name,s,expected",
    [
        (k, v, e)
        for k, values, e in [
            ("time", ["6h", "06:00", "6 giờ sáng"], "06:00"),
            ("time", ["18h30"], "18:30"),
            ("time", ["6h tối"], "18:00"),
            ("equipment", ["Tạ đơn", "Đôi tạ", "Hai quả tạ 5kg"], "WEIGHTS"),
            ("equipment", ["Dây kháng lực"], "BAND"),
            ("equipment", ["Ghế tập"], "BENCH"),
            ("equipment", ["Không có dụng cụ"], "NONE"),
            ("diet", ["Ăn chay"], "VEG"),
            ("frequency", ["3 buổi mỗi tuần", "3 sessions per week"], "3"),
            ("grams", ["0,5 kg"], "500"),
            ("goal", ["weight loss", "giam can"], "LOSS"),
            ("location", ["tại nhà", "home"], "HOME"),
        ]
        for v in values
    ],
)
def test_map(name, s, expected):
    assert canonical(name, s, s) == (name, expected)


def test_units():
    assert canonical("grams", "2 khẩu phần", "2 khẩu phần") == ("portions", "2")
    assert canonical("grams", "200 ml", "200 ml") == ("volumeMl", "200")
    assert not canonical("days", "5", "5 tuần")
    assert not canonical("time", "06:00", "buổi sáng")


@pytest.mark.parametrize(
    "text,missing",
    [
        ("Dị ứng đậu phộng", "allergy"),
        ("Hạn chế chạy", "avoid"),
        ("Giữ nguyên giờ", "keep"),
        ("Không ăn thịt", "negation"),
        ("Đừng chạy", "negation"),
    ],
)
def test_omitted_safety(text, missing):
    q = Q.model_copy(update={"message": Q.message + " " + text})
    t = Trace("generation", "fake")
    r = evaluate(t, proposal("complete"), q, Stop)["answer"]
    assert missing in r["missing"] and r["decision"] == "PARTIAL" and r["clarify"]
    assert not r["executable"] and len(r["facts"]) == 4
    assert t.fields[-1]["decision"] == "FIELD_REJECTED"


def test_schema_redacted():
    t = Trace("generation", "fake")
    obj = proposal("complete")
    obj["facts"][1]["value"] = {"CANARY": "secret"}
    with pytest.raises(Stop):
        evaluate(t, obj, Q, Stop)
    d = t.fields[0]
    assert d["field"] == "location" and d["path"] == "facts[1].value"
    assert d["expected"] == "STRING" and "CANARY" not in str(t)
    assert t.proposal == "REJECTED"


def test_memory():
    q = Snapshot2.model_validate(
        {**Q.model_dump(), "temporary": {"food": ["cá hồi áp chảo"], "volumeMl": ["200"]}}
    )
    assert q.temporary["food"] == ["cá hồi áp chảo"]
    with pytest.raises(ValueError):
        Snapshot2.model_validate({**Q.model_dump(), "temporary": {"goal": ["tăng cơ"]}})


@pytest.mark.parametrize("prefix", ["không", "đừng", "không phải"])
def test_no_polarity_flip(prefix):
    obj = proposal("complete")
    q = Q.model_copy(update={"message": Q.message.replace("tăng cơ", prefix + " tăng cơ")})
    t = Trace("generation", "fake")
    r = evaluate(t, obj, q, Stop)["answer"]
    assert "goal" in r["conflicts"] and t.fields[0]["code"] == "CONFLICT"


def test_scope():
    with pytest.raises(Stop, match="SCOPE_EXPANSION"):
        evaluate(
            Trace("generation", "fake"),
            proposal("update"),
            Q.model_copy(update={"scope": "SESSION"}),
            Stop,
        )


def test_confirmed():
    q = Q.model_copy(update={"confirmed": {"goal": ["LOSS"]}})
    r = evaluate(Trace("generation", "fake"), proposal("complete"), q, Stop)["answer"]
    assert r["conflicts"] == ["goal"] and len(r["facts"]) == 3


def test_previous_forms():
    assert canonical("frequency", "3", "ba buổi") == ("frequency", "3")
    assert canonical("session", "1", "buổi đầu tiên") == ("session", "1")
    assert not canonical("start", "31/2", "31/2")
    assert canonical("count", "2", "đôi tạ") == ("count", "2")
