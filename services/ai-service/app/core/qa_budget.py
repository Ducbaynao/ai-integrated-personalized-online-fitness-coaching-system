"""One persistent, serialized reservation per isolated QA run, shared across workers."""

import hashlib
import json
import sqlite3
from contextlib import closing, nullcontext
from pathlib import Path

import httpx

from app.core import qa_pilot
from app.core.config import settings
from app.core.model_profiles import ENDPOINT, LIMITS, PROFILES, TEXT

_session = None


def bind_smoke(session):
    global _session
    if _session is not None:
        deny()
    _session = session


def unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate field")
    return obj


def deny():
    raise httpx.RequestError("QA outbound denied")


def stop():
    path = Path(settings.semantic_qa_ledger)
    if settings.environment != "qa" or not path.is_absolute():
        deny()
    with _session.gate() if _session else nullcontext():
        if _session:
            path = _session.path
        path.with_name(path.name + ".stop").touch()


def fingerprint():
    c = settings
    values = [
        c.semantic_qa_model,
        c.openai_model,
        c.qa_shadow_model,
        c.plan_range_model,
        c.nutrition_meal_plan_model,
        c.semantic_classifier_provider,
        c.f01_provider,
        c.f02_provider,
        c.plan_range_provider,
        c.nutrition_meal_plan_provider,
        c.qa_task_limits,
        c.semantic_qa_requests,
        c.semantic_qa_budget_micros,
        c.semantic_qa_input_micros_per_million,
        c.semantic_qa_output_micros_per_million,
        c.openai_api_url,
        c.qa_shadow_enabled,
    ]
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def permitted(path):
    return (
        settings.environment == "qa"
        and settings.semantic_qa_approved
        and not settings.qa_stop_outbound
        and path.is_absolute()
        and not path.with_name(path.name + ".stop").exists()
    )


def reserve(task, url, payload):
    with _session.gate() if _session else nullcontext():
        return _reserve(task, url, payload)


