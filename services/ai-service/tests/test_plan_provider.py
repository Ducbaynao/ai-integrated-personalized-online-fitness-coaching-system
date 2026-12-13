import asyncio
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.qa import plan_provider as p
from app.qa.plan_fake import simulate_plan

DATA = {"days": [0, 2], "options": {"E0": "Squat"}, "minutes": 45}
FOOD = {
    "days": [0],
    "options": dict.fromkeys("abcdef", "dish"),
    "groups": [list("ab"), list("abc"), list("def")],
}


@pytest.fixture
def client(tmp_path):
    return p.Client(tmp_path / "test.db", "local", 18083, limit=1)


@pytest.mark.parametrize(
    "scenario",
    [
        "missing",
        "excluded",
        "unknown",
        "broken",
        "cut",
        "timeout",
        "usage",
        "model",
        "changed",
        "revoke",
        "default",
    ],
)
def test_dispatch(client, monkeypatch, scenario):
    calls = []

    def send(stage, body, deadline, port):
        calls.append(stage)
        if stage == "count":
            return {"input_tokens": 512}
        if scenario == "timeout":
            raise TimeoutError
        data = asyncio.run(simulate_plan(body, scenario))
        if scenario == "usage":
            del data["usage"]
        if scenario == "model":
            data["model"] = "other"
        return data

    monkeypatch.setattr(p, "post", send)
    data = ("meals", FOOD) if scenario == "excluded" else ("workout", DATA)
    n = client.exchange("op", *data, "count", 0)["tokens"]
    again = p.Client(client.ledger.path, "local", 18083)
    if scenario == "revoke":
        client.ledger.seal()
    if scenario == "changed":
        data = ("workout", dict(DATA, minutes=40))
    if scenario == "default":
        assert again.exchange("op", *data, "generation", n)["result"]["days"]
        with pytest.raises(p.Denied):
            again.exchange("another", *data, "count", 0)
    else:
        with pytest.raises((ValueError, KeyError, TimeoutError)):
            again.exchange("op", *data, "generation", n)
    assert calls == (["count"] if scenario in {"changed", "revoke"} else ["count", "generation"])
    with client.ledger.transaction(True) as (db, _, _):
        assert db.execute("select sum(reserved) from calls").fetchone() == (p.RESERVE,)
        assert db.execute("select sealed from session").fetchone() == (1,)


def test_parallel(client):
    def reserve(i):
        try:
            client.ledger.reserve(str(i), p.bodies("workout", DATA)[1], p.time.time() + 5)
            return True
        except p.Denied:
            return False

    with ThreadPoolExecutor(2) as pool:
        assert sum(pool.map(reserve, [1, 2])) == 1


def test_locked(tmp_path):
    with pytest.raises(p.Denied):
        p.Client(tmp_path / "live", "", 18083, mode="LIVE_QA")
    assert not list(tmp_path.iterdir())
