import json

import pytest

import adaptive21
import fields as f
from test_v4 import attr, query, reply, slot, window


def make(**kw):
    return json.dumps(
        reply(
            **{
                "version": f.VERSION,
                "intent": "CREATE",
                "domain": "WORKOUT",
                "scope": "WORKOUT",
                "requiresClarification": False,
                **kw,
            }
        )
    )


def sample(week):
    parts = [
        ("relativeStart", week, "tuần sau"),
        ("durationDays", "14", "2 tuần"),
        ("sessionDurationMinutes", "45", "45 phút"),
        ("preferredTime", "06:00", "6h"),
        ("equipment", "DUMBBELL", "đôi tạ"),
        ("equipmentQuantity", "2", "đôi tạ"),
        ("equipmentWeight", "5", "đôi tạ 5kg"),
        ("workoutLocation", "HOME", "tập ở nhà"),
    ]
    q = query("Tập từ tuần sau, 2 tuần, 45 phút, 6h, đôi tạ 5kg, tập ở nhà")
    gold = {
        f"slots[{i}].{k}": v if i else "NEXT_WEEK" for i, (k, v, _) in enumerate(parts)
    }
    return f.evaluate(make(slots=[slot(*p) for p in parts]), q, gold)


@pytest.mark.parametrize(
    "v,hits,status",
    [
        ("NEXT_WEEK", 8, "PASS"),
        ("next_week", 8, "PASS"),
        ("tuần tới", 8, "PASS"),
        ("tuần sau", 8, "PASS"),
        ("1", 7, "PARTIAL"),
        ("LAST_WEEK", 7, "PARTIAL"),
        ("", 7, "PARTIAL"),
    ],
)
def test_independent(v, hits, status):
    r = sample(v)
    assert r["score"]["normalized"]["hits"] == hits and r["stage"] == status
    assert r["score"]["direct"]["hits"] == (8 if v == "NEXT_WEEK" else 7)
    assert not r["businessEligible"]


@pytest.mark.parametrize(
    "e,reason",
    [
        ("tuần thứ hai", "TIME_NOT_IN_EVIDENCE"),
        ("sau một tuần", "TIME_NOT_IN_EVIDENCE"),
        ("trong một tuần", "TIME_NOT_IN_EVIDENCE"),
        ("tuần này", "TIME_CONTRADICTION"),
        ("không phải tuần tới", "NEGATED_VALUE"),
    ],
)
def test_relative(e, reason):
    r = f.audit(make(slots=[slot("relativeStart", "NEXT_WEEK", e)]), query(e))
    assert reason in r["violations"]


@pytest.mark.parametrize(
    "topic,concept,expected",
    [
        ("NUTRITION", "MAINTENANCE_ENERGY", "PASS"),
        (None, "MAINTENANCE_ENERGY", "DERIVED"),
        ("NUTRITION", None, "PASS"),
        ("WORKOUT", "MAINTENANCE_ENERGY", "SEMANTIC_CONFLICT"),
        ("UNKNOWN", "PROTEIN", "DERIVED"),
        (None, "OTHER", "UNSUPPORTED_CONCEPT"),
    ],
)
def test_knowledge(topic, concept, expected):
    s = "Tập và năng lượng duy trì, protein"
    attrs = []
    if concept:
        attrs.append(attr("knowledgeConcept", concept, s))
    if topic:
        attrs.append(attr("knowledgeTopic", topic, s))
    result = f.evaluate(
        make(intent="READ", domain="KNOWLEDGE", attributes=attrs), query(s), {}
    )
    if expected == "DERIVED":
        assert (
            result["derivedFields"][0]["source"] == "DERIVED"
            and not result["semanticValid"]
        )
    elif expected == "UNSUPPORTED_CONCEPT":
        assert expected in result["violations"]
    else:
        assert result["stage"] == expected


@pytest.mark.parametrize("v", ["HOME", "home", "At home", "Ở nhà", "Tại nhà", "Nhà"])
def test_explicit(v):
    assert f.audit(
        make(slots=[slot("workoutLocation", v, "ở nhà")]), query("Tôi tập ở nhà")
    )["semanticValid"]


@pytest.mark.parametrize(
    "s,v,reason",
    [
        ("Nhà tôi có đôi tạ", "HOME", "SITE_UNCONFIRMED"),
        ("Tôi có tạ ở nhà nhưng tập tại gym", "HOME", "OTHER_LOCATION"),
        ("Ở nhà không có dụng cụ nên tôi tập tại phòng gym", "GYM", None),
        ("Không tập ở nhà", "HOME", "NEGATED_SITE"),
    ],
)
def test_site(s, v, reason):
    a = f.audit(make(slots=[slot("workoutLocation", v, s)]), query(s))
    if reason:
        assert reason in a["violations"]
    else:
        assert a["semanticValid"]


def test_availability():
    e = "Tan ca em rảnh ba tối"
    q = query(e + ", nhà có đôi tạ")
    r = f.audit(
        make(
            slots=[
                slot("workoutLocation", "HOME", "nhà"),
                slot("equipmentQuantity", "2", "đôi tạ"),
                slot("sessionsPerWeek", "3", e),
            ],
            availability=[window(e, frequency=3, afterWork=True, timeWindow="EVENING")],
        ),
        q,
    )
    assert {"afterWork", "frequency", "equipmentQuantity", "timeWindow"} <= {
        v["name"] for v in r["validFields"]
    }
    assert r["uncertainFields"][0]["name"] == "workoutLocation"
    assert "sessionsPerWeek" in {v["name"] for v in r["invalidFields"]}


