"""Offline admission tests. Use only synthetic credentials and an in-memory transport."""

import asyncio
import json
import sqlite3
from contextlib import closing
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from app.agent.model_adapter import OpenAiAgentModelAdapter
from app.agent.schemas import AgentRunBinding, AgentTurnRequest, ToolObservation
from app.core import qa_budget, qa_pilot
from app.core.config import settings
from app.core.model_profiles import ENDPOINT
from app.schemas.plan_range_generate import PlanRangeGenerateRequest
from app.services.plan_range_generator import OpenAiPlanRangeGenerator

MODEL = "gpt-6-luna"
KEY = "DOC@1#0"


@pytest.fixture
def pilot(tmp_path, monkeypatch):
    for name, value in {
        "environment": "qa",
        "internal_service_key": "offline-local",
        "semantic_qa_approved": True,
        "semantic_qa_model": MODEL,
        "semantic_qa_ledger": str(tmp_path / "mock.db"),
        "semantic_qa_requests": 4,
        "qa_task_limits": {"knowledge": 2, "workout": 2},
        "semantic_qa_input_micros_per_million": 100000,
        "semantic_qa_output_micros_per_million": 500000,
        "semantic_qa_budget_micros": 20000,
        "openai_model": MODEL,
        "plan_range_model": MODEL,
        "openai_api_url": ENDPOINT,
        "openai_api_key": SecretStr("offline-pilot-only"),
    }.items():
        monkeypatch.setattr(settings, name, value)
    return []


def turn():
    actor = uuid4()
    return AgentTurnRequest(
        binding=AgentRunBinding(
            runId=uuid4(),
            correlationId=uuid4(),
            actorId=actor,
            subjectId=actor,
            actorRole="STUDENT",
            coachingMode="SELF_DIRECTED",
            allowedActions=["search_knowledge"],
            allowedSourceIds=["SOURCE"],
        ),
        message="Kỹ thuật squat tại nhà như thế nào?",
    )


def evidence():
    return ToolObservation(
        toolName="search_knowledge",
        status="OK",
        summary="one result",
        sourceRefs=[KEY],
        data={
            "chunks": [
                {
                    "documentCode": "DOC",
                    "version": "1",
                    "sectionIndex": 0,
                    "sourceId": "SOURCE",
                    "rawContent": "Squat QA",
                }
            ]
        },
    )


def workout():
    return PlanRangeGenerateRequest(
        requestedPeriod={
            "startDate": "2026-12-16",
            "endExclusive": "2026-12-23",
            "inclusiveEndDate": "2026-12-22",
            "totalDays": 7,
        },
        modelContext={"preferences": {"preferredDaysPerWeek": 3}},
        candidates=[{"candidateKey": "c1", "exerciseName": "Squat"}],
    )


def response(payload):
    agent = payload["response_format"]["json_schema"]["name"] == "agent_turn_final_response"
    body = (
        {
            "resultType": "INFORMATION",
            "answerBasis": "KNOWLEDGE_CITATIONS",
            "answer": "Squat QA",
            "citedChunkKeys": [KEY],
            "limitations": [],
            "missingData": [],
            "clarificationQuestion": None,
        }
        if agent
        else {
            "summary": "Synthetic",
            "days": [
                {
                    "date": f"2026-12-{i}",
                    "isRestDay": i not in (16, 18, 20),
                    "exercises": [
                        {"sequenceNumber": 1, "candidateKey": "c1", "sets": 3, "count": 8}
                    ]
                    if i in (16, 18, 20)
                    else [],
                }
                for i in range(16, 23)
            ],
        }
    )
    return {
        "model": MODEL,
        "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
        "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(body)}}],
    }


def handler(calls):
    def send(request):
        payload = json.loads(request.content)
        calls.append(payload)
        return httpx.Response(200, json=response(payload))

    return send


def decide(req, obs):
    return asyncio.run(OpenAiAgentModelAdapter().decide_next(req, obs, len(obs) + 1))


def test_no_live_permission_even_with_mock_model_config(pilot):
    with pytest.raises(httpx.RequestError):
        asyncio.run(
            OpenAiAgentModelAdapter(transport=httpx.MockTransport(handler(pilot))).decide_next(
                turn(), [evidence()], 2
            )
        )
    assert OpenAiPlanRangeGenerator(settings).generate(workout()).status == "PROVIDER_ERROR"
    assert not pilot


