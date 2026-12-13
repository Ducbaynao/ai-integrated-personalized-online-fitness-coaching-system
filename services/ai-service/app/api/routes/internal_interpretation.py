"""Versioned QA proposal boundary. No provider credentials, tools, IDs or workflow access."""

import asyncio
import json
import re
import unicodedata
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field

from app.api.routes.internal_shadow import PROMPT, Analysis, Strict, validate
from app.core.config import settings
from app.core.qa_budget import unique
from app.core.security import verify_internal_service_key

router = APIRouter(
    prefix="/internal/v1/workflows/intent", dependencies=[Depends(verify_internal_service_key)]
)
VERSION = "cv13-v3"
INSTRUCTIONS = (
    PROMPT
    + """
Use weekday for calendar days, dayOrdinal for a plan day and sessionOrdinal for a workout index.
Keep each weekday, relativeWeek (null if unclear), availability status and exact evidence together.
Use null for planWeekOrdinal unless an indexed week of a plan is explicit.
explicitAction requires a user instruction, not a mere statement of availability.
Turn negated means at least one applicable negation including rejected or absent slot values.
Use only supplied context. Return no identifiers or commands.
"""
)


class Interpretation(Strict):
    version: Literal["cv13-v3"]
    message: str = Field(min_length=1, max_length=600)
    pending: bool
    domain: Literal["WORKOUT", "MEALS", "BOTH", "UNKNOWN"]


class Window(Strict):
    weekday: Literal["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
    relativeWeek: Literal[-1, 0, 1] | None
    status: Literal["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]
    evidence: str


class Proposal(Analysis):
    version: Literal["cv13-v3"]
    availability: list[Window]
    planWeekOrdinal: int | None
    explicitAction: bool


def envelope(query: Interpretation):
    return {
        "instructions": INSTRUCTIONS,
        "input": query.model_dump_json(),
        "text": {
            "format": {
                "type": "json_schema",
                "name": "plan_interpretation",
                "strict": True,
                "schema": Proposal.model_json_schema(),
            }
        },
    }


def fold(value):
    return "".join(
        ch
        for ch in unicodedata.normalize("NFD", value.lower().replace("đ", "d"))
        if not unicodedata.combining(ch)
    )


def indexed(text, unit, value):
    words = {
        "nhat": 1,
        "mot": 1,
        "hai": 2,
        "ba": 3,
        "tu": 4,
        "bon": 4,
        "nam": 5,
        "sau": 6,
        "bay": 7,
    }
    for number in re.findall(r"\b" + unit + r" thu ([a-z]+|[1-9]\d?)\b", fold(text)):
        if str(words.get(number, number)) == str(value):
            return True
    return False


def checked(raw, message):
    if not isinstance(raw, str) or len(raw.encode()) > 16384:
        raise ValueError("size")
    result = Proposal.model_validate(json.loads(raw, object_pairs_hook=unique))
    validate(result.model_dump_json(include=set(Analysis.model_fields)), message)
    if any(s.negated for s in result.slots) and not result.negated:
        raise ValueError("inconsistent negation")
    if result.planWeekOrdinal is not None and (
        not 1 <= result.planWeekOrdinal <= 53
        or not indexed(message, "tuan", result.planWeekOrdinal)
    ):
        raise ValueError("week ordinal")
    if len(result.availability) > 14:
        raise ValueError("availability")
    weekdays = {
        "MONDAY": "thu *(?:hai|2)|t2",
        "TUESDAY": "thu *(?:ba|3)|t3",
        "WEDNESDAY": "thu *(?:tu|4)|t4",
        "THURSDAY": "thu *(?:nam|5)|t5",
        "FRIDAY": "thu *(?:sau|6)|t6",
        "SATURDAY": "thu *(?:bay|7)|t7|cuoi tuan",
        "SUNDAY": "chu nhat|cn|cuoi tuan",
    }
    if (
        result.availability
        and result.explicitAction
        and not re.search(
            r"\b(?:chuyen|doi|sua|tao|lap|sap xep|them|bo|huy|cap nhat|ghi nhan)\b", fold(message)
        )
    ):
        raise ValueError("availability action")
    seen = set()
    for item in result.availability:
        clause = fold(item.evidence)
        if not re.search(r"\b(?:" + weekdays[item.weekday] + r")\b", clause):
            raise ValueError("availability weekday")
        week = re.search(r"\btuan (sau|toi|truoc|nay)\b", clause)
        expected = {"sau": 1, "toi": 1, "truoc": -1, "nay": 0}[week[1]] if week else None
        if item.relativeWeek != expected:
            raise ValueError("availability week")
        unavailable = re.search(r"\b(?:ban|nghi|khong (?:ranh|tap duoc))\b", clause)
        available = re.search(r"\b(?:ranh|tap duoc)\b", clause)
        status = "UNAVAILABLE" if unavailable else "AVAILABLE" if available else "UNKNOWN"
        key = (item.weekday, item.relativeWeek)
        if item.status != status or key in seen:
            raise ValueError("availability conflict")
        seen.add(key)
        if not item.evidence.strip() or item.evidence not in message or len(item.evidence) > 300:
            raise ValueError("availability evidence")
    for slot in result.slots:
        if slot.name in {"sessionOrdinal", "dayOrdinal"}:
            prefix = "ngay" if slot.name == "dayOrdinal" else "buoi(?: tap)?"
            if not indexed(slot.evidence, prefix, slot.value):
                raise ValueError("ordinal evidence")
    return result


@router.post("/interpret")
async def interpret(query: Interpretation, request: Request) -> Proposal:
    # Explicit dependency supplied only by the isolated test host.
    provider = getattr(request.app.state, "synthetic_interpreter", None)
    if settings.environment != "qa" or provider is None:
        raise HTTPException(503, "Interpretation unavailable")
    try:
        async with asyncio.timeout(5):
            raw = await provider(envelope(query))
            return checked(raw, query.message)
    except (TimeoutError, ValueError, TypeError, RecursionError):
        raise HTTPException(503, "Interpretation unavailable") from None
