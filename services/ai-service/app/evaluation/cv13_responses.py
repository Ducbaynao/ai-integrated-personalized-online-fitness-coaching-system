"""Single-use CV-13 Responses evaluation. Run only in a clean AI_TEST_MODE process."""

import asyncio
import hashlib
import json
import os
import re
import sqlite3
import time
import uuid
from contextlib import closing
from decimal import Decimal
from pathlib import Path

import httpx

if __name__ == "__main__" and os.environ.get("AI_TEST_MODE") != "true":
    raise SystemExit("Require isolated QA environment")

from app.api.routes.internal_shadow import (
    PROMPT,
    PROMPT_VERSION,
    Analysis,
    ContractError,
    parse_analysis,
    validate,
)
from app.core.model_profiles import PROFILES
from app.core.qa_budget import unique
from app.core.smoke_session import MESSAGES, MODEL, Session

ORIGINAL_MESSAGES = MESSAGES

ROOT = Path(__file__).resolve().parents[2] / "target" / "cv13-luna-first"
BASE = "https://api.openai.com/v1/responses"
COUNT = BASE + "/input_tokens"
CAP = 16384
OUTPUT = 1600
RESERVE = 2439
BUDGET = 10000


def require(condition):
    if not condition:
        raise ValueError("QA gate closed")


def encode(value):
    return json.dumps(value, sort_keys=True, allow_nan=False).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(message):
    require(message in MESSAGES)
    schema = Analysis.model_json_schema()
    require(
        digest(encode(schema)) == "71d98bd3cbd1de05803adaed69098ca67ae195c4e8f0b9c4ce68589c1d2416ca"
    )
    require(PROFILES[MODEL][:2] == (100000, 500000))
    common = {
        "model": MODEL,
        "instructions": PROMPT,
        "input": message,
        "reasoning": {"effort": "none"},
        "text": {
            "format": {"type": "json_schema", "name": "analysis", "strict": True, "schema": schema}
        },
    }
    return encode(common), encode(
        {**common, "max_output_tokens": OUTPUT, "store": False, "service_tier": "default"}
    )


def policy():
    return digest(encode([[digest(b) for b in canonical(m)] for m in MESSAGES]))


class InvalidResponse(ValueError):
    """Only constant, safe diagnostic codes may cross the runner boundary."""


def expect(ok, code):
    if not ok:
        raise InvalidResponse(code)


def decoded(response):
    expect(response.status_code == 200, "http_status")
    expect(len(response.content) <= 65536, "response_size")
    try:
        value = json.loads(response.content, object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise InvalidResponse("response_json") from None
    expect(isinstance(value, dict), "response_shape")
    return value


def analysis(raw, message, meta=None):
    try:
        parsed = parse_analysis(raw)
    except ContractError as exc:
        raise InvalidResponse(str(exc)) from None
    if meta is not None:
        meta.update(
            intent=parsed.intent,
            domain=parsed.domain,
            scope=parsed.scope,
            slot_count=len(parsed.slots),
            missing_count=len(parsed.missingInformation),
            slot_names=[slot.name for slot in parsed.slots[:32]],
            missing_fields=parsed.missingInformation[:24],
            requiresClarification=parsed.requiresClarification,
            negated=parsed.negated,
            correction=parsed.correction,
            slot_clarification_count=sum(slot.requiresClarification for slot in parsed.slots),
        )
    payload = parsed.model_dump()
    # QA contract represents weight as a numeric string. Accept a redundant kg
    # suffix or decimal zeros only when the original text proves the same amount.
    for slot in payload["slots"]:
        if slot["name"] != "equipmentWeight":
            continue
        match = re.fullmatch(
            r"([0-9]{1,5}(?:[.,][0-9]{1,3})?)(?: *kg)?", slot["value"], re.IGNORECASE
        )
        expect(match, "weight_format")
        evidence = slot["evidence"]
        expect(evidence in message, "weight_evidence")
        amounts = list(
            re.finditer(
                r"(?<![\d.,])([0-9]{1,5}(?:[.,][0-9]{1,3})?) *kg\b", evidence, re.IGNORECASE
            )
        )
        if amounts or match[1] != slot["value"]:
            expect(len(amounts) == 1, "weight_unit")
            source = amounts[0][1]
            expect(
                Decimal(source.replace(",", ".")) == Decimal(match[1].replace(",", ".")),
                "weight_mismatch",
            )
            # A substring such as '5kg' inside '15kg' is not independent evidence.
            expect(
                re.search(r"(?<![\d.,])" + re.escape(source) + r" *kg\b", message, re.IGNORECASE),
                "weight_boundary",
            )
            if meta is not None and slot["value"] != source:
                meta["normalization"] = "weight_kg"
            slot["value"] = source
    try:
        return validate(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), message)
    except ContractError as exc:
        raise InvalidResponse(str(exc)) from None