def test_knowledge_route(pilot):
    with qa_pilot.offline_pilot(httpx.MockTransport(handler(pilot)), ttl=30):
        assert decide(turn(), []).tool_call.toolName == "search_knowledge"
        result = decide(turn(), [evidence()])
    assert result.cited_chunk_keys == [KEY] and result.answer == "Squat QA"
    assert len(pilot) == 1 and "tools" not in pilot[0] and pilot[0]["store"] is False


def test_workout_route(pilot):
    with qa_pilot.offline_pilot(httpx.MockTransport(handler(pilot)), ttl=30):
        result = OpenAiPlanRangeGenerator(settings).generate(workout())
    assert result.status == "GENERATED" and len(result.days) == 7
    assert len(pilot) == 1 and pilot[0]["model"] == MODEL


def session(calls, callback=None, ttl=60):
    return qa_pilot.offline_pilot(httpx.MockTransport(callback or handler(calls)), ttl=ttl)


def state():
    with closing(sqlite3.connect(settings.semantic_qa_ledger)) as db:
        return db.execute("select calls,spent,locked from quota").fetchone()


@pytest.mark.parametrize(
    "name,value",
    [
        ("semantic_qa_approved", False),
        ("qa_stop_outbound", True),
        ("semantic_qa_model", "other"),
        ("plan_range_model", "other"),
        ("openai_model", "other"),
        ("openai_api_key", SecretStr("not-a-pilot")),
        ("openai_store", True),
        ("qa_task_limits", {"shadow": 1}),
        ("semantic_qa_requests", 3),
        ("openai_api_url", "https://example.invalid"),
        ("environment", "dev"),
    ],
)
def test_bound_policy(pilot, monkeypatch, name, value):
    monkeypatch.setattr(settings, name, value)
    with pytest.raises(httpx.RequestError), session(pilot):
        pytest.fail("invalid session")
    assert not pilot


def test_exclusive_pilot(pilot):
    with pytest.raises(httpx.RequestError), qa_pilot.offline_pilot(object(), ttl=1):
        pytest.fail()
    with pytest.raises(httpx.RequestError), session(pilot, ttl=601):
        pytest.fail()
    with session(pilot) as s:
        for method in (qa_budget.post, lambda *args: asyncio.run(qa_budget.apost(*args))):
            with pytest.raises(httpx.RequestError):
                method("knowledge", None, ENDPOINT)
        with pytest.raises(httpx.RequestError), session(pilot):
            pytest.fail()
    assert s.path.with_name(s.path.name + ".stop").exists()
    with pytest.raises(httpx.RequestError), session(pilot):
        pytest.fail()
    assert not pilot


@pytest.mark.parametrize(
    "change",
    ["actorRole", "subjectId", "allowedSourceIds", "allowedActions", "sourceRefs", "toolName"],
)
def test_only_owned_knowledge(pilot, change):
    req = turn()
    obs = evidence()
    if change in ("toolName", "sourceRefs"):
        obs = obs.model_copy(update={change: "read_profile" if change == "toolName" else []})
    else:
        req = req.model_copy(
            update={
                "binding": req.binding.model_copy(
                    update={
                        change: {
                            "actorRole": "TRAINER",
                            "subjectId": uuid4(),
                            "allowedSourceIds": ["OTHER"],
                            "allowedActions": [],
                        }[change]
                    }
                )
            }
        )
    with session(pilot), pytest.raises(httpx.RequestError):
        decide(req, [obs])
    assert not pilot


def test_empty_source_skips_model(pilot):
    with session(pilot):
        assert (
            decide(turn(), [evidence().model_copy(update={"data": {}})]).result_type
            == "INSUFFICIENT_DATA"
        )
    assert not pilot


def test_task_separation_and_limits(pilot):
    with session(pilot) as s:
        decide(turn(), [evidence()])
        body = pilot[0]
        assert set(json.loads(body["messages"][1]["content"])) == {"sources", "question"}
        for task, patch in [
            ("shadow", {}),
            ("workout", {}),
            ("knowledge", {"model": "other"}),
            ("knowledge", {"tools": []}),
            ("knowledge", {"stream": False}),
            ("knowledge", {"store": True}),
            ("knowledge", {"max_completion_tokens": 801}),
            ("knowledge", {"max_completion_tokens": True}),
            (
                "knowledge",
                {"messages": body["messages"] + [{"role": "assistant", "content": "history"}]},
            ),
            (
                "knowledge",
                {"messages": [body["messages"][0], {"role": "user", "content": "x" * 17000}]},
            ),
        ]:
            with pytest.raises(httpx.RequestError):
                s.send(task, ENDPOINT, body | patch, 10, lambda: pytest.fail())
        assert state()[0] == 1
        decide(turn(), [evidence()])
        with pytest.raises(httpx.RequestError):
            decide(turn(), [evidence()])
        assert OpenAiPlanRangeGenerator(settings).generate(workout()).status == "GENERATED"
        assert state()[0] == len(pilot) == 3


