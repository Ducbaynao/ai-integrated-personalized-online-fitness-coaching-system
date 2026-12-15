"""Operator-only internal Pilot. No HTTP API issues grants or selects provider keys."""

import hashlib
import json
import math
import re
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from threading import Lock
from uuid import UUID

import httpx
from pydantic import SecretStr

from app.core import qa_budget
from app.core.config import settings
from app.core.model_profiles import ENDPOINT, LIMITS
from app.core.qa_pilot import LUNA, Pilot, current, require, synthetic_key
from app.schemas.plan_range_generate import OpenAiPlanRangeRawOutput, PlanRangeGenerateRequest

TASKS = {"knowledge": 6, "workout": 6}
MAX_MICROS = 50_000
TTL = 1800
SCOPE_C = "M4.5C-internal"
SCOPE_D = "M4.5D-internal"


def bounds(scope):
    require(scope in (SCOPE_C, SCOPE_D))
    if scope == SCOPE_D:
        return {"knowledge": 2, "workout": 2}, 16_000
    return TASKS, MAX_MICROS


_WEEK = {"MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"}
_GATE = Lock()


def _workout(data):
    """Only catalog references and explicit schedule choices may leave the service."""
    req = PlanRangeGenerateRequest.model_validate(data)
    period = req.requestedPeriod
    start = date.fromisoformat(period.startDate)
    require(
        period.totalDays == 7
        and start + timedelta(days=7) == date.fromisoformat(period.endExclusive)
        and start + timedelta(days=6) == date.fromisoformat(period.inclusiveEndDate)
        and not req.imageConstraints
        and len(req.candidates) >= 2
    )
    ctx = req.modelContext
    pref = ctx["preferences"]
    freq, minutes = pref["preferredDaysPerWeek"], pref["preferredSessionMinutes"]
    require(
        ctx.get("coachingMode") == "SELF_DIRECTED"
        and pref.get("limitationsStatus") == "NONE_REPORTED"
        and not pref.get("limitations")
        and type(freq) is int
        and 1 <= freq <= 7
        and type(minutes) is int
        and 10 <= minutes <= 180
    )
    location = ctx.get("trainingLocation") or pref.get("trainingLocation")
    require(location in ("HOME", "GYM", "OUTDOOR", "OUTDOORS"))
    equipment = pref["equipment"]
    require(
        isinstance(equipment, list) and all(re.fullmatch("[A-Z0-9_]{1,48}", e) for e in equipment)
    )
    clean = {
        "trainingLocation": location,
        "preferences": {
            "preferredDaysPerWeek": freq,
            "preferredSessionMinutes": minutes,
            "equipment": equipment,
            "limitations": [],
            "limitationsStatus": "NONE_REPORTED",
        },
    }
    for key in ("preferredWeekdays", "unavailableWeekdays"):
        days = ctx.get(key) or []
        require(isinstance(days, list) and set(days) <= _WEEK)
        clean[key] = days
    require(freq <= 7 - len(set(clean["unavailableWeekdays"])))
    if ctx.get("preferredTime"):
        require(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", ctx["preferredTime"]))
        clean["preferredTime"] = ctx["preferredTime"]
    candidates = []
    for item in req.candidates:
        require(re.fullmatch(r"cand-[0-9]+", item.candidateKey))
        candidates.append(
            item.model_dump(
                include={
                    "candidateKey",
                    "exerciseName",
                    "variationName",
                    "difficulty",
                    "requiredEquipment",
                    "muscleGroups",
                    "movementPattern",
                },
                exclude_none=True,
            )
        )
    require(len({c["candidateKey"] for c in candidates}) == len(candidates))
    return {"requestedPeriod": period.model_dump(), "modelContext": clean, "candidates": candidates}


def _validate_plan(result, data):
    days = OpenAiPlanRangeRawOutput.model_validate(result).days
    start = date.fromisoformat(data["requestedPeriod"]["startDate"])
    ctx = data["modelContext"]
    keys = {c["candidateKey"] for c in data["candidates"]}
    require(
        sorted(d.date for d in days) == [(start + timedelta(days=i)).isoformat() for i in range(7)]
    )
    require(sum(not d.isRestDay for d in days) == ctx["preferences"]["preferredDaysPerWeek"])
    for day in days:
        require(day.isRestDay == (not day.exercises))
        if not day.isRestDay:
            weekday = date.fromisoformat(day.date).weekday()
            require(
                ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")[
                    weekday
                ]
                not in ctx["unavailableWeekdays"]
            )
        for exercise in day.exercises:
            require(
                exercise.candidateKey in keys
                and not exercise.customDisplayName
                and exercise.load is None
                and exercise.time
            )