def test_units_conflict_and_evidence():
    s = "6h hoặc 8h, 3kg"
    r = f.audit(
        make(
            slots=[
                slot("preferredTime", "06:00", "6h"),
                slot("preferredTime", "08:00", "8h"),
                slot("sessionDurationMinutes", "3", "3kg"),
                slot("goal", "private_canary", "secret_canary"),
            ]
        ),
        query(s),
    )
    assert {"SEMANTIC_CONFLICT", "MINUTES", "EVIDENCE_MISSING"} <= set(r["violations"])
    assert "canary" not in json.dumps(r)


def test_attributes():
    s = "Tuần tới em tập lại nhẹ sau thời gian dài"
    r = f.audit(
        make(
            slots=[slot("relativeStart", "1", "Tuần tới")],
            attributes=[
                attr("intensity", "LIGHT", s),
                attr("returnToTraining", True, s),
                attr("inactivityDuration", {"count": 2, "unit": "MONTH"}, s),
            ],
        ),
        query(s),
    )
    assert {"intensity", "returnToTraining"} <= {d["name"] for d in r["validFields"]}
    assert "inactivityDuration" in {d["name"] for d in r["invalidFields"]}


def test_ordinal_and_correction():
    s = "ngày thứ hai, không có đôi tạ, không phải 4 buổi mỗi tuần, chỉ 3 buổi mỗi tuần"
    r = f.audit(
        make(
            negated=True,
            correction=True,
            slots=[
                slot("dayOrdinal", "2", "ngày thứ hai"),
                slot("equipment", "DUMBBELL", "không có đôi tạ", negated=True),
                slot(
                    "sessionsPerWeek", "4", "không phải 4 buổi mỗi tuần", negated=True
                ),
                slot("sessionsPerWeek", "3", "3 buổi mỗi tuần", correction=True),
            ],
            availability=[window("ngày thứ hai", weekday="MONDAY", status="UNKNOWN")],
        ),
        query(s),
    )
    assert len([d for d in r["validFields"] if d["index"] is not None]) == 4
    assert "weekday" in {d["name"] for d in r["invalidFields"]}


def test_stop():
    assert len(f.offline_batch([("{}", query("hi"), {})] * 5)) == 3
    for bad in ['{"id":"xx"}', '{"a":1,"a":2}', "x" * 17000]:
        with pytest.raises(f.old.Reject) as exc:
            f.offline_batch([(bad, query("hi"), {})])
        assert exc.value.stage == "STOP"


def test_balanced():
    rows = adaptive21.pilot()
    assert sum(r["expected"] for r in rows) == 4
    assert all(r["E2.1"]["ask"] == r["expected"] for r in rows)


def test_derived_separate():
    s = "Protein là gì?"
    result = f.evaluate(
        make(
            intent="READ",
            domain="KNOWLEDGE",
            attributes=[attr("knowledgeConcept", "PROTEIN", s)],
        ),
        query(s),
        {"derived.knowledgeTopic": "NUTRITION"},
    )
    assert (
        result["score"]["normalized"]["hits"] == 0
        and result["score"]["withDerived"]["hits"] == 1
    )
    assert not result["businessEligible"]


def test_lost_details():
    s = "Tuần sau rảnh lúc 8h"
    r = f.audit(make(availability=[window(s)]), query(s))
    assert r["violations"].count("LOST_WINDOW_DETAIL") == 2


def test_incomplete_time():
    s = "Từ tuần sau, 2027-02-01"
    a = f.audit(
        make(
            slots=[
                slot("relativeStart", "NEXT_WEEK", "tuần sau"),
                slot("startDate", "2027-02-01", "2027-02-01"),
            ]
        ),
        query(s),
    )
    assert a["violations"].count("BACKEND_DATE_RESOLVER") == 2


def test_negative_clip():
    s = "Không rảnh"
    a = f.audit(make(availability=[window("rảnh")]), query(s))
    assert "NEGATED_EVIDENCE" in a["violations"]


def test_free_text_is_private():
    s = "private_canary"
    r = f.audit(make(slots=[slot("food", s, s)]), query(s))
    assert s not in json.dumps(r)
    assert not r["businessEligible"]


def test_context():
    r = f.evaluate(make(), query("x"), {}, context_ok=False)
    assert r["stage"] == "CONTEXT_INSUFFICIENT"


def test_topic_type():
    s = "Protein là gì?"
    r = f.audit(
        make(
            intent="READ",
            domain="KNOWLEDGE",
            attributes=[attr("knowledgeConcept", True, s)],
        ),
        query(s),
    )
    assert "UNSUPPORTED_CONCEPT" in r["violations"]


def test_order_independent():
    s = "6h và 2 tuần"
    a = make(
        slots=[
            slot("preferredTime", "06:00", "6h"),
            slot("durationDays", "14", "2 tuần"),
        ]
    )
    r = f.evaluate(
        a, query(s), {"slots[0].durationDays": "14", "slots[1].preferredTime": "06:00"}
    )
    assert r["score"]["direct"]["hits"] == 2


def test_negative_not_positive():
    s = "không có đôi tạ"
    r = f.evaluate(
        make(negated=True, slots=[slot("equipment", "DUMBBELL", s, negated=True)]),
        query(s),
        {"equipment": "DUMBBELL"},
    )
    assert r["score"]["direct"]["hits"] == 0
