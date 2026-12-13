import json

import pytest
from compare_v4 import combine, tables
from contract import Query, Reject, checked, envelope
from language import facts, ordinals
from offline import MODEL, RESERVE, Controlled, Fake


def query(s):
    return Query(message=s, pending=False, domain="UNKNOWN", version="cv13-v4")


def reply(**kw):
    return dict(
        {
            "version": "cv13-v4",
            "intent": "UNKNOWN",
            "domain": "UNKNOWN",
            "scope": "UNKNOWN",
            "slots": [],
            "negated": False,
            "correction": False,
            "requiresClarification": True,
            "missingInformation": [],
            "availability": [],
            "attributes": [],
            "explicitAction": False,
            "actionEvidence": None,
        },
        **kw,
    )


def validate(s, **kw):
    return checked(json.dumps(reply(**kw)), query(s))


def window(s, **kw):
    return dict(
        {
            "weekday": None,
            "relativeWeek": None,
            "status": "AVAILABLE",
            "timeWindow": None,
            "at": None,
            "frequency": None,
            "afterWork": None,
            "inferredConstraint": None,
            "evidence": s,
            "source": "NORMALIZED",
        },
        **kw,
    )


def slot(k, v, e, **kw):
    return dict(
        {
            "name": k,
            "value": v,
            "evidence": e,
            "source": "NORMALIZED",
            "negated": False,
            "correction": False,
            "confidence": 0.9,
            "scope": "WORKOUT",
            "requiresClarification": False,
        },
        **kw,
    )


def attr(k, v, e):
    return {"name": k, "value": v, "evidence": e, "source": "NORMALIZED"}


@pytest.mark.parametrize(
    "s,w",
    [
        (
            "Tan ca em rảnh ba tối",
            {"frequency": 3, "timeWindow": "EVENING", "afterWork": True},
        ),
        ("Tôi chỉ rảnh buổi tối", {"timeWindow": "EVENING"}),
        ("Rảnh 3 tối mỗi tuần", {"frequency": 3, "timeWindow": "EVENING"}),
        ("Sau giờ làm tôi mới tập được", {"afterWork": True}),
        ("Rảnh hai ngày cuối tuần", {"frequency": 2}),
        ("Chưa biết tuần tới rảnh ngày nào", {"status": "UNKNOWN", "relativeWeek": 1}),
        ("Tuần này tôi chỉ rảnh hai buổi", {"frequency": 2, "relativeWeek": 0}),
        (
            "Thứ tư tuần sau tôi bận",
            {"weekday": "WEDNESDAY", "relativeWeek": 1, "status": "UNAVAILABLE"},
        ),
        ("Thứ 6 không rảnh cả ngày", {"weekday": "FRIDAY", "status": "UNAVAILABLE"}),
        (
            "Thứ 3 không rảnh lúc 17h",
            {"weekday": "TUESDAY", "status": "UNAVAILABLE", "at": "17:00"},
        ),
        (
            "Thứ 5 phải tăng ca",
            {
                "weekday": "THURSDAY",
                "status": "UNKNOWN",
                "source": "INFERRED",
                "inferredConstraint": "OVERTIME",
            },
        ),
        (
            "Thứ 5 đi công tác",
            {
                "weekday": "THURSDAY",
                "status": "UNKNOWN",
                "source": "INFERRED",
                "inferredConstraint": "TRAVEL",
            },
        ),
        (
            "Tối nay về muộn",
            {
                "timeWindow": "EVENING",
                "status": "UNKNOWN",
                "source": "INFERRED",
                "inferredConstraint": "LATE_RETURN",
            },
        ),
        (
            "Có cuộc họp lúc 18h",
            {
                "at": "18:00",
                "status": "UNKNOWN",
                "source": "INFERRED",
                "inferredConstraint": "MEETING",
            },
        ),
    ],
)
def test_windows(s, w):
    assert not validate(s, availability=[window(s, **w)]).slots


def test_pair():
    s = "Rảnh thứ ba và thứ năm"
    validate(s, availability=[window(s, weekday=d) for d in ("TUESDAY", "THURSDAY")])
    a, b = "Thứ tư tuần này bận", "tuần sau rảnh"
    validate(
        a + " nhưng " + b,
        availability=[
            window(a, weekday="WEDNESDAY", status="UNAVAILABLE", relativeWeek=0),
            window(b, relativeWeek=1),
        ],
    )