@dataclass(frozen=True)
class InternalPilot(Pilot):
    student: UUID
    until: int
    credential: SecretStr | None = field(repr=False)

    scope: str = SCOPE_C

    def check_transport(self):
        tasks, maximum = bounds(self.scope)
        require(
            synthetic_key()
            and settings.backend_base_url == "http://127.0.0.1:18841"
            and settings.semantic_qa_requests == sum(tasks.values())
            and settings.semantic_qa_budget_micros == maximum
            and settings.qa_task_limits == tasks
            and settings.semantic_qa_input_micros_per_million == 125_000
            and settings.semantic_qa_output_micros_per_million == 500_000
            and settings.plan_range_max_retries == settings.openai_max_retries == 0
            and settings.semantic_classifier_provider == "disabled"
            and not settings.ai_exercise_image_enabled
            and not settings.rag_rerank_enabled
            and not settings.qa_shadow_enabled
            and time.time() < self.until
        )
        require(
            (
                self.simulated
                and type(self.transport) is httpx.MockTransport
                and self.credential is None
            )
            or (
                not self.simulated
                and self.credential
                and self.credential.get_secret_value().strip()
            )
        )

    def send(self, task, url, payload, remaining, on_dispatch):
        require(_GATE.acquire(blocking=False))
        try:
            self.check()
            require(task in TASKS and math.isfinite(remaining) and remaining > 0)
            timeout = min(remaining, LIMITS[task][2])
            deadline = time.monotonic() + timeout
            require(deadline < self.expires and time.time() + timeout < self.until)
            messages = payload["messages"]
            data = json.loads(messages[1]["content"], object_pairs_hook=qa_budget.unique)
            system = messages[0]["content"]
            if task == "workout":
                data = _workout(data)
                system += (
                    " Output Vietnamese. Use only candidateKey values provided. Set load and "
                    "customDisplayName to null. Match frequency exactly. Exclude unavailableWeekdays."
                )
            else:
                require(set(data) == {"question", "sources"} and 1 <= len(data["sources"]) <= 5)
                for source in data["sources"]:
                    require(set(source) == {"citationKey", "excerpt"})
                    if not self.simulated:
                        require(not source["citationKey"].upper().startswith(("QA-", "SYNTH_")))
            messages = [
                {"role": "system", "content": system},
                {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
            ]
            body = payload | {"messages": messages}
            raw = json.dumps(
                body | {"service_tier": "default", "reasoning_effort": "none"},
                ensure_ascii=False,
                allow_nan=False,
            ).encode()
            require(len(raw) <= LIMITS[task][0] - 1024)
            _, ticket = self.prepare(task, url, body)
            try:
                response = self._post(raw, deadline, on_dispatch)
                self.finish(ticket, response, deadline)
            except Exception:
                self.path.with_suffix(".db.stop").touch()
                raise
            if task == "workout":
                _validate_plan(
                    json.loads(response.json()["choices"][0]["message"]["content"]), data
                )
            return response
        finally:
            _GATE.release()

    def _post(self, raw, deadline, on_dispatch):
        self.check()
        require(time.monotonic() < deadline)
        if self.simulated:
            on_dispatch()
            return self.transport.handle_request(httpx.Request("POST", ENDPOINT, content=raw))
        headers = {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + self.credential.get_secret_value(),
        }
        with httpx.Client(trust_env=False, follow_redirects=False) as client:
            self.check()
            left = deadline - time.monotonic()
            require(left > 0)
            on_dispatch()
            with client.stream(
                "POST", ENDPOINT, headers=headers, content=raw, timeout=left
            ) as stream:
                require(stream.status_code == 200)
                buf = bytearray()
                for part in stream.iter_bytes():
                    self.check()
                    require(time.monotonic() < deadline and len(buf) + len(part) <= 262144)
                    buf.extend(part)
                return httpx.Response(200, content=bytes(buf))


def _consume(path, student, scope=SCOPE_C):
    tasks, maximum = bounds(scope)
    grant = path.with_name("approval.json")
    require(grant.is_file() and not grant.is_symlink() and grant.stat().st_size < 4096)
    raw = grant.read_bytes()
    cfg = json.loads(raw, object_pairs_hook=qa_budget.unique)
    require(isinstance(cfg, dict))
    start, end = cfg.get("startUtc"), cfg.get("endUtc")
    require(type(start) is int and type(end) is int and start <= time.time() < end <= start + TTL)
    require(
        cfg
        == {
            "scope": scope,
            "student": str(student),
            "approved": True,
            "tasks": tasks,
            "model": LUNA,
            "endpoint": ENDPOINT,
            "maxMicros": maximum,
            "retries": 0,
            "startUtc": start,
            "endUtc": end,
        }
        and cfg["approved"] is True
    )
    with path.with_name("consumed").open("xb") as marker:
        marker.write(hashlib.sha256(raw).hexdigest().encode())
    return end


@contextmanager
def session(student: UUID, *, transport=None, credential=None, scope=SCOPE_C):
    """A fresh, single-process ledger, shared by all turns for one approved student."""
    path = Path(settings.semantic_qa_ledger)
    require(isinstance(student, UUID) and current.get() is None and qa_budget._session is None)
    require(qa_budget.permitted(path) and path.resolve() == path and not path.exists())
    require(path.name == "internal.db" and not path.with_name("consumed").exists())
    if transport is None:
        require(isinstance(credential, SecretStr) and credential.get_secret_value().strip())
        until = _consume(path, student, scope)
    else:
        require(type(transport) is httpx.MockTransport and credential is None)
        until = int(time.time()) + TTL
    path.touch(exist_ok=False)
    pilot = InternalPilot(
        transport,
        path,
        path.stat(),
        qa_budget.fingerprint(),
        time.monotonic() + until - time.time(),
        student,
        until,
        credential,
        scope,
    )
    token = current.set(pilot)
    try:
        pilot.check()
        yield pilot
    finally:
        current.reset(token)
        path.with_suffix(".db.stop").touch()
