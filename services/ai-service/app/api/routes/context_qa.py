"""Synthetic-only interpretation. Not mounted by the deployed application."""

import asyncio
import re
from datetime import date
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, field_validator

from app.api.routes.internal_shadow import Scope, Strict
from app.core.config import settings
from app.core.security import verify_internal_service_key
from app.rules.conversation import extract, fold
from app.rules.semantic_validation import validate_fields

router = APIRouter(
    prefix="/internal/v1/workflows/intent", dependencies=[Depends(verify_internal_service_key)]
)
Version = Literal["cv13-context-qa1"]
Domain = Literal["WORKOUT", "MEALS", "BOTH", "UNKNOWN", "KNOWLEDGE"]
Key = Literal[
    "date",
    "time",
    "minutes",
    "goal",
    "location",
    "session",
    "day",
    "days",
    "frequency",
    "start",
    "window",
    "equipment",
    "count",
    "kg",
    "meal",
    "food",
    "grams",
    "diet",
    "return",
    "avoid",
    "intensity",
    "allergy",
    "exercise",
    "sets",
    "weekday",
    "free",
    "busy",
    "rest",
    "breakMonths",
    "concept",
    "available",
    "afterWork",
    "overtime",
    "scope",
    "activity",
]
Atom = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_:./-]+$")]
Values = dict[Key, Annotated[list[Atom], Field(max_length=16)]]


class Snapshot(Strict):
    version: Version
    message: str = Field(min_length=1, max_length=600)
    language: Literal["vi"]
    today: str
    timezone: str = Field(max_length=64)
    domain: Domain
    pending: bool
    waiting: Atom | None
    confirmed: Values
    temporary: Values
    target: Scope
    scope: Scope
    drafts: Literal["NONE", "ONE", "MANY"]
    reference: Literal["SELECTED", "NONE", "UNRESOLVED"]

    @field_validator("today")
    @classmethod
    def calendar(cls, v):
        date.fromisoformat(v)
        return v

    @field_validator("timezone")
    @classmethod
    def zone(cls, v):
        try:
            ZoneInfo(v)
        except ZoneInfoNotFoundError:
            raise ValueError("timezone") from None
        return v


class Fact(Strict):
    name: Key
    value: Atom
    evidence: str = Field(min_length=1, max_length=300)
    source: Literal["DIRECT", "NORMALIZED", "DERIVED"]
    confidence: float = Field(ge=0, le=1)
    negative: bool
    corrected: bool


class Result(Strict):
    version: Version
    intent: Literal[
        "CREATE", "UPDATE", "READ", "RESUME", "AVAILABILITY", "CANCEL", "PAUSE", "LOG", "INFORM"
    ]
    domain: Domain
    operation: Atom
    target: Scope
    reference: str = Field(max_length=80)
    scope: Scope
    facts: list[Fact] = Field(max_length=64)
    constraints: list[Key]
    preserved: list[Atom]
    changes: list[str] = Field(max_length=16)
    conflicts: list[Key]
    missing: list[Atom]
    clarify: bool


def rules(q):
    f = extract(q.message)
    s = fold(q.message)
    # Resolve local ellipsis before validation, never broaden a pending edit.
    if (
        q.scope in {"DISH", "MEAL", "EXERCISE", "SESSION", "DAY"}
        and f.intent == "UPDATE"
        and f.scope == "PLAN"
        and re.search(r"\b(no|ngay do|doi thanh|so hiep|gio do)\b", s)
    ):
        f.scope = q.scope
    facts = {}

    def add(k, v, e, negative=False):
        source = "DIRECT" if v in e else "DERIVED" if k == "days" else "NORMALIZED"
        facts[k, v, negative] = Fact(
            name=k,
            value=v,
            evidence=e,
            source=source,
            negative=negative,
            corrected=f.correction,
            confidence=1.0,
        )

    for k, v in f.slots.items():
        if k == "start" and f.intent == "AVAILABILITY":
            continue
        add(k, v, f.evidence[k])
    for k, v in sorted(f.negative):
        add(k, v, s[:300], True)
    for day, status in f.calendar.items():
        add(status, day, s[:300])
    for m in re.finditer(r"\b(\d{1,3}) *phut\b", s):
        add("minutes", m[1], m[0])
    for part in re.split(r"[,;.]|\b(?:nhung|ma)\b", s):
        for phrase, k, v in [
            ("ghe tap", "equipment", "BENCH"),
            ("dau phong", "allergy", "PEANUT"),
            ("trung", "allergy", "EGG"),
            ("sua", "allergy", "MILK"),
            ("chay", "avoid", "RUN"),
            ("nhay", "avoid", "JUMP"),
            ("buoi sang", "window", "MORNING"),
            ("buoi toi", "window", "EVENING"),
        ]:
            if k == "allergy" and "di ung" not in part:
                continue
            if k == "avoid" and "tranh" not in part:
                continue
            if re.search(r"\b" + phrase + r"\b", part):
                add(
                    k,
                    v,
                    part.strip(),
                    bool(re.search(r"\b(khong|ko|dung)\b", part.split(phrase)[0])),
                )
        for segment in re.split(r"\b(?:va|roi|sang|sau do)\b", part):
            local = extract(segment)
            for k in ("weekday", "equipment", "rest", "food", "time", "meal"):
                if (
                    k in local.slots
                    and not re.search(r"\b(giu|khong|dung|tranh|nghi|ko|di ung)\b", part)
                    and not (k == "weekday" and f.calendar)
                    and (k != "meal" or local.slots[k] != "BREAKFAST")
                ):
                    add(k, local.slots[k], local.evidence[k])
        for m in re.finditer(
            r"\b(?:nghi|tap) ((?:thu (?:hai|ba|tu|nam|sau|bay)|chu nhat)(?: va (?:thu (?:hai|ba|tu|nam|sau|bay)|chu nhat))*)",
            part,
        ):
            for day in m[1].split(" va "):
                add(
                    "rest" if m[0].startswith("nghi") else "weekday",
                    extract(day).slots["weekday"],
                    day,
                )
    changes = [
        v.strip()
        for v in re.split(r"[,;]|\b(?:va|roi)\b", s)
        if re.search(r"\b(doi|chuyen|giam|sua|thay|bo)\b", v)
        and not re.search(r"\b(khong|dung|giu)\b", v)
    ]
    missing = [] if f.missing == "-" else [f.missing]
    if len(changes) > 1:
        missing.append("multiple")
    if f.intent == "UPDATE" and q.reference != "SELECTED":
        missing.append("target")
    return Result(
        version=q.version,
        intent=f.intent,
        domain=f.domain,
        operation=f.operation,
        target=f.scope,
        scope=f.scope,
        reference=f.reference,
        facts=list(facts.values()),
        preserved=sorted(f.preserve),
        changes=changes,
        constraints=sorted(
            {x.name for x in facts.values() if x.name in ("avoid", "rest", "allergy", "diet")}
        ),
        conflicts=[],
        missing=missing,
        clarify=bool(missing),
    )


async def fake(snapshot):
    return rules(snapshot).model_dump()


def checked(raw, q):
    return validate_fields(Result.model_validate(raw), q)


@router.post("/interpret/context", response_model=Result)
async def interpret(q: Snapshot, request: Request):
    provider = getattr(request.app.state, "synthetic_context", None)
    if settings.environment != "qa" or provider is None:
        raise HTTPException(503)
    try:
        async with asyncio.timeout(2):
            return checked(await provider(q), q)
    except (TimeoutError, ValueError, TypeError, KeyError, RecursionError):
        raise HTTPException(503, "Unavailable") from None
