"""Offline QA companion to internal_shadow. No provider, database or command sink."""

import os
import re
from copy import deepcopy
from dataclasses import dataclass

from app.api.routes.internal_interpretation import Interpretation, checked
from app.api.routes.internal_shadow import Analysis, Query, validate
from app.rules.conversation import QUESTIONS, Frame, extract, fold


@dataclass(frozen=True)
class Context:
    actor: str
    conversation: str
    subject: str
    revision: int
    drafts: frozenset[str]
    expires: int


class Shadow:
    """One instance per trusted conversation session, serialized by caller."""

    def __init__(self):
        if os.getenv("AI_TEST_MODE") != "true":
            raise PermissionError("QA only")
        self.state = {}
        self.binding = None
        self.selected = None

    def turn(self, ctx, now, message="", *, choose=None, semantic=None):
        identity = (ctx.actor, ctx.conversation, ctx.subject)
        if self.binding and self.binding[:3] != identity:
            raise PermissionError("session")
        if self.binding and ctx.revision < self.binding[3]:
            raise ValueError("stale")
        binding = (*identity, ctx.revision, ctx.drafts)
        if binding != self.binding or now >= self.deadline:
            self.state.clear()
            self.selected = None
            self.binding = binding
            self.deadline = ctx.expires
        self.deadline = min(self.deadline, ctx.expires)
        if now >= ctx.expires:
            raise ValueError("expired")
        if choose is not None:
            if choose not in ctx.drafts:
                raise PermissionError("draft")
            pending = self.state.get(None)
            if self.selected is None and pending and pending.missing == "target":
                self.state[choose] = merge(self.state.get(choose), pending)
                del self.state[None]
            self.selected = choose
            f = deepcopy(self.state.get(choose, Frame()))
            f.missing = "-"
        else:
            query = Query(message=message)
            f = extract(message)
            previous = self.state.get(self.selected)
            if previous and f.domain not in ("UNKNOWN", previous.domain):
                f.reasons.append("TOPIC_CHANGE")
            if f.intent in {"READ", "LOG", "PAUSE", "CANCEL"}:
                if f.intent == "PAUSE" and previous:
                    previous.paused = True
                if f.intent == "CANCEL":
                    self.state.pop(self.selected, None)
                    self.selected = None
                return f
            if previous and previous.paused and f.intent not in ("RESUME", "CREATE"):
                return f
            if previous and any(previous.slots.get(k) not in (None, v) for k, v in f.slots.items()):
                f.reasons.append("CONTEXT_CONFLICT")
            if f.intent == "UPDATE" and not self.selected:
                f.reasons.append("UNRESOLVED_EDIT")
            if re.search(r"\d+ *phut", fold(message)):
                f.reasons.append("DURATION")
            if semantic and f.reasons:
                try:
                    parsed = validate(semantic(query), message)
                except ValueError:
                    f.rejected.append("validation")
                else:
                    for item in parsed.slots:
                        if (
                            item.name == "sessionDurationMinutes"
                            and not item.negated
                            and not item.requiresClarification
                            and item.confidence >= 0.8
                            and not f.negative
                            and "NEGATION" not in f.reasons
                            and f.domain == "WORKOUT"
                            and item.scope == f.scope
                            and re.fullmatch(item.value + r" *phut", fold(item.evidence))
                            and re.findall(r"\b(\d+) *phut\b", fold(message)) == [item.value]
                        ):
                            f.slots["minutes"] = item.value
                            f.evidence["minutes"] = item.evidence
                            f.confidence["minutes"] = item.confidence
                            continue
                        key = {
                            "preferredTime": "time",
                            "dayOrdinal": "day",
                            "sessionOrdinal": "session",
                            "sessionsPerWeek": "frequency",
                            "durationDays": "days",
                            "mealSlot": "meal",
                            "workoutLocation": "location",
                        }.get(item.name)
                        if (
                            not key
                            or item.negated
                            or item.requiresClarification
                            or item.confidence < 0.8
                            or item.value != f.slots.get(key)
                            or f.evidence[key] not in fold(item.evidence)
                        ):
                            f.rejected.append(item.name)
                        else:
                            f.confidence[key] = item.confidence
            if f.intent == "CREATE":
                self.selected = None
                previous = None
            if f.intent == "AVAILABILITY" and previous and previous.intent in ("CREATE", "UPDATE"):
                previous.calendar.update(f.calendar)
            if f.intent == "RESUME" and not previous:
                f.missing = "target"
            f = merge(previous, f)
        f.resolved = self.selected is not None
        x = f.slots
        if f.missing == "-":
            if x.get("start") == "END_MONTH":
                f.missing = "date"
            elif f.intent == "UPDATE" and not f.resolved:
                f.missing = "target"
            elif f.intent == "CREATE":
                if f.domain != "MEALS" and "frequency" not in x:
                    f.missing = "frequency"
                elif "start" not in x:
                    f.missing = "start"
            elif f.intent == "AVAILABILITY" and "overtime" in x and "free" not in x:
                f.missing = "action"
            elif "available" in x:
                f.missing = "detail"
        f.question = QUESTIONS.get(f.missing, "")
        if f.intent != "RESUME" and not (
            f.intent == "AVAILABILITY"
            and self.state.get(self.selected)
            and self.state[self.selected].intent in ("UPDATE", "CREATE")
        ):
            self.state[self.selected] = deepcopy(f)
        return f


