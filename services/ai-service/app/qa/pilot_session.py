"""Single-use Luna smoke test. Operator-only entry point, never activated by server settings."""

import hashlib
import json
import sqlite3
import time
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

import httpx

from app.core import qa_budget
from app.core.config import settings
from app.core.model_profiles import ENDPOINT, LIMITS
from app.core.qa_pilot import LUNA, Pilot, current, require, synthetic_key

TASKS = ("knowledge", "knowledge", "workout", "workout")
CEILING = 20_000
INPUT_RATE = 125_000
OUTPUT_RATE = 500_000
QUESTIONS = ("Mã bài squat trong tài liệu là gì?", "Tôi nên nghỉ bao lâu giữa các hiệp?")
SOURCE = "Tài liệu thử nghiệm. Mã bài squat là SQ-01."
KEY = "QA-SQUAT-VI-01@1.0.0#0"
# Exact bodies reviewed on the synthetic Spring -> FastAPI path.
PINS = (
    "b2e15f7f01085a0d9703245213964875069f290ec4785489dd2a17e33908131b",
    "e5a4e6eaf39a29182ae3330cede9b8550fca2d659eaace8350ab1802fcd73165",
    "7cefa5c566edc31f9952f3774325b24f3015090563db844d8510b91062acc492",
    "1de2532958f33d48f79faf105ac544e12582a8889b9dd5ecf7b40fd1203bf2d1",
)
_GATE = Lock()


def _digest(data):
    return hashlib.sha256(data).hexdigest()


def _project(index, body):
    """Reconstruct the user part from constants, never pass the Spring envelope through."""
    data = json.loads(body["messages"][1]["content"], object_pairs_hook=qa_budget.unique)
    if index < 2:
        fixed = {"question": QUESTIONS[index], "sources": [{"citationKey": KEY, "excerpt": SOURCE}]}
        require(data == fixed)
        return fixed
    ctx = data["modelContext"]
    pref = ctx["preferences"]
    frequency, minutes = ((3, 45), (4, 77))[index - 2]
    require(
        not data.get("imageConstraints")
        and ctx.get("trainingLocation") == "HOME"
        and pref.get("preferredDaysPerWeek") == frequency
        and pref.get("preferredSessionMinutes") == minutes
        and pref.get("equipment") == ["DUMBBELL"]
        and pref.get("limitationsStatus") == "NONE_REPORTED"
        and not pref.get("limitations")
        and ctx.get("unavailableWeekdays") == ["THURSDAY"]
        and [(c["candidateKey"], c["exerciseName"]) for c in data["candidates"]]
        == [("cand-1", "Goblet Squat")]
    )
    period = {
        "startDate": "2026-12-16",
        "endExclusive": "2026-12-23",
        "inclusiveEndDate": "2026-12-22",
        "totalDays": 7,
    }
    require(data["requestedPeriod"] == period)
    return {
        "requestedPeriod": period,
        "modelContext": {
            "trainingLocation": "HOME",
            "unavailableWeekdays": ["THURSDAY"],
            "preferences": {
                "preferredDaysPerWeek": frequency,
                "preferredSessionMinutes": minutes,
                "equipment": ["DUMBBELL"],
                "limitations": [],
                "limitationsStatus": "NONE_REPORTED",
            },
        },
        "candidates": [
            {
                "candidateKey": "cand-1",
                "exerciseName": "Goblet Squat",
                "requiredEquipment": ["DUMBBELL"],
            }
        ],
    }


def _validate(index, response):
    msg = response.json()["choices"][0]["message"]
    result = json.loads(msg["content"], object_pairs_hook=qa_budget.unique)
    if index < 2:
        from app.agent.model_adapter import AgentFinalOutput

        value = AgentFinalOutput.model_validate(result)
        if index == 0:
            require(
                value.resultType == "INFORMATION"
                and value.answerBasis == "KNOWLEDGE_CITATIONS"
                and value.citedChunkKeys == [KEY]
                and "SQ-01" in (value.answer or "")
            )
        else:
            require(
                value.resultType == "INSUFFICIENT_DATA"
                and not value.citedChunkKeys
                and value.answerBasis == "NONE"
            )
        return
    from app.schemas.plan_range_generate import OpenAiPlanRangeRawOutput

    days = OpenAiPlanRangeRawOutput.model_validate(result).days
    require(sorted(d.date for d in days) == [f"2026-12-{i}" for i in range(16, 23)])
    require(sum(not d.isRestDay for d in days) == index + 1)
    for d in days:
        require(d.isRestDay == (not d.exercises) and (d.date != "2026-12-17" or d.isRestDay))
        require(
            all(
                e.candidateKey == "cand-1" and not e.customDisplayName and e.load is None and e.time
                for e in d.exercises
            )
        )


