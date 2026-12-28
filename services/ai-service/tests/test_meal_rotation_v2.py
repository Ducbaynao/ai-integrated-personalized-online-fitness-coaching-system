from datetime import date, timedelta

from app.services.compact_plans import expand_rotation


def test_rotation_avoids_same_day_repetitions_without_changing_day_types_or_portions():
    dates = [(date(2026, 12, 20) + timedelta(days=i)).isoformat() for i in range(10)]
    types = {d: "TRAINING" if i % 2 else "REST" for i, d in enumerate(dates)}
    recipes = {
        f"{slot}{n}": {"title": f"{slot}{n}", "ingredients": [f"{100 + n}|{food}"]}
        for slot in ("BREAKFAST", "LUNCH", "DINNER")
        for n, food in enumerate(("Cá", "Đậu", "Thịt gà"))
    }
    raw = {"summary": "Rotation", "recipes": recipes}
    v1 = expand_rotation(raw, dates, [], types, packed=True)
    v2 = expand_rotation(raw, dates, [], types, packed=True, pair_varied=True)

    def repetitions(plan):
        return sum(
            3 - len({meal["items"][0]["foodNameQuery"] for meal in d["meals"]})
            for d in plan["days"]
        )

    assert repetitions(v2) < repetitions(v1)
    assert len({tuple(m["title"] for m in d["meals"]) for d in v2["days"]}) == len(dates)
    for day in v2["days"]:
        assert day["dayType"] == types[day["date"]]
        for meal in day["meals"]:
            item = meal["items"][0]
            assert f"{item['quantity']}|{item['foodNameQuery']}" in recipes[meal["title"]]["ingredients"]