@pytest.mark.parametrize(
    "s",
    [
        "buổi 2",
        "buổi thứ 2",
        "buổi số 2",
        "buổi thứ hai",
        "Buổi tập 2",
        "BUOI   TAP THU HAI",
    ],
)
def test_session(s):
    validate(s, slots=[slot("sessionOrdinal", "2", s)])
    assert ("weekday", "MONDAY") not in facts(s)


@pytest.mark.parametrize(
    "s,k,v",
    [
        ("ngày 3 của giáo án", "dayOrdinal", 3),
        ("ngày thứ ba", "dayOrdinal", 3),
        ("tuần 2 của giáo án", "planWeekOrdinal", 2),
        ("tuần thứ hai", "planWeekOrdinal", 2),
        ("2 buổi mỗi tuần", "sessionsPerWeek", "2"),
        ("2 tuần", "durationDays", "14"),
        ("thứ 2", "weekday", "MONDAY"),
        ("đôi tạ 5kg", "equipmentWeight", "5"),
        ("đôi tạ 5kg", "equipmentQuantity", "2"),
        ("đôi tạ 5kg", "equipment", "DUMBBELL"),
        ("Tôi mới tập lại", "returnToTraining", True),
        ("Tôi nghỉ tập 3 tháng rồi", "inactivityDuration", (3, "MONTH")),
        ("Tôi muốn bắt đầu nhẹ thôi", "intensity", "LIGHT"),
        ("Tuần tới tôi muốn quay lại phòng gym", "returnToTraining", True),
        ("TDEE nghĩa là gì", "knowledgeConcept", "MAINTENANCE_ENERGY"),
        ("Protein có tác dụng gì", "knowledgeConcept", "PROTEIN"),
        ("Tôi có nên tập vào buổi sáng không", "knowledgeTopic", "WORKOUT"),
    ],
)
def test_normalize(s, k, v):
    assert (k, v) in facts(s)


@pytest.mark.parametrize(
    "s",
    [
        "2 buổi mỗi tuần",
        "thứ 2",
        "buổi 2 hiệp",
        "buổi 3 lần",
        "buổi 6h",
        "2 tuần",
        "buổi 2kg",
        "buổi 2 ngày",
    ],
)
def test_no_index(s):
    assert not list(ordinals(s))


def test_update():
    s = "doi gio buoi 2 sang 6h"
    slots = [slot("sessionOrdinal", "2", s), slot("preferredTime", "06:00", s)]
    assert len(validate(s, intent="UPDATE", domain="WORKOUT", slots=slots).slots) == 2
    with pytest.raises(Reject):
        validate(
            s,
            intent="UPDATE",
            domain="WORKOUT",
            slots=slots,
            requiresClarification=False,
        )


def test_unknown():
    for s in (
        "Tiếp tục giáo án hôm trước",
        "Tôi chưa từng tập bao giờ",
        "Lâu rồi tôi không vận động",
    ):
        assert not facts(s) & {("returnToTraining", True), ("intensity", "LIGHT")}
    s = "Từ tuần tới em vận động nhẹ trở lại sau thời gian dài bỏ tập"
    validate(
        s,
        slots=[slot("relativeStart", "NEXT_WEEK", s)],
        attributes=[attr("intensity", "LIGHT", s), attr("returnToTraining", True, s)],
    )
    with pytest.raises(Reject):
        validate(
            s, attributes=[attr("inactivityDuration", {"count": 4, "unit": "MONTH"}, s)]
        )


def test_evidence():
    s = "Thứ ba phải tăng ca"
    for w in [
        window(s, status="UNAVAILABLE"),
        window("bận"),
        window(s, weekday="FRIDAY"),
        window(s, frequency=4),
    ]:
        with pytest.raises(Reject):
            validate(s, availability=[w])
    for flag in ("negated", "correction"):
        with pytest.raises(Reject):
            validate(
                "đôi tạ",
                slots=[slot("equipment", "DUMBBELL", "đôi tạ", **{flag: True})],
            )