def unpack(data, n, message, meta=None):
    expect(data.get("model") == MODEL, "model_mismatch")
    expect(
        data.get("status") == "completed"
        and not data.get("error")
        and not data.get("incomplete_details"),
        "incomplete",
    )
    expect(data.get("service_tier", "default") == "default", "tier")
    usage = data.get("usage")
    expect(isinstance(usage, dict), "missing_usage")
    x, y = usage.get("input_tokens"), usage.get("output_tokens")
    expect(type(x) is int and 0 < x <= CAP and x == n, "input_count")
    expect(type(y) is int and 0 < y <= OUTPUT, "output_count")
    expect(type(usage.get("total_tokens")) is int and usage["total_tokens"] == x + y, "usage_total")
    cost = (x + 5 * y + 9) // 10
    expect(cost <= RESERVE, "cost")
    if meta is not None:
        meta["usage_usd_nanos"] = (x + 5 * y) * 100
    items = data.get("output")
    expect(
        isinstance(items, list)
        and all(isinstance(i, dict) and i.get("type") in ("message", "reasoning") for i in items),
        "output_type",
    )
    messages = [i for i in items if i["type"] == "message"]
    expect(len(messages) == 1, "message_count")
    msg = messages[0]
    expect(msg.get("role") == "assistant" and msg.get("status") == "completed", "message_status")
    parts = msg.get("content")
    expect(
        isinstance(parts, list) and len(parts) == 1 and isinstance(parts[0], dict), "content_count"
    )
    expect(parts[0].get("type") == "output_text", "content_type")
    result = analysis(parts[0].get("text"), message, meta)
    return result.model_dump_json(), y, cost


def record_stage(db, i, stage, data=None):
    usage = (data or {}).get("usage")

    def count(key):
        value = usage.get(key) if isinstance(usage, dict) else None
        return value if type(value) is int and 0 <= value <= 2147483647 else None

    with db:
        db.execute(
            "update calls set stage=?,reported_input=coalesce(?,reported_input),reported_output=coalesce(?,reported_output),reported_total=coalesce(?,reported_total) where id=?",
            (stage, count("input_tokens"), count("output_tokens"), count("total_tokens"), i),
        )


def diagnostic_stage(code):
    if code.startswith("http_"):
        return "http"
    if code in {"response_json", "analysis_json"}:
        return "json"
    if code in {"analysis_schema", "analysis_unsupported_field"}:
        return "schema"
    if code.startswith(("analysis_", "weight_")):
        return "contract"
    if code in {
        "input_count",
        "output_count",
        "usage_total",
        "missing_usage",
        "cost",
        "token_count",
    }:
        return "usage"
    return "provider"


def store_diagnostic(db, i, metadata, code=None):
    # The remaining fields (request hash, status, usage, ms and reserve) are
    # columns on the same row. Do not serialize exceptions or provider strings.
    with db:
        db.execute(
            "update calls set diagnostic=?,stage=? where id=?",
            (
                encode(
                    {
                        **metadata,
                        "validation_stage": diagnostic_stage(code) if code else "validated",
                        "error_code": code,
                    }
                ).decode(),
                code or "session_check",
                i,
            ),
        )


