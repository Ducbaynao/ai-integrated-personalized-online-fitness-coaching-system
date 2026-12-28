"""Workout repair at the provider boundary and under explicit safety constraints."""

import pytest
from test_training_v4 import generate, request, response, template

from app.services.workout_v21 import WorkoutCheck, roles


@pytest.fixture(autouse=True)
def enable(monkeypatch):
    for n in (4, 5, 14, 21):
        monkeypatch.setenv(f"AI_AGENT_V{n}_ENABLED", "true")


def rows(*indices):
    return [{"key": str(i), "sets": 3, "kind": "REPS", "count": 12, "rest": 105} for i in indices]


def make(**flags):
    req = request(7, 7)
    return WorkoutCheck(req.candidates, 45, {**req.modelContext, **flags}, {d: d for d in dates})


dates = [f"2026-12-{i}" for i in range(21, 28)]
main = rows(1, 2, 3, 6, 7, 8)
easy = rows(1, 6, 7, 8, 9, 10)


def test_recovery_exemption_is_date_specific():
    c = make()
    assert c.light == {dates[2], dates[5]}
    assert roles([dates[0], dates[1], dates[3]]) == set()
    assert c.check(dates[2], easy) is None
    error = c.check(dates[0], easy)
    assert error["codes"] == ["MISSING_RESISTANCE"]
    assert error["missingResistance"] == 1 and error["seconds"] == 2208
    assert "RECOVERY_LOAD" in c.check(dates[2], rows(1, 2, 3, 4, 5, 6))["codes"]


def test_replace_missing_resistance_and_recheck():
    c = make()
    fixed, errors = c.evaluate({dates[0]: easy}, rows(2, 3))
    assert not errors
    assert c.check(dates[0], fixed[dates[0]]) is None
    assert any(r["key"] == "2" for r in fixed[dates[0]])


@pytest.mark.parametrize("bad", [main[:3], rows(1, 2, 3, 4, 5, 6, 7, 8)])
def test_fit_with_existing_doses_only(bad):
    c = make()
    fixed, errors = c.evaluate({dates[0]: bad}, main)
    assert not errors and len(fixed[dates[0]]) == 6
    assert all(r in main + bad for r in fixed[dates[0]])


def test_limited_context_and_nonprogress():
    c = make(safetyFlags=["PAIN"])
    for _ in range(2):
        result, errors = c.evaluate({dates[0]: main[:2]}, main)
        assert errors[dates[0]]["missingSeconds"] == 1464
        assert result[dates[0]] == main[:2]
    assert c.repeated


def reply(body, broken):
    p = template(body)
    p["doses"] = {k: "3x12r/105" for k in p["doses"]}
    for day in p["calendar"]:
        p["calendar"][day] = (
            [1, 6, 7, 8, 9, 10] if broken and day == dates[0] else [1, 2, 3, 6, 7, 8]
        )
    return response(p)


@pytest.mark.parametrize("fail_again", [True, False])
def test_seven_sessions_partial_repair(fail_again):
    req = request(7, 7)
    req.modelContext["safetyFlags"] = ["NO_LOCAL_CHANGES"]
    result, calls = generate(req, [lambda b: reply(b, True), lambda b: reply(b, fail_again)])
    assert len(calls) == 2, result
    repair = calls[1]
    assert (
        repair["response_format"]["json_schema"]["schema"]["properties"]["calendar"]["required"]
        == dates[:1]
    )
    assert "MISSING_RESISTANCE" in repair["messages"][0]["content"]
    if fail_again:
        assert result.status == "PROVIDER_ERROR" and not result.days
        assert dates[0] in result.errorMessage and "MISSING_RESISTANCE" in result.errorMessage
    else:
        assert result.status == "GENERATED" and len(result.days) == 7
        assert all(len(day.exercises) == 6 for day in result.days)


def test_repair_skipped_day_without_overwriting_other_days():
    def first(body):
        plan = template(body)
        plan["doses"] = {
            str(i): "3x12r/105" if i in (1, 2, 3, 6, 7, 8) else "-" for i in range(1, 12)
        }
        for d in plan["calendar"]:
            plan["calendar"][d] = [4, 5, 9, 10, 11, 4] if d == dates[0] else [1, 2, 3, 6, 7, 8]
        return response(plan)

    def repair(body):
        fmt = body["response_format"]["json_schema"]
        assert fmt["name"] == "timed_sessions"
        assert fmt["schema"]["properties"]["calendar"]["required"] == dates[:1]
        return response(
            {
                "start": "16:30",
                "summary": "Lịch tập",
                "calendar": {dates[0]: [f"{i}:3x10r/110" for i in (1, 2, 3, 6, 7, 8)]},
            }
        )

    result, calls = generate(request(7, 7), [first, repair])
    assert len(calls) == 2 and result.status == "GENERATED", result
    assert result.days[0].exercises[0].count == 10
    assert all(d.exercises[0].count == 12 for d in result.days[1:])


@pytest.mark.parametrize("can_replace", [True, False])
def test_repeated_timed_index_never_counts_as_extra_work(can_replace):
    def first(body):
        plan = template(body)
        plan["doses"] = {
            str(i): "3x12r/105" if i in (1, 2, 3, 6, 7, 8) else "-" for i in range(1, 12)
        }
        for d in plan["calendar"]:
            plan["calendar"][d] = [4, 5, 9, 10, 11, 4] if d == dates[0] else [1, 2, 3, 6, 7, 8]
        return response(plan)

    def repair(body):
        indices = (1, 2, 3, 6, 7, 7)
        return response(
            {
                "start": "16:30",
                "summary": "Lịch tập",
                "calendar": {dates[0]: [f"{i}:3x10r/110" for i in indices]},
            }
        )

    req = request(7, 7)
    if can_replace:
        req.candidates[7].movementPattern = "MOBILITY"
    result, calls = generate(req, [first, repair])
    assert len(calls) == 2
    if can_replace:
        assert result.status == "GENERATED"
        assert len({e.candidateKey for e in result.days[0].exercises}) == 6
    else:
        assert result.status == "PROVIDER_ERROR" and not result.days
        assert "INVALID_SELECTION" in result.errorMessage


def test_v24_recovery_repair_limits_nonlight_indices(monkeypatch):
    from app.services.workout_v21 import LIGHT

    monkeypatch.setenv("AI_AGENT_V24_ENABLED", "true")
    c = make()
    candidates = list(c.by_key.values())
    fmt = c.direct_retry(dates, candidates)
    fields = fmt["schema"]["properties"]["calendar"]["properties"]
    def indices(day):
        return {int(item.split(":")[0]) for item in fields[day]["items"]["enum"]}
    assert len(indices(dates[0])) == len(candidates)
    assert len(indices(dates[2])) >= 6
    assert sum(candidates[i-1].movementPattern not in LIGHT for i in indices(dates[2])) <= 3


def test_v25_retry_filters_same_named_variants(monkeypatch):
    monkeypatch.setenv("AI_AGENT_V25_ENABLED", "true")
    checker = make()
    candidates = list(checker.by_key.values())
    candidates[-1] = candidates[-1].model_copy(update={"exerciseName": candidates[0].exerciseName})
    checker.attempt = 1
    fmt = checker.direct_retry(dates, candidates)
    for field in fmt["schema"]["properties"]["calendar"]["properties"].values():
        refs = {int(item.split(":")[0]) for item in field["items"]["enum"]}
        assert len(refs) >= 6 and len(candidates) not in refs
    assert "before the colon" in checker.guide(fmt)
    assert "INVALID_SELECTION" in checker.check(dates[0], rows(1,1,2,3,6,7))["codes"]