def test_no_money(pilot, monkeypatch):
    monkeypatch.setattr(settings, "semantic_qa_budget_micros", 1)
    with session(pilot), pytest.raises(httpx.RequestError):
        decide(turn(), [evidence()])
    assert not pilot


@pytest.mark.parametrize("operation", ["expiry", "stop", "drift"])
def test_recheck_before_dispatch(pilot, monkeypatch, operation):
    with session(pilot) as s:
        if operation == "expiry":
            monkeypatch.setattr(
                qa_pilot, "time", type("Clock", (), {"monotonic": lambda: s.expires})
            )
        elif operation == "stop":
            qa_budget.stop()
        else:
            monkeypatch.setattr(settings, "semantic_qa_requests", 5)
        with pytest.raises(httpx.RequestError):
            decide(turn(), [evidence()])
    assert not pilot


@pytest.mark.parametrize(
    "failure", ["usage", "total", "cap", "model", "stop", "late", "http", "timeout"]
)
def test_uncertain_usage_never_retried(pilot, monkeypatch, failure):
    clock = [10.0]
    monkeypatch.setattr(qa_pilot, "time", type("Clock", (), {"monotonic": lambda: clock[0]}))

    def send(req):
        assert "authorization" not in req.headers
        pilot.append(state())
        x = response(json.loads(req.content))
        if failure == "usage":
            del x["usage"]
        if failure == "total":
            x["usage"]["total_tokens"] = 1
        if failure == "cap":
            x["usage"].update(completion_tokens=2501, total_tokens=2601)
        if failure == "model":
            x["model"] = "other"
        if failure == "stop":
            qa_budget.stop()
        if failure == "late":
            clock[0] += 26
        if failure == "timeout":
            raise httpx.ReadTimeout("mock")
        return httpx.Response(429 if failure == "http" else 200, json=x)

    with session(pilot, send):
        for _ in range(2):
            assert OpenAiPlanRangeGenerator(settings).generate(workout()).status == "PROVIDER_ERROR"
        assert pilot == [state()] and state()[2] == 1 and state()[1] > 0


@pytest.mark.parametrize("bad", ["tool", "citation"])
def test_invalid_output_followup_is_new_reservation(pilot, bad):
    def send(req):
        pilot.append(state())
        x = response(json.loads(req.content))
        if len(pilot) == 1:
            msg = x["choices"][0]["message"]
            if bad == "tool":
                msg["tool_calls"] = [{"name": "save"}]
            else:
                msg["content"] = msg["content"].replace(KEY, "OTHER")
        return httpx.Response(200, json=x)

    with session(pilot, send):
        with pytest.raises(httpx.RequestError):
            decide(turn(), [evidence()])
        assert state()[0] == 1
        assert decide(turn(), [evidence()]).cited_chunk_keys == [KEY]
        assert len(pilot) == 2 and pilot[1][1] == 2 * pilot[0][1] and state()[2] == 0


def test_concurrent_attempts(pilot):
    from concurrent.futures import ThreadPoolExecutor
    from contextvars import copy_context
    from threading import Event

    entered, release = Event(), Event()

    def send(req):
        pilot.append(state())
        entered.set()
        assert release.wait(5)
        return httpx.Response(200, json=response(json.loads(req.content)))

    with session(pilot, send), ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(copy_context().run, decide, turn(), [evidence()])
        try:
            assert entered.wait(5)
            assert OpenAiPlanRangeGenerator(settings).generate(workout()).status == "PROVIDER_ERROR"
        finally:
            release.set()
        assert first.result().cited_chunk_keys == [KEY]
        assert len(pilot) == 1 and state()[2] == 0


def test_replaced_ledger(pilot):
    with session(pilot) as s:
        decide(turn(), [evidence()])
        s.path.rename(s.path.with_suffix(".backup"))
        s.path.touch()
        with pytest.raises(httpx.RequestError):
            decide(turn(), [evidence()])
    assert len(pilot) == 1


