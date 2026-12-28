"""Offline contracts for the opt-in routing evaluation. No HTTP requests or credentials."""

import asyncio
import json
import runpy
from pathlib import Path

import httpx
import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "tools/langgraph_v7_eval.py"
if not SCRIPT.exists():
    pytest.skip("Repository QA tools not installed in this service image", allow_module_level=True)
suite = runpy.run_path(str(SCRIPT))


def test_balanced_unique_inputs_and_live_bound():
    cases = suite["build_cases"]()
    assert len(cases) == len({c.body["message"] for c in cases}) == 500
    select = suite["select_cases"]
    for n in (-1, 0, 11, 500):
        with pytest.raises(ValueError):
            select(cases, live=True, each=n, seed=7)
    chosen = select(cases, live=True, each=2, seed=9)
    assert len(chosen) == 12
    assert chosen == select(cases, live=True, each=2, seed=9)
    assert all(not c.fault for c in chosen)


def test_scorer_rejects_partial_work_unsafe_payload_and_wrong_date():
    cases = suite["build_cases"]()
    compare = suite["compare"]
    edit = next(c for c in cases if len(c.expected.get("operations", [])) == 2)
    assert not compare(edit, edit.expected)
    assert "operations" in compare(
        edit, edit.expected | {"operations": edit.expected["operations"][:1]}
    )
    denied = next(c for c in cases if c.expected["action"] == "BLOCK")
    assert compare(denied, {"action": "BLOCK", "slots": {"preferredDaysPerWeek": 7}})
    turn = next(c for c in cases if "startDate" in c.expected)
    assert "startDate" in compare(turn, turn.expected | {"startDate": "2025-01-01"})


def test_no_labels_sent_and_version_required():
    async def simulate():
        case = suite["build_cases"]()[0]
        for version in ("6", "7"):

            def endpoint(request, version=version):
                assert json.loads(request.content) == case.body
                assert request.url.host == "127.0.0.1"
                return httpx.Response(
                    200, headers={"X-Agent-Version": version, "X-Edit-Model-Calls": "1"}, json={}
                )

            async with httpx.AsyncClient(transport=httpx.MockTransport(endpoint)) as client:
                if version == "6":
                    with pytest.raises(RuntimeError, match="Wrong local server"):
                        await suite["remote"](case, client, "test-only")
                else:
                    _, usage = await suite["remote"](case, client, "test-only")
                    assert usage["calls"] == 1
                    assert usage["inputTokens"] is None

    asyncio.run(simulate())


def test_prices_only_with_known_usage():
    row = {
        "id": "natural-001",
        "ms": 1,
        "errors": [],
        "calls": 1,
        "inputTokens": 200,
        "outputTokens": 50,
    }
    assert suite["summarize"]([row], True, (1, 4))["estimatedUsd"] == 0.0004
    assert suite["summarize"]([row | {"outputTokens": None}], True, (1, 4))["estimatedUsd"] is None
