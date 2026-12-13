from app.qa.evaluator import ARMS, score


def test_common_cohort():
    labels = {
        "one": {"slots": ["time=06:20", "session=4"], "clarify": False, "domain": "WORKOUT"},
        "two": {"slots": [], "clarify": True},
    }
    arms = {key: {k: dict(v, eligible=True) for k, v in labels.items()} for key in ARMS}
    arms["semantic"]["two"]["eligible"] = False
    arms["parser"]["one"].update(slots=["time=06:20", "session=2"], clarify=True)
    result = score(labels, arms)
    assert result["ids"] == ["one"] and result["excluded"] == ["two"]
    assert result["scores"]["parser"]["slotF1"] == 0.5
    assert result["scores"]["parser"]["unnecessary"] == 1
    assert result["scores"]["semantic"]["slotF1"] == 1
    assert result["scores"]["context"]["costUsd"]["mean"] is None