def merge(old, new):
    if not old:
        return new
    if new.intent == "AVAILABILITY" and old.intent in ("UPDATE", "CREATE"):
        # A calendar observation cannot replace a pending request.
        return new
    new.calendar = old.calendar | new.calendar
    if new.domain == "UNKNOWN":
        new.domain = old.domain
    if new.intent in ("RESUME", "INFORM") or (
        old.intent == "CREATE"
        and new.intent == "UPDATE"
        and new.scope == "PLAN"
        and any(k in new.slots for k in ("start", "frequency"))
    ):
        new.intent = old.intent
        new.operation = old.operation
    if new.scope == "PLAN" and "scope" not in new.slots:
        new.scope = old.scope
    if old.missing == "unit" and "days" not in new.slots:
        new.missing = "unit"
    drop = set()
    if (
        new.intent == "UPDATE"
        and new.domain != old.domain
        and new.domain in ("WORKOUT", "MEALS")
        and old.domain in ("WORKOUT", "MEALS")
    ):
        # Keep background constraints, never transfer edit parameters across components.
        drop.update(
            (
                "time",
                "exercise",
                "session",
                "sets",
                "minutes",
                "day",
                "food",
                "grams",
                "meal",
                "scope",
            )
        )
        if new.scope == old.scope and not new.reference:
            new.scope = "PLAN"
    elif not new.reference:
        new.reference = old.reference
    # Do not move a prior local edit to a different session or dish.
    for anchor, fields in {
        "session": {"exercise", "sets", "time", "minutes"},
        "day": {"meal", "food", "grams", "time"},
        "meal": {"food", "grams", "time"},
        "exercise": {"sets"},
        "food": {"grams"},
    }.items():
        if anchor in new.slots and anchor in old.slots and new.slots[anchor] != old.slots[anchor]:
            drop.update(fields)
    for k, v in new.negative:
        if old.slots.get(k) == v:
            drop.add(k)
        if (k, v) == ("equipment", "WEIGHTS"):
            drop.update(("kg", "count"))
    for a, b in [("free", "busy"), ("busy", "free")]:
        if a in new.slots and new.slots[a] == old.slots.get(b):
            drop.add(b)
    for k, v in old.slots.items():
        if k not in new.slots and k not in drop:
            new.slots[k] = v
            new.evidence[k] = old.evidence[k]
            new.confidence[k] = old.confidence[k]
    new.preserve.update(old.preserve)
    new.negative.update((k, v) for k, v in old.negative if new.slots.get(k) != v)
    return new


def interpretation_adapter(post, *, pending, domain):
    """Bridge to the test host's authenticated /interpret transport, no outbound client."""

    def interpret(query):
        request = Interpretation(
            version="cv13-v3", message=query.message, pending=pending, domain=domain
        )
        proposal = checked(post(request), query.message)
        return proposal.model_dump_json(include=set(Analysis.model_fields))

    return interpret