def provider_metadata(data):
    status = data.get("status")
    return {
        "provider_status": status
        if status in ("completed", "failed", "incomplete", "cancelled", "queued", "in_progress")
        else None,
        "model_matches": data.get("model") == MODEL,
    }


def safe_result(raw, message):
    # Only the three fixed synthetic messages enter this runner. Keep the
    # diagnostic record separate from validated evaluator data.
    fields = json.loads(raw)
    allowed = {
        "WEIGHT_LOSS",
        "HOME",
        "EVENING",
        "BAND",
        "RESISTANCE_BAND",
        "DUMBBELL",
        "DUMBBELLS",
        "WEDNESDAY",
        "THURSDAY",
        "NEXT_WEEK",
        "BUSY",
        "AVAILABLE",
    }
    for slot in fields["slots"]:
        value = slot["value"]
        if not (
            value in allowed
            or value.casefold() in message.casefold()
            or re.fullmatch(r"[0-9]{1,5}(?:[.,:][0-9]{1,3})?", value)
        ):
            return None
    return raw


class Run:
    def __init__(self, root):
        self.run_id = uuid.uuid4().hex
        self.root = root
        self.session = Session(root)
        self.stop = root / "session.db.stop"
        self.approval = root / "approval"
        self.signature = policy()
        self.expires = int(self.approval.read_text().split()[1])
        require(time.time() < self.expires <= time.time() + 900)

    def check(self):
        self.session.check(self.root / "session.db")
        require(
            not self.stop.exists()
            and time.time() < self.expires
            and self.approval.read_text() == f"{self.signature} {self.expires}"
        )

    def reserve(self, db, i, body):
        with self.session.gate(), db:
            self.check()
            calls, spent = db.execute(
                "select count(*),coalesce(sum(reserved),0) from calls"
            ).fetchone()
            amount = RESERVE if i % 2 else 0
            require(
                0 <= i < 6
                and self.signature == policy()
                and calls == i
                and spent + amount <= BUDGET
                and body == canonical(MESSAGES[i // 2])[i % 2]
            )
            if i:
                require(
                    db.execute("select done from calls where id=?", (i - 1,)).fetchone() == (1,)
                )
            db.execute(
                "insert into calls(id,hash,reserved,run_id,case_id,prompt_version,prompt_hash,model) values(?,?,?,?,?,?,?,?)",
                (
                    i,
                    digest(body),
                    amount,
                    self.run_id,
                    ORIGINAL_MESSAGES.index(MESSAGES[i // 2]) + 1,
                    PROMPT_VERSION,
                    digest(PROMPT.encode()),
                    MODEL,
                ),
            )

    async def send(self, client, db, i, body):
        self.reserve(db, i, body)
        started = time.monotonic()

        async def post():
            self.check()
            return await client.post(BASE if i % 2 else COUNT, content=body)

        task = asyncio.create_task(post())
        try:
            async with asyncio.timeout(20):
                while not task.done():
                    await asyncio.wait([task], timeout=0.05)
                    self.check()
                response = task.result()
                self.check()
                with db:
                    db.execute(
                        "update calls set ms=?,status=?,response_hash=? where id=?",
                        (
                            round((time.monotonic() - started) * 1000),
                            response.status_code,
                            digest(response.content),
                            i,
                        ),
                    )
                record_stage(db, i, "decode")
                try:
                    return decoded(response)
                except InvalidResponse as exc:
                    store_diagnostic(db, i, {}, str(exc))
                    raise
        except (httpx.HTTPError, TimeoutError, asyncio.CancelledError) as exc:
            code = (
                "http_cancelled"
                if isinstance(exc, asyncio.CancelledError)
                else "http_timeout"
                if isinstance(exc, (TimeoutError, httpx.TimeoutException))
                else "http_transport"
            )
            store_diagnostic(db, i, {}, code)
            raise
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def execute(self, transport=None):
        if transport is None:
            require(self.root == ROOT and os.environ.get("AI_TEST_MODE") == "true")
            key = os.environ["CV13_QA_KEY"].strip()
            require(bool(key))
            transport = httpx.AsyncHTTPTransport(retries=0, trust_env=False)
        else:
            require(isinstance(transport, httpx.MockTransport) and self.root != ROOT)
            key = "mock"
        try:
            self.check()
            (self.root / "claimed").touch(exist_ok=False)
            with closing(sqlite3.connect(self.session.path.as_uri() + "?mode=rw", uri=True)) as db:
                db.execute(
                    "create table calls(id integer primary key,hash text,reserved integer,done integer default 0,ms integer,status integer,tokens integer,cost integer,result text,stage text default 'reserved',reported_input integer,reported_output integer,reported_total integer, run_id text,case_id integer,prompt_version text,prompt_hash text,model text,response_hash text,diagnostic text)"
                )
                async with httpx.AsyncClient(
                    transport=transport,
                    follow_redirects=False,
                    trust_env=False,
                    headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
                ) as client:
                    for index, message in enumerate(MESSAGES):
                        i = 2 * index
                        common, body = canonical(message)
                        count = await self.send(client, db, i, common)
                        n = count.get("input_tokens")
                        if not (
                            count.get("object") == "response.input_tokens"
                            and type(n) is int
                            and 0 < n <= CAP
                        ):
                            store_diagnostic(db, i, {}, "token_count")
                            raise InvalidResponse("token_count")
                        self.check()
                        with db:
                            db.execute(
                                "update calls set stage='done',done=1,tokens=?,cost=0 where id=?",
                                (n, i),
                            )
                        require(policy() == self.signature and canonical(message) == (common, body))
                        result = await self.send(client, db, i + 1, body)
                        record_stage(db, i + 1, "validate", result)
                        try:
                            meta = provider_metadata(result)
                            raw, y, cost = unpack(result, n, message, meta)
                        except InvalidResponse as exc:
                            store_diagnostic(db, i + 1, meta, str(exc))
                            raise
                        saved = safe_result(raw, message)
                        meta["result_retained"] = saved is not None
                        store_diagnostic(db, i + 1, meta)
                        self.check()
                        with db:
                            db.execute(
                                "update calls set stage='done',done=1,tokens=?,cost=?,result=? where id=?",
                                (y, cost, saved, i + 1),
                            )
        finally:
            self.stop.touch()


def compare(root):
    from app.services.shadow_evaluator import evaluate

    folder = Path(__file__).resolve().parents[4] / "reports/agent-conversation-m4.2c-20261213"
    fixtures = json.loads((folder / "fixtures.json").read_text(encoding="utf8"))
    require(tuple(f["text"] for f in fixtures) == MESSAGES)
    parser = []
    for case in json.loads((folder / "offline-comparison.json").read_text(encoding="utf8"))[
        "cases"
    ]:
        p = case["parser"]["actual"]
        p["slots"] = [{"name": k, "value": v, "negated": neg} for k, v, neg in p["slots"]]
        parser.append(p)
    with closing(sqlite3.connect((root / "session.db").as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute(
            "select result,ms,cost,tokens from calls where done=1 order by id"
        ).fetchall()
    require(len(rows) == 6)
    events = [
        {
            "raw": rows[i][0],
            "ms": rows[i][1],
            "requests": 2,
            "tokens": [rows[i - 1][3], rows[i][3]],
            "usd": rows[i][2] / 1000000,
            "mutation": 0,
        }
        for i in (1, 3, 5)
    ]
    return evaluate(fixtures, parser, events)


def main():
    import sys

    from app.core.smoke_session import initialize

    require(os.environ.get("AI_TEST_MODE") == "true")
    if sys.argv[1:] == ["stop"]:
        with Session(ROOT).gate():
            (ROOT / "session.db.stop").touch()
        return
    if sys.argv[1:] == ["authorize", policy()]:
        ROOT.parent.mkdir(exist_ok=True)
        initialize(ROOT)
        (ROOT / "approval").write_text(f"{policy()} {int(time.time()) + 600}")
        return
    require(sys.argv[1:] == ["run"])
    asyncio.run(Run(ROOT).execute())
    with (ROOT / "comparison.json").open("xb") as file:
        file.write(encode(compare(ROOT)))


if __name__ == "__main__":
    main()
