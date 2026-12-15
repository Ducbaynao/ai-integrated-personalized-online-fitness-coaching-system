import json
import sqlite3
from contextlib import closing
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from test_qa_pilot_routes import decide, evidence, handler, pilot, turn, workout  # noqa: F401

from app.api.routes.internal_plan_range import generate_plan_range
from app.core.config import settings
from app.qa import internal_pilot as ip
from app.services.plan_range_generator import SimulatedPlanRangeGenerator


@pytest.fixture
def scoped(request, monkeypatch, tmp_path):
    calls = request.getfixturevalue("pilot")
    for name, value in {
        "semantic_qa_ledger": str(tmp_path.resolve() / "internal.db"),
        "semantic_qa_requests": 12,
        "semantic_qa_budget_micros": 50000,
        "qa_task_limits": dict(ip.TASKS),
        "semantic_qa_input_micros_per_million": 125000,
        "plan_range_max_retries": 0,
        "openai_max_retries": 0,
        "backend_base_url": "http://127.0.0.1:18841",
        "plan_range_provider": "openai",
    }.items():
        monkeypatch.setattr(settings, name, value)
    return calls


def plan():
    p = workout()
    p.modelContext.update(
        {
            "coachingMode": "SELF_DIRECTED",
            "trainingLocation": "HOME",
            "measurements": {"secret": "sensitive"},
            "unavailableWeekdays": ["THURSDAY"],
            "preferences": {
                "preferredDaysPerWeek": 3,
                "preferredSessionMinutes": 45,
                "limitationsStatus": "NONE_REPORTED",
                "equipment": ["DUMBBELL"],
            },
        }
    )
    p.candidates[0].candidateKey = "cand-1"
    p.candidates.append(
        p.candidates[0].model_copy(update={"candidateKey": "cand-2", "exerciseName": "Row"})
    )
    return p


def test_admission_and_budget(scoped):
    t = turn()
    with ip.session(t.binding.actorId, transport=httpx.MockTransport(handler(scoped))):
        with pytest.raises(httpx.RequestError):
            decide(turn(), [evidence()])
        assert len(scoped) == 0
        for _ in range(6):
            assert decide(t, [evidence()]).cited_chunk_keys
        with pytest.raises(httpx.RequestError):
            decide(t, [evidence()])
        assert len(scoped) == 6
        assert all(x["store"] is False and "tools" not in x for x in scoped)
        with closing(sqlite3.connect(settings.semantic_qa_ledger)) as db:
            assert db.execute("select calls,spent,locked from quota").fetchone() == (6, 14688, 0)
    with (
        pytest.raises(httpx.RequestError),
        ip.session(t.binding.actorId, transport=httpx.MockTransport(handler(scoped))),
    ):
        pytest.fail()


def test_header_and_projection(scoped):
    student = uuid4()

    def send(r):
        assert "authorization" not in r.headers and b"sensitive" not in r.content
        body = json.loads(r.content)
        scoped.append(body)
        data = json.loads(body["messages"][1]["content"])
        res = SimulatedPlanRangeGenerator().generate(type(plan()).model_validate(data))
        fields = {
            "days",
            "summary",
            "usedData",
            "missingData",
            "assumptions",
            "limitations",
            "reasoning",
        }
        return httpx.Response(
            200,
            json={
                "model": ip.LUNA,
                "usage": {"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30},
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": res.model_dump_json(include=fields)},
                    }
                ],
            },
        )

    with ip.session(student, transport=httpx.MockTransport(send)):
        for actor in (None, str(uuid4())):
            with pytest.raises(HTTPException):
                generate_plan_range(plan(), actor)
        assert not scoped
        for _ in range(6):
            res = generate_plan_range(plan(), str(student))
            assert len(res.days) == 7, res.errorCode
        assert not generate_plan_range(plan(), str(student)).days
        assert len(scoped) == 6
    with pytest.raises(HTTPException):
        generate_plan_range(plan(), str(student))


@pytest.mark.parametrize(
    "change", ["limitations", "frequency", "dates", "candidate", "image", "equipment", "role"]
)
def test_reject_unsupported(change):
    p = plan().model_dump()
    ctx = p["modelContext"]
    if change == "limitations":
        ctx["preferences"]["limitations"] = ["private"]
    if change == "frequency":
        ctx["preferences"]["preferredDaysPerWeek"] = 7
    if change == "dates":
        p["requestedPeriod"]["totalDays"] = 30
    if change == "candidate":
        p["candidates"][1]["candidateKey"] = "cand-1"
    if change == "image":
        p["imageConstraints"] = [{"source": "CUSTOM", "displayName": "image"}]
    if change == "equipment":
        ctx["preferences"]["equipment"] = ["free text"]
    if change == "role":
        ctx["coachingMode"] = "HUMAN_COACH"
    with pytest.raises(httpx.RequestError):
        ip._workout(p)


def test_kill_switch(scoped):
    t = turn()
    with ip.session(t.binding.actorId, transport=httpx.MockTransport(handler(scoped))):
        Path(settings.semantic_qa_ledger + ".stop").touch()
        with pytest.raises(httpx.RequestError):
            decide(t, [evidence()])
    assert not scoped