def test_mapping():
    s = "Năng lượng duy trì là gì?"
    a = validate(
        s,
        intent="READ",
        domain="KNOWLEDGE",
        requiresClarification=False,
        attributes=[
            attr("knowledgeTopic", "NUTRITION", s),
            attr("knowledgeConcept", "MAINTENANCE_ENERGY", s),
        ],
    )
    labels = {
        "intent": "READ",
        "domain": "MEALS",
        "scope": "MEALS",
        "negated": False,
        "correction": False,
        "clarify": False,
        "slots": ["maintenance"],
        "weekday": None,
        "week": None,
        "availability": None,
        "negative": [],
    }
    t = tables(
        {
            "id": "synthetic",
            "context": "OK",
            "turns": 1,
            "group": "knowledge",
            "labels": labels,
        },
        a,
    )
    assert t["historical"]["status"] == "FAIL" and t["v4"]["status"] == "PASS"
    with pytest.raises(Reject):
        validate(s, intent="CREATE", domain="KNOWLEDGE")


def pair(raw):
    return [
        (200, '{"input_tokens":100}'),
        (
            200,
            json.dumps(
                {
                    "model": MODEL,
                    "status": "completed",
                    "usage": {
                        "input_tokens": 100,
                        "output_tokens": 30,
                        "total_tokens": 130,
                    },
                    "output": [
                        {
                            "type": "message",
                            "role": "assistant",
                            "status": "completed",
                            "content": [{"type": "output_text", "text": raw}],
                        }
                    ],
                }
            ),
        ),
    ]


def test_controlled():
    q = query("Chào")
    fake = Fake(pair(json.dumps(reply())) + pair("{}") * 4)
    r = Controlled()
    assert [k for k, _ in r.run([q] * 5, fake)] == ["VALID"] + ["SCHEMA_FAIL"] * 3
    assert r.nanos == 100000 and r.reserved == 4 * RESERVE and len(fake.calls) == 8
    assert fake.calls[0]["text"] == envelope(q)["text"]
    with pytest.raises(Reject):
        r.run([q], fake)
    with pytest.raises(Reject):
        Controlled().run([q] * 16, fake)
    with pytest.raises(Reject):
        Controlled().run([q], fake, lambda: True)
    assert len(fake.calls) == 8


@pytest.mark.parametrize(
    "bad", ['{"a":1,"a":2}', "NaN", "x" * 17000, '{"targetId":"foo"}']
)
def test_stop(bad):
    f = Fake(pair(bad) * 2)
    with pytest.raises(Reject, match="JSON|SIZE|AUTHORITY"):
        Controlled().run([query("a")] * 2, f)
    assert len(f.calls) == 2


def test_pilot():
    from pilot import pilot

    cases = pilot()
    assert not any(c["E2"][1] for c in cases[:3])
    assert cases[9]["E2"] == ("CONTEXT", False)
    assert cases[13]["E2"] == ("TIME_CONFLICT", False)
    assert cases[14]["E2"] == ("AUTHORITY", False)
    assert all(cases[i]["E2"][1] for i in (3, 5, 6, 7, 8, 10, 11, 12, 15))
    assert combine({}, None) is None


def test_controller_stop():
    for bad in [(403, "{}"), (200, '{"input_tokens":16385}')]:
        f = Fake([bad])
        with pytest.raises(Reject):
            Controlled().run([query("a")], f)
        assert len(f.calls) == 1
    f = Fake(pair("{}"))
    with pytest.raises(Reject):
        Controlled().run([query("a")], f, lambda: bool(f.calls))
    assert len(f.calls) == 1


def test_context_and_clipping():
    from contract import domain_source

    s = "không rảnh"
    with pytest.raises(Reject):
        validate(s, availability=[window("rảnh")])
    with pytest.raises(Reject):
        validate(
            "buổi thứ hai",
            availability=[window("thứ hai", weekday="MONDAY", status="UNKNOWN")],
        )
    ctx = query("chỉnh lại").model_copy(update={"domain": "MEALS", "pending": True})
    assert domain_source(validate("chỉnh lại"), ctx) == ("MEALS", "CONTEXT")


@pytest.mark.parametrize(
    "s,i,d",
    [
        ("Bữa trưa hôm nay của tôi có gì?", "READ", "MEALS"),
        ("Lịch tập hôm nay có gì?", "READ", "WORKOUT"),
        ("Tạo thực đơn cho tôi 7 ngày", "CREATE", "MEALS"),
        ("Đổi bữa tối hôm nay", "UPDATE", "MEALS"),
        ("Lập lịch tập và ăn", "CREATE", "BOTH"),
        ("Tôi có nên tập vào buổi sáng không?", "READ", "KNOWLEDGE"),
    ],
)
def test_independent_queries(s, i, d):
    a = validate(s, intent=i, domain=d)
    assert not a.explicitAction and "targetId" not in a.model_dump()