def test_sentinel_never_sent_on_context_loss(pilot, monkeypatch):
    monkeypatch.setattr(settings, "environment", "dev")
    with pytest.raises(httpx.RequestError):
        qa_budget.post("workout", None, ENDPOINT)
    with pytest.raises(httpx.RequestError):
        asyncio.run(qa_budget.apost("agent", None, ENDPOINT))


@pytest.fixture
def bounded(pilot, monkeypatch, tmp_path):
    from app.qa import pilot_session

    monkeypatch.setattr(settings, "semantic_qa_input_micros_per_million", 125000)
    monkeypatch.setattr(settings, "openai_max_retries", 0)
    monkeypatch.setattr(settings, "plan_range_max_retries", 0)
    monkeypatch.setattr(settings, "semantic_qa_ledger", str(tmp_path / "pilot.db"))
    monkeypatch.setattr(httpx, "Client", lambda *a, **kw: pytest.fail("unexpected HTTP client"))
    return pilot_session


def fixed_knowledge(bounded, index):
    q = turn().model_copy(update={"message": bounded.QUESTIONS[index]})
    o = evidence()
    o.sourceRefs[:] = [bounded.KEY]
    o.data["chunks"][0].update(
        documentCode="QA-SQUAT-VI-01", version="1.0.0", rawContent=bounded.SOURCE
    )
    return q, [o]


def fixed_workout(frequency):
    req = workout()
    req.candidates[0].candidateKey = "cand-1"
    req.candidates[0].exerciseName = "Goblet Squat"
    req.modelContext.update(
        trainingLocation="HOME",
        unavailableWeekdays=["THURSDAY"],
        extraPrivateField="never-send-this",
        preferences={
            "equipment": ["DUMBBELL"],
            "preferredDaysPerWeek": frequency,
            "preferredSessionMinutes": 45 if frequency == 3 else 77,
            "limitationsStatus": "NONE_REPORTED",
        },
    )
    return req


def test_replay_exact_four_requests(bounded, pilot):
    from app.services.plan_range_generator import SimulatedPlanRangeGenerator

    def accept(req):
        assert "authorization" not in req.headers and b"never-send-this" not in req.content
        assert bounded._digest(req.content) == bounded.PINS[len(pilot)]
        pilot.append(state())
        data = json.loads(req.content)
        x = response(data)
        if len(pilot) <= 2:
            body = json.loads(x["choices"][0]["message"]["content"])
            body.update(citedChunkKeys=[bounded.KEY], answer=bounded.SOURCE)
            if len(pilot) == 2:
                body.update(
                    resultType="INSUFFICIENT_DATA", answerBasis="NONE", answer="", citedChunkKeys=[]
                )
        else:
            r = PlanRangeGenerateRequest.model_validate_json(data["messages"][1]["content"])
            body = (
                SimulatedPlanRangeGenerator()
                .generate(r)
                .model_dump(
                    include={
                        "summary",
                        "days",
                        "reasoning",
                        "usedData",
                        "missingData",
                        "assumptions",
                        "limitations",
                    }
                )
            )
        x["choices"][0]["message"]["content"] = json.dumps(body)
        return httpx.Response(200, json=x)

    with bounded.smoke_session(transport=httpx.MockTransport(accept)):
        for i, expected in enumerate(("INFORMATION", "INSUFFICIENT_DATA")):
            assert decide(*fixed_knowledge(bounded, i)).result_type == expected
        for count in (3, 4):
            r = OpenAiPlanRangeGenerator(settings).generate(fixed_workout(count))
            assert r.status == "GENERATED" and r.providerSource == "SIMULATED"
        assert state() == (4, 15588, 0)
        assert pilot == [(1, 2448, 1), (2, 4896, 1), (3, 10242, 1), (4, 15588, 1)]
        with pytest.raises(httpx.RequestError):
            decide(*fixed_knowledge(bounded, 0))
        assert len(pilot) == 4


def test_no_approval_no_dispatch(bounded, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("test-only-do-not-send"))
    with pytest.raises(httpx.RequestError), bounded.smoke_session():
        pytest.fail()
    assert not (tmp_path / "pilot.db").exists()