def test_timeout_no_retry(scoped):
    t = turn()

    def fail(r):
        scoped.append(1)
        raise httpx.ReadTimeout("test")

    with ip.session(t.binding.actorId, transport=httpx.MockTransport(fail)):
        for _ in range(2):
            with pytest.raises(httpx.RequestError):
                decide(t, [evidence()])
        assert Path(settings.semantic_qa_ledger + ".stop").exists()
        assert len(scoped) == 1


def test_no_default_grant(scoped):
    with pytest.raises(httpx.RequestError), ip.session(uuid4()):
        pytest.fail()
    assert not Path(settings.semantic_qa_ledger).exists()


def test_expired_fixture_and_mocked_http_client(scoped, monkeypatch, tmp_path):
    # Only 1970 dates and a fake credential. The client receives a local transport.
    from pydantic import SecretStr

    t = turn()
    actor = t.binding.actorId
    grant = {
        "scope": "M4.5C-internal",
        "student": str(actor),
        "approved": True,
        "tasks": ip.TASKS,
        "model": ip.LUNA,
        "endpoint": ip.ENDPOINT,
        "maxMicros": 50000,
        "retries": 0,
        "startUtc": 100,
        "endUtc": 1900,
    }
    (tmp_path / "approval.json").write_text(json.dumps(grant))
    key = SecretStr("dummy-unit-test")
    client = httpx.Client

    def fake(req):
        assert str(req.url) == ip.ENDPOINT and req.method == "POST"
        assert req.headers["Authorization"] == "Bearer dummy-unit-test"
        return handler(scoped)(req)

    def make_client(**kwargs):
        assert kwargs == {"trust_env": False, "follow_redirects": False}
        return client(transport=httpx.MockTransport(fake), **kwargs)

    monkeypatch.setattr(httpx, "Client", make_client)
    with pytest.raises(httpx.RequestError), ip.session(actor, credential=key):
        pytest.fail()
    monkeypatch.setattr(ip.time, "time", lambda: 150)
    with pytest.raises(httpx.RequestError), ip.session(uuid4(), credential=key):
        pytest.fail()
    with ip.session(actor, credential=key) as live:
        assert "dummy-unit-test" not in repr(live)
        assert decide(t, [evidence()]).cited_chunk_keys
        assert scoped[0]["service_tier"] == "default" and scoped[0]["reasoning_effort"] == "none"
        assert len(scoped) == 1
    assert (tmp_path / "consumed").is_file()
    with pytest.raises(httpx.RequestError), ip.session(actor, credential=key):
        pytest.fail()


def test_reject_forbidden_schedule_and_load():
    data = ip._workout(plan().model_dump())
    out = SimulatedPlanRangeGenerator().generate(type(plan()).model_validate(data))
    result = out.model_dump(include={"days", "summary"})
    ip._validate_plan(result, data)
    day = next(d for d in result["days"] if d["exercises"])
    item = day["exercises"][0]
    item["load"] = "50 kg"
    with pytest.raises(httpx.RequestError):
        ip._validate_plan(result, data)
    item["load"] = None
    data["modelContext"]["preferences"]["preferredDaysPerWeek"] = 4
    with pytest.raises(httpx.RequestError):
        ip._validate_plan(result, data)


def test_d_rejects_c_budget(scoped):
    with (
        pytest.raises(httpx.RequestError),
        ip.session(uuid4(), transport=httpx.MockTransport(handler(scoped)), scope=ip.SCOPE_D),
    ):
        pytest.fail()
    assert not scoped


def test_d_scope_and_per_task_cap(scoped, monkeypatch):
    tasks, cap = ip.bounds(ip.SCOPE_D)
    assert tasks == {"knowledge": 2, "workout": 2} and cap == 16000
    monkeypatch.setattr(settings, "semantic_qa_requests", 4)
    monkeypatch.setattr(settings, "semantic_qa_budget_micros", cap)
    monkeypatch.setattr(settings, "qa_task_limits", tasks)
    t = turn()
    with ip.session(
        t.binding.actorId, transport=httpx.MockTransport(handler(scoped)), scope=ip.SCOPE_D
    ):
        for _ in range(2):
            assert decide(t, [evidence()]).cited_chunk_keys
        with pytest.raises(httpx.RequestError):
            decide(t, [evidence()])
    assert len(scoped) == 2


def test_grants_cannot_cross_scopes(tmp_path, monkeypatch):
    student = uuid4()
    monkeypatch.setattr(ip.time, "time", lambda: 101)
    tasks, cap = ip.bounds(ip.SCOPE_D)
    grant = {
        "scope": ip.SCOPE_D,
        "student": str(student),
        "approved": True,
        "tasks": tasks,
        "model": ip.LUNA,
        "endpoint": ip.ENDPOINT,
        "maxMicros": cap,
        "retries": 0,
        "startUtc": 100,
        "endUtc": 500,
    }
    (tmp_path / "approval.json").write_text(json.dumps(grant))
    path = tmp_path / "internal.db"
    with pytest.raises(httpx.RequestError):
        ip._consume(path, student, ip.SCOPE_C)
    assert not (tmp_path / "consumed").exists()
    assert ip._consume(path, student, ip.SCOPE_D) == 500
