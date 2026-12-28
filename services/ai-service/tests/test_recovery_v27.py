import pytest
from test_training_v4 import request
from app.services.workout_v21 import WorkoutCheck
from app.services.training_v4 import decode_timed


@pytest.mark.parametrize("minutes,count", [(30,5),(40,6),(45,6)])
def test_recovery_slots(monkeypatch,minutes,count):
    for version in (24,25,27):
        monkeypatch.setenv(f"AI_AGENT_V{version}_ENABLED","true")
    req=request(7,5,minutes)
    dates=[f"2026-12-{n}" for n in (21,22,23)]
    day=dates[-1]
    c=WorkoutCheck(req.candidates,minutes,req.modelContext,{d:d for d in dates})
    c.attempt=1
    fmt=c.direct_retry([day],req.candidates)
    fields=fmt["schema"]["properties"]["calendar"]["properties"][day]["properties"]
    selected={key:field["enum"][-1] if i<count else "-" for i,(key,field) in enumerate(fields.items())}
    raw={"calendar":{day:selected},"start":"06:00","summary":"Recovery"}
    result,_,_=decode_timed(raw,fmt,req.candidates,check_duplicates=True,recovery_count=count)
    rows=result["calendar"][day]
    assert len(set(x["key"] for x in rows))==count
    assert c.check(day,rows) is None
    selected[next(iter(selected))]="-"
    with pytest.raises(ValueError):
        decode_timed(raw,fmt,req.candidates,check_duplicates=True,recovery_count=count)