def _reserve(task, url, payload, *, pilot=None):
    if pilot is not None:
        qa_pilot.require(isinstance(pilot, qa_pilot.Pilot) and pilot is qa_pilot.current.get() and _session is None)
        pilot.check()
        qa_pilot.require(task in qa_pilot.SCHEMAS and payload.get("model") == qa_pilot.LUNA)
    elif qa_pilot.current.get() is not None:
        deny()
    cfg = settings
    path = Path(cfg.semantic_qa_ledger)
    if _session is not None:
        _session.check(path)
        if (
            task != "shadow"
            or cfg.qa_task_limits != {"shadow": 3}
            or cfg.semantic_qa_requests != 3
            or cfg.semantic_qa_budget_micros != 10000
            or payload.get("model") != "gpt-6-luna"
        ):
            deny()
    limits = cfg.qa_task_limits or {"read": cfg.semantic_qa_requests}
    model = payload.get("model")
    if not (
        permitted(path)
        and task in LIMITS
        and limits.get(task, 0) > 0
        and url == cfg.openai_api_url == ENDPOINT
        and model in PROFILES
        and model == cfg.semantic_qa_model
        and (task == "shadow" or model == TEXT or pilot is not None)
        and not cfg.openai_store
        and not payload.get("store")
        and not payload.get("tools")
        and not payload.get("stream")
        and payload.get("n", 1) == 1
        and cfg.openai_api_key.get_secret_value().strip()
        and cfg.internal_service_key.strip()
        and cfg.internal_service_key != "dev-ai-internal-key-change-me"
    ):
        deny()
    inp, out, _ = LIMITS[task]
    cap = payload.get("max_completion_tokens")
    if (
        type(cap) is not int
        or not 0 < cap <= out
        or len(json.dumps(payload, ensure_ascii=False).encode()) > inp - 1024
    ):
        deny()
    profile = PROFILES[model]
    rates = (cfg.semantic_qa_input_micros_per_million, cfg.semantic_qa_output_micros_per_million)
    if min(rates) <= 0:
        deny()
    # Never underprice an approved model even when configuration is stale.
    price_in = max(rates[0], profile.input_price)
    price_out = max(rates[1], profile.output_price)
    cost = (inp * price_in + cap * price_out + 999999) // 1000000
    signature = fingerprint()
    try:
        with closing(
            sqlite3.connect(
                path.as_uri() + "?mode=rw" if _session or pilot else path,
                uri=bool(_session or pilot), timeout=0
            )
        ) as db:
            db.execute("BEGIN IMMEDIATE")
            if not permitted(path):
                deny()
            db.execute(
                "CREATE TABLE IF NOT EXISTS quota(id INTEGER PRIMARY KEY,calls INTEGER,spent INTEGER,locked INTEGER)"
            )
            db.execute(
                "CREATE TABLE IF NOT EXISTS run_policy(id INTEGER PRIMARY KEY,signature TEXT)"
            )
            db.execute(
                "CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,task TEXT,reserved INTEGER,prompt INTEGER,completion INTEGER,actual INTEGER)"
            )
            db.execute("INSERT OR IGNORE INTO quota VALUES(1,0,0,0)")
            db.execute("INSERT OR IGNORE INTO run_policy VALUES(1,?)", (signature,))
            if db.execute("SELECT signature FROM run_policy").fetchone() != (signature,):
                deny()
            if (
                db.execute("SELECT count(*) FROM attempts WHERE task=?", (task,)).fetchone()[0]
                >= limits[task]
            ):
                deny()
            if not db.execute(
                "UPDATE quota SET calls=calls+1,spent=spent+?,locked=1 WHERE id=1 AND locked=0 AND calls<? AND spent+?<=?",
                (cost, cfg.semantic_qa_requests, cost, cfg.semantic_qa_budget_micros),
            ).rowcount:
                deny()
            number = db.execute(
                "INSERT INTO attempts(task,reserved) VALUES(?,?)", (task, cost)
            ).lastrowid
            db.commit()
    except sqlite3.Error:
        deny()
    return path, signature, number, model, inp, cap, price_in, price_out


def settle(ticket, result):
    path, signature, number, model, inp, cap, pi, po = ticket
    if (
        not permitted(path)
        or fingerprint() != signature
        or not isinstance(result, dict)
        or result.get("model") != model
    ):
        deny()
    usage = result.get("usage")
    if not isinstance(usage, dict):
        deny()
    x, y = usage.get("prompt_tokens"), usage.get("completion_tokens")
    if type(x) is not int or type(y) is not int or not 0 < x <= inp or not 0 < y <= cap:
        deny()
    with closing(sqlite3.connect(path, timeout=0)) as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute(
            "UPDATE attempts SET prompt=?,completion=?,actual=? WHERE id=? AND actual IS NULL",
            (x, y, (x * pi + y * po + 999999) // 1000000, number),
        ).rowcount:
            deny()
        if _session:
            _session.check(path)
        if not permitted(path):
            deny()
        db.execute("UPDATE quota SET locked=0 WHERE id=1")
        db.commit()


def checked(ticket, response):
    if response.status_code != 200:
        deny()
    settle(ticket, json.loads(response.content, object_pairs_hook=unique))
    return response


def post(task, client, url, **kwargs):
    if qa_pilot.current.get() is not None or qa_pilot.synthetic_key():
        deny()
    if settings.environment != "qa":
        return client.post(url, **kwargs)
    ticket = reserve(task, url, kwargs.get("json", {}))
    return checked(ticket, client.post(url, follow_redirects=False, **kwargs))


async def apost(task, client, url, **kwargs):
    if qa_pilot.current.get() is not None or qa_pilot.synthetic_key():
        deny()
    if settings.environment != "qa":
        return await client.post(url, **kwargs)
    ticket = reserve(task, url, kwargs.get("json", {}))
    return checked(ticket, await client.post(url, follow_redirects=False, **kwargs))