@pytest.mark.parametrize(
    "mismatch",
    ["expired", "overlong", "price", "hash", "retry", "host", "model", "tasks", "unapproved"],
)
def test_invalid_grant_never_consumed(bounded, monkeypatch, tmp_path, mismatch):
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("test-only-do-not-send"))
    now = int(bounded.time.time())
    item = {
        "approved": True,
        "model": MODEL,
        "endpoint": ENDPOINT,
        "maxMicros": 20000,
        "startUtc": now,
        "endUtc": now + 300,
        "sha256": list(bounded.PINS),
        "tasks": list(bounded.TASKS),
        "retries": 0,
    }
    item.update(
        {
            "expired": {"startUtc": now - 305, "endUtc": now - 5},
            "overlong": {"endUtc": now + 301},
            "price": {"maxMicros": 20001},
            "hash": {"sha256": ["0" * 64] * 4},
            "retry": {"retries": 1},
            "host": {"endpoint": "https://example.invalid"},
            "model": {"model": "other"},
            "tasks": {"tasks": ["knowledge"]},
            "unapproved": {"approved": False},
        }[mismatch]
    )
    p = tmp_path / "approval.json"
    p.write_text(json.dumps(item))
    with pytest.raises(httpx.RequestError), bounded.smoke_session(approval=p):
        pytest.fail()
    assert not (tmp_path / "consumed").exists()


@pytest.mark.parametrize("change", ["question", "source", "schema", "order", "deadline", "stop"])
def test_denial_precedes_dispatch(bounded, pilot, monkeypatch, change):
    with bounded.smoke_session(transport=httpx.MockTransport(handler(pilot))) as s:
        q, obs = fixed_knowledge(bounded, int(change == "order"))
        if change == "question":
            q = q.model_copy(update={"message": "Different question"})
        if change == "source":
            obs[0].data["chunks"][0]["rawContent"] = "changed"
        if change == "schema":
            from app.agent.model_adapter import AGENT_FINAL_RESPONSE_SCHEMA

            monkeypatch.setitem(AGENT_FINAL_RESPONSE_SCHEMA, "description", "changed")
        if change == "deadline":
            object.__setattr__(s, "until", bounded.time.time() + 1)
        if change == "stop":
            qa_budget.stop()
        with pytest.raises(httpx.RequestError):
            decide(q, obs)
        assert not pilot and s.path.with_name("pilot.db.stop").exists()


def test_bad_content_stops_the_whole_session(bounded, pilot):
    with bounded.smoke_session(transport=httpx.MockTransport(handler(pilot))):
        for _ in range(2):
            with pytest.raises(httpx.RequestError):
                decide(*fixed_knowledge(bounded, 0))
        assert len(pilot) == 1 and state() == (1, 2448, 0)


@pytest.mark.parametrize("status", [200, 302, 429])
def test_one_use_http_contract_with_frozen_expired_fixture(bounded, tmp_path, monkeypatch, status):
    # This fixture expired in 1970. The HTTP client below cannot open a socket.
    import time
    from contextlib import contextmanager
    from types import SimpleNamespace

    clock = SimpleNamespace(time=lambda: 10, monotonic=time.monotonic)
    monkeypatch.setattr(bounded, "time", clock)
    monkeypatch.setattr(settings, "openai_api_key", SecretStr("fixture-only"))
    path = tmp_path / "approval.json"
    path.write_text(
        json.dumps(
            {
                "approved": True,
                "model": MODEL,
                "endpoint": ENDPOINT,
                "maxMicros": 20000,
                "startUtc": 1,
                "endUtc": 301,
                "sha256": list(bounded.PINS),
                "tasks": list(bounded.TASKS),
                "retries": 0,
            }
        )
    )
    sent = []

    class Stub:
        @contextmanager
        def stream(self, method, url, *, headers, content, timeout):
            assert method == "POST" and url == ENDPOINT and 0 < timeout <= 22
            assert headers["Authorization"] == "Bearer fixture-only"
            assert bounded._digest(content) == bounded.PINS[0]
            sent.append(state())
            out = response(json.loads(content))
            msg = out["choices"][0]["message"]
            msg["content"] = msg["content"].replace(KEY, bounded.KEY).replace("Squat QA", "SQ-01")
            yield httpx.Response(status, json=out)

    @contextmanager
    def client(*, trust_env, follow_redirects):
        assert not trust_env and not follow_redirects
        yield Stub()

    monkeypatch.setattr(httpx, "Client", client)
    with bounded.smoke_session(approval=path):
        if status == 200:
            assert decide(*fixed_knowledge(bounded, 0)).answer == "SQ-01"
        else:
            for _ in range(2):
                with pytest.raises(httpx.RequestError):
                    decide(*fixed_knowledge(bounded, 0))
    assert sent == [(1, 2448, 1)]
    assert (tmp_path / "consumed").exists()
    with pytest.raises(httpx.RequestError), bounded.smoke_session(approval=path):
        pytest.fail()
