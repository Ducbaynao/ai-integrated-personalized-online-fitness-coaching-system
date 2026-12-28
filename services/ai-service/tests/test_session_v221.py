import pytest
from test_training_v4 import generate, request, response

from app.services.session_time import COOL, WARM, fit, timeline


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    for version in (4, 5, 14, 21, 22, 221):
        monkeypatch.setenv(f"AI_AGENT_V{version}_ENABLED", "true")


@pytest.mark.parametrize(
    ("minutes", "dose", "n"),
    [
        (15, "2x10r/45", 5),
        (20, "2x15r/60", 5),
        (50, "3x12r/105", 6),
        (55, "3x12r/105", 6),
        (60, "3x12r/105", 6),
        (75, "4x15r/120", 6),
    ],
)
def test_four_sessions(minutes, dose, n):
    def model(body):
        props = body["response_format"]["json_schema"]["schema"]["properties"]
        dates = props["calendar"]["required"]
        return response(
            {
                "summary": "Test",
                "start": "16:30",
                "calendar": {d: [f"{i}:{dose}" for i in range(1, n + 1)] for d in dates},
            }
        )

    result, calls = generate(request(7, 4, minutes), [model])
    assert result.status == "GENERATED", result
    assert len(calls) == 1
    active = [d for d in result.days if d.exercises]
    assert len(active) == 4
    for d in active:
        es = d.exercises
        assert sum(e.sets for e in es) <= 20
        assert es[0].time == "16:30"
        sec = sum(e.sets * e.count * 3 + (e.sets - 1) * e.restSeconds for e in es) + 60 * (
            len(es) - 1
        )
        if minutes >= 50:
            assert es[0].notes == WARM and es[-1].notes == COOL
            sec += 780
        assert minutes * 48 <= sec <= minutes * 60
        assert d.estimatedDurationMinutes == (sec + 59) // 60


def test_capacity_fails_closed():
    result, calls = generate(request(7, 4, 90), [])
    assert not calls and not result.days and "SESSION_CAPACITY" in result.errorMessage


def test_duration_keeps_seconds_and_does_not_pad():
    one = {"sets": 3, "kind": "DURATION", "count": 45, "rest": 90}
    rows = [one] * 6
    assert timeline(rows, True)[1] == 2970
    assert timeline(rows, False)[1] == 2190
    assert timeline([], True) == ([], 0)
    assert fit(rows, 75, False) == rows
    reduced = fit(rows, 50, True)
    assert all(x["rest"] == 90 and x["sets"] <= 3 for x in reduced)
