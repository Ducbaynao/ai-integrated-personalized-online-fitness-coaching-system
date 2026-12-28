import pytest

from app.agent_v2 import dialogue_v7, semantic_v7
from app.agent_v2.contracts_v6 import DialogueRequest
from app.services.meal_v31 import MealRepair


def menu(title, ingredient):
    return {
        "days": [
            {
                "date": "2026-12-25",
                "meals": [
                    {"mealSlot": "BREAKFAST", "title": title, "items": []},
                    {
                        "mealSlot": "DINNER",
                        "title": "Rau",
                        "items": [{"foodNameQuery": ingredient}],
                    },
                ],
            }
        ]
    }


@pytest.mark.parametrize(
    "food,bad",
    [
        ("hải sản", "nước mắm"),
        ("seafood", "dầu hào"),
        ("sữa", "whey"),
        ("đậu phộng", "peanuts"),
        ("tôm", "prawns"),
    ],
)
def test_repair(food, bad):
    review = MealRepair()
    ctx = {"dietaryProfile": {"allergies": [food]}}
    for _ in range(2):
        with pytest.raises(ValueError, match="Excluded ingredient"):
            review.check(menu("Bánh mì", bad), ctx, [])
        assert review.last[0]["slot"] == "DINNER"
        assert len(review.preserved) == 1
    fixed = menu(bad, "đậu")
    review.check(fixed, ctx, [])
    assert fixed["days"][0]["meals"][0]["title"] == "Bánh mì"
    assert review.last is None
    with pytest.raises(ValueError):
        MealRepair().check(menu(bad, "đậu"), ctx, [])


def query(message):
    return DialogueRequest(
        message=message,
        today="2026-12-25",
        context="WORKOUT",
        collecting=True,
        missing=["ASK_ALLERGY"],
        pendingScope="BOTH",
        canRemember=False,
        allowModel=True,
        role="STUDENT",
        media="NONE",
        durationDays=7,
        startDate="2026-12-25",
    )


@pytest.mark.parametrize(
    "message",
    ["Hải sản", "Tôi dị ứng Hải sản", "Dị ứng với Tôm", "Mình bị dị ứng Đậu phộng", "Dị ứng Sữa"],
)
def test_direct(monkeypatch, message):
    monkeypatch.setenv("AI_AGENT_V31_ENABLED", "true")
    res = dialogue_v7.authorize({"query": query(message)})
    assert res["source"] == "verified_allergy"
    assert res["decision"].action == "CONTINUE" and res["decision"].slots["allergies"]


@pytest.mark.parametrize(
    "message", ["Hải sản?", "Tôi không dị ứng tôm", "Dị ứng sữa và tôm", "Dị ứng tôm, đổi lịch tập"]
)
def test_mixed(monkeypatch, message):
    monkeypatch.setenv("AI_AGENT_V31_ENABLED", "true")
    res = dialogue_v7.authorize({"query": query(message)}) or {}
    assert res.get("source") != "verified_allergy"


def test_recovery(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V31_ENABLED", "true")
    q = query("Làm tiếp phần còn thiếu giúp mình")
    q.memory = {
        "mealRecovery": {"kind": "INVALID", "stopped": True, "attempts": 2, "private": "secret"}
    }
    assert not semantic_v7.meal_recovery(q)
    q.missing = ["RETRY"]
    assert semantic_v7.meal_recovery(q) == {"kind": "INVALID", "attempts": 2, "stopped": True}
    q.collecting = False
    assert not semantic_v7.meal_recovery(q)


def test_schema_guard():
    from app.services.meal_v31 import duplicate_restrictions

    assert duplicate_restrictions({"allergies": ["tôm", "shrimp"], "foodRestrictions": ["Tôm"]})
    assert not duplicate_restrictions(
        {"allergies": ["tôm"], "foodRestrictions": ["tôm", "ăn chay"]}
    )


def test_energy_feedback():
    from types import SimpleNamespace as Obj

    from app.services.meal_v31 import energy_feedback

    item = Obj(quantity=200, aiKcalPer100g=120, basis="GRAM", sequenceNumber=1)
    days = [Obj(date="2026-12-25", meals=[Obj(mealSlot="DINNER", items=[item])])]
    assert energy_feedback(days, "LOW_ESTIMATED_ENERGY")[0]["estimatedKcal"] == 240
    item.aiKcalPer100g = None
    assert energy_feedback(days, "LOW_ESTIMATED_ENERGY") == []
    assert energy_feedback(days, "MISSING_ESTIMATE")[0]["missing"] == [
        {"slot": "DINNER", "item": 1}
    ]


def test_semantic_resume_only_pending_task(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V31_ENABLED", "true")
    q = query("Làm tiếp phần còn thiếu giúp mình")
    q.missing = ["RETRY"]
    q.memory = {"mealRecovery": {"kind": "TRANSIENT", "stopped": False, "attempts": 1}}
    proposal = semantic_v7.Proposal(intent="ADD", tasks=["MEALS"], evidence=q.message)
    assert dialogue_v7.planning(q, proposal).action == "RETRY"
    assert semantic_v7._context(q, {})["mealRecovery"]["attempts"] == 1
    q.missing = ["ASK_ALLERGY"]
    assert dialogue_v7.planning(q, proposal).action != "RETRY"


def test_milk_full_graph(monkeypatch):
    import asyncio

    from app.agent_v2.planner_v14 import PlannerTrace
    from app.agent_v2.quality_v16 import check_decision

    for v in range(14, 32):
        monkeypatch.setenv(f"AI_AGENT_V{v}_ENABLED", "true")
    q = query("Dị ứng Sữa")
    q.memory = {"openTasks": ["MEALS"], "facts": {"preferredSessionMinutes": 60}}
    trace = PlannerTrace()
    decision, _ = asyncio.run(dialogue_v7.dialogue(q, usage=trace))
    assert trace.calls == 0 and decision.action == "CONTINUE"
    assert "milk" in decision.slots["allergies"]
    assert "preferredSessionMinutes" not in decision.slots
    extra = decision.model_copy(update={"slots": {**decision.slots, "preferredSessionMinutes": 45}})
    checked = check_decision({"query": q, "decision": extra, "usage": trace})
    assert "preferredSessionMinutes" not in checked["decision"].slots