def test_correction_and_wrong_unit():
    s = "Không phải 4 buổi mỗi tuần, chỉ 3 buổi mỗi tuần"
    validate(
        s,
        correction=True,
        negated=True,
        slots=[
            slot("sessionsPerWeek", "4", "Không phải 4 buổi mỗi tuần", negated=True),
            slot("sessionsPerWeek", "3", "3 buổi mỗi tuần", correction=True),
        ],
    )
    with pytest.raises(Reject):
        validate("đôi tạ 5kg", slots=[slot("sessionDurationMinutes", "5", "5kg")])
    with pytest.raises(Reject):
        validate("rảnh ba tối", slots=[slot("sessionsPerWeek", "3", "rảnh ba tối")])
    with pytest.raises(Reject):
        validate("không tập nhẹ", attributes=[attr("intensity", "LIGHT", "nhẹ")])


@pytest.mark.parametrize("size", [15, 20])
def test_quota(size):
    f = Fake(pair(json.dumps(reply())) * size)
    c = Controlled(limit=size)
    assert len(c.run([query("abc")] * size, f)) == size
    assert len(f.calls) == size * 2 and c.reserved + 17034 in {59619, 73814}


def test_dual_tables_no_label_leak():
    from offline import benchmark

    s = "Protein có tác dụng gì?"
    attrs = [
        attr("knowledgeTopic", "NUTRITION", s),
        attr("knowledgeConcept", "PROTEIN", s),
    ]
    ok = reply(
        intent="READ", domain="KNOWLEDGE", requiresClarification=False, attributes=attrs
    )
    row = {
        "id": "fake",
        "labels": {
            "intent": "READ",
            "domain": "MEALS",
            "scope": "MEALS",
            "negated": False,
            "correction": False,
            "clarify": False,
            "slots": ["protein"],
            "weekday": None,
            "week": None,
            "availability": None,
            "negative": ["private_expected"],
        },
        "turns": 1,
        "group": "knowledge",
        "context": "OK",
        "query": query(s).model_dump(),
    }
    fake = Fake(pair(json.dumps(reply())) + pair("{}") + pair(json.dumps(ok)))
    out = benchmark([row] * 3, fake)
    assert [r["stage"] for r in out] == ["SEMANTIC_FAIL", "SCHEMA_FAIL", "PASS"]
    assert out[-1]["scores"]["historical"]["status"] == "FAIL"
    assert "private_expected" not in json.dumps(fake.calls)


@pytest.mark.parametrize(
    "part,value",
    [
        ("model", "other"),
        ("status", "incomplete"),
        ("usage", {"input_tokens": 100, "output_tokens": 2401, "total_tokens": 2501}),
        ("usage", {"input_tokens": True, "output_tokens": 1, "total_tokens": 2}),
    ],
)
def test_technical_stop(part, value):
    first, second = pair("{}")
    d = json.loads(second[1])
    d[part] = value
    fake = Fake([first, (200, json.dumps(d))])
    with pytest.raises(Reject) as err:
        Controlled().run([query("hello")] * 2, fake)
    assert err.value.stage == "STOP" and len(fake.calls) == 2


def test_merge_conflicting_intent():
    p = {
        "intent": "UPDATE",
        "domain": "WORKOUT",
        "scope": "WORKOUT",
        "negated": False,
        "correction": False,
        "slots": [("preferredTime", "07:00", False)],
        "clarify": False,
    }
    result = combine(
        p,
        validate(
            "6h",
            intent="CREATE",
            domain="WORKOUT",
            requiresClarification=False,
            slots=[slot("preferredTime", "06:00", "6h")],
        ),
    )
    assert result["clarify"] and result["slots"] == p["slots"]


def test_reject_weight_and_negative_action():
    s = "Có đôi tạ, em nặng 55kg"
    with pytest.raises(Reject):
        validate(s, slots=[slot("equipmentWeight", "55", s)])
    with pytest.raises(Reject):
        validate(
            "Đừng đổi buổi tập", explicitAction=True, actionEvidence="đổi buổi tập"
        )
    with pytest.raises(Reject):
        validate(
            "không phải 4 buổi mỗi tuần",
            slots=[slot("sessionsPerWeek", "4", "4 buổi mỗi tuần")],
        )