@dataclass(frozen=True)
class _Smoke(Pilot):
    hashes: tuple[str, ...]
    until: float

    def check_transport(self):
        require(
            (self.simulated and type(self.transport) is httpx.MockTransport and synthetic_key())
            or (
                not self.simulated
                and not synthetic_key()
                and settings.openai_api_key.get_secret_value().strip()
                and len(self.hashes) == 4
            )
        )
        require(
            time.time() < self.until
            and settings.semantic_qa_budget_micros == CEILING
            and settings.semantic_qa_requests == 4
            and settings.qa_task_limits == {"knowledge": 2, "workout": 2}
            and settings.semantic_qa_input_micros_per_million == INPUT_RATE
            and settings.semantic_qa_output_micros_per_million == OUTPUT_RATE
            and not settings.qa_shadow_enabled
            and settings.openai_max_retries == settings.plan_range_max_retries == 0
        )

    def send(self, task, url, payload, remaining, on_dispatch):
        require(_GATE.acquire(blocking=False))
        try:
            self.check()
            with closing(sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True)) as db:
                index = db.execute("SELECT count(*) FROM sent").fetchone()[0]
            require(index < 4 and task == TASKS[index] and url == ENDPOINT and remaining > 0)
            require(payload["max_completion_tokens"] == LIMITS[task][1])
            timeout = min(remaining, LIMITS[task][2])
            deadline = time.monotonic() + timeout
            require(deadline < self.expires and time.time() + timeout < self.until)
            projected = _project(index, payload)
            messages = [
                payload["messages"][0],
                {"role": "user", "content": json.dumps(projected, ensure_ascii=False)},
            ]
            req, ticket = self.prepare(task, url, payload | {"messages": messages})
            body = json.loads(req.content) | {"reasoning_effort": "none", "service_tier": "default"}
            raw = json.dumps(
                body, ensure_ascii=False, separators=(",", ":"), sort_keys=True, allow_nan=False
            ).encode()
            digest = _digest(raw)
            require(
                len(raw) <= LIMITS[task][0] - 1024
                and self.hashes == PINS
                and self.hashes[index] == digest
            )
            with closing(sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True)) as db:
                db.execute("INSERT INTO sent VALUES(?,?,?)", (index, task, digest))
                db.commit()
            self.check()
            require(time.monotonic() < deadline)
            if self.simulated:
                on_dispatch()
                response = self.transport.handle_request(
                    httpx.Request("POST", ENDPOINT, content=raw)
                )
            else:
                # No proxy, redirects or HTTP retries. No credentials on the mock path.
                with httpx.Client(trust_env=False, follow_redirects=False) as client:
                    self.check()
                    left = deadline - time.monotonic()
                    require(left > 0)
                    headers = {
                        "Content-Type": "application/json",
                        "Authorization": "Bearer " + settings.openai_api_key.get_secret_value(),
                    }
                    on_dispatch()
                    with client.stream(
                        "POST", ENDPOINT, headers=headers, content=raw, timeout=left
                    ) as stream:
                        require(stream.status_code == 200)
                        data = bytearray()
                        for chunk in stream.iter_bytes():
                            self.check()
                            require(
                                time.monotonic() < deadline and len(data) + len(chunk) <= 262144
                            )
                            data.extend(chunk)
                        response = httpx.Response(200, content=bytes(data))
            self.finish(ticket, response, deadline)
            _validate(index, response)
            return response
        except Exception:
            self.path.with_name(self.path.name + ".stop").touch()
            raise
        finally:
            _GATE.release()


@contextmanager
def smoke_session(*, transport=None, approval: Path | None = None):
    """Dry run with an injected mock, or consume one owner approval bound to exact requests."""
    path = Path(settings.semantic_qa_ledger)
    require(
        current.get() is None
        and qa_budget._session is None
        and qa_budget.permitted(path)
        and not path.exists()
        and path.parent.resolve() == path.parent
    )
    hashes = PINS
    until = time.time() + 300
    if transport is not None:
        require(type(transport) is httpx.MockTransport and synthetic_key() and approval is None)
    else:
        require(
            approval is not None
            and approval.is_absolute()
            and not approval.is_symlink()
            and approval.parent == path.parent
            and approval.name == "approval.json"
            and path.name == "pilot.db"
        )
        require(approval.is_file() and approval.stat().st_size < 4096 and not synthetic_key())
        data = approval.read_bytes()
        grant = json.loads(data, object_pairs_hook=qa_budget.unique)
        require(
            isinstance(grant, dict)
            and {"startUtc", "endUtc", "sha256"} <= grant.keys()
            and isinstance(grant["sha256"], list)
        )
        issued, until = grant["startUtc"], grant["endUtc"]
        hashes = tuple(grant["sha256"])
        require(
            type(issued) is int
            and type(until) is int
            and issued <= time.time() < until <= issued + 300
            and hashes == PINS
            and all(isinstance(h, str) and len(h) == 64 for h in hashes)
            and grant
            == {
                "approved": True,
                "model": LUNA,
                "endpoint": ENDPOINT,
                "maxMicros": CEILING,
                "startUtc": issued,
                "endUtc": until,
                "sha256": list(hashes),
                "tasks": list(TASKS),
                "retries": 0,
            }
            and grant["approved"] is True
        )
        with (path.parent / "consumed").open("xb") as marker:
            marker.write(_digest(data).encode())
    path.touch(exist_ok=False)
    pilot = _Smoke(
        transport,
        path,
        path.stat(),
        qa_budget.fingerprint(),
        time.monotonic() + min(300, until - time.time()),
        hashes,
        until,
    )
    token = current.set(pilot)
    try:
        pilot.check()
        with closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True)) as db:
            db.execute("CREATE TABLE sent(idx INTEGER PRIMARY KEY,task TEXT,digest TEXT)")
        yield pilot
    finally:
        current.reset(token)
        path.with_name(path.name + ".stop").touch()
