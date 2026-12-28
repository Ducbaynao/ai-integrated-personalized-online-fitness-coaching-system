"""Calendar evidence for existing editable drafts. No intent routing or memory filtering."""

import datetime as dt
import os
import re

from .draft import fold
from .edit_parser import _SESSION, _ORDINALS, _DAY_NUMBER, _WEEK, _WEEKDAY

NAMES = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")


def enabled(q):
    return (
        os.getenv("AI_AGENT_V23_ENABLED", "").lower() == "true"
        and q.active
        and not q.collecting
        and q.startDate
        and q.durationDays
    )


def anchors(message):
    # Preserve original accents and whitespace for exact evidence. Ordinals refer
    # to a position, not a weekday (e.g. "buổi tập thứ hai").
    words = list(re.finditer(r"\S+", message))
    text = fold(message)
    for hit in _WEEKDAY.finditer(text):
        if re.search(
            r"\b(?:buoi(?: tap)?|ngay|lan|bai(?: tap)?|tuan|hiep|bua) $", text[: hit.start()]
        ):
            continue
        first = text[: hit.start()].count(" ")
        last = first + hit[0].count(" ")
        start = words[first].start() + hit.start() - (text.rfind(" ", 0, hit.start()) + 1)
        end = words[last].end() - len(text[hit.end() :].split(" ")[0])
        token = hit[0].split()[-1]
        weekday = _DAY_NUMBER[token] if token in _DAY_NUMBER else int(token[-1]) - 2
        yield message[start:end], weekday


def augment(q, data):
    data["currentWeekday"] = NAMES[q.today.weekday()]
    data["weekdaysByDate"] = {
        day: NAMES[dt.date.fromisoformat(day).weekday()] for day in data["calendarDays"].values()
    }


def matching_days(q):
    targets = {n for _, n in anchors(q.message)}
    return [
        day
        for i in range(q.durationDays)
        if (day := q.startDate + dt.timedelta(days=i)).weekday() in targets
    ]


def ordinal_dates(q):
    ordered = sorted((q.memory or {}).get("workoutDates", []))
    if not ordered:
        return None
    found = set()
    for match in _SESSION.finditer(fold(q.message)):
        if "thu " not in match[0] and "so " not in match[0]:
            continue
        token = match[1]
        n = int(token) if token.isdecimal() else _ORDINALS.get(token)
        if n is None:
            continue
        if n > len(ordered):
            return set()
        found.add(dt.date.fromisoformat(str(ordered[n - 1])))
    return found or None


def prepare(q, payload, schema):
    system = payload["messages"][0]
    system["content"] = system["content"].replace(
        "'tôi k tập thứ hai đâu'", "'từ nay tôi không tập thứ hai hàng tuần'"
    )
    system["content"] += (
        " calendarDays keys are day positions, NEVER weekdays. Look up weekday in weekdaysByDate."
        ' For a one-time absence in the active draft use EDIT with SKIP_WORKOUT, facts=[] and tasks=["WORKOUT"] for skipping only a workout.'
        " 'Thứ sáu này bận, nghỉ tập' is a single edit. 'Nghỉ thứ sáu hàng tuần' is RESCHEDULE."
        " Distinguish 'buổi tập thứ hai' (second workout) from 'thứ hai' (MONDAY)."
        " If multiple dates fit and no week is specified, ASK. Never mix RESCHEDULE with operations."
    )
    fields = schema["properties"]
    if re.search(r"\b(?:khong|ko|k) (?:muon )?nghi tap\b", fold(q.message)):
        # A proposal may not turn a refusal to skip into a deletion.
        fields["operations"]["maxItems"] = 0
        fields["intent"]["enum"] = ["ASK"]
        fields["swap"] = {"type": "null"}
        system["content"] += (
            " User explicitly declines skipping training. ASK to confirm; operations=[]."
        )

    fields["operations"]["description"] = (
        "Only EDIT. One operation per requested change on a concrete date."
    )
    schema["$defs"]["_Operation"]["properties"]["date"]["description"] = (
        "ISO date matching the requested weekday or ordinal in the active draft."
    )
    quotes = list(dict.fromkeys(s for s, _ in anchors(q.message)))
    ordinal = ordinal_dates(q)
    if ordinal and not quotes:
        schema["$defs"]["_Operation"]["properties"]["date"]["enum"] = sorted(map(str, ordinal))
    if quotes:
        if q.durationDays <= 7:
            matches = matching_days(q)
            if matches:
                # Scope date choices to values the checker can accept. Never force an
                # operation; ASK and empty operations remain available.
                if not check_dates(q, set(matches), {day.weekday() for day in matches}):
                    schema["$defs"]["_Operation"]["properties"]["date"]["enum"] = [
                        day.isoformat() for day in matches
                    ]
                system["content"] += (
                    " Verified weekday lookup for this draft: "
                    + ", ".join(f"{NAMES[day.weekday()]}={day}" for day in matches)
                    + ". Use only for weekday references. Respect protected components."
                )
        fields["evidence"]["enum"] = quotes
        fields["evidence"]["description"] = "Exact weekday phrase including the number or name."
        system["content"] = (
            system["content"]
            .replace("ONE existing keyword", "one complete weekday phrase")
            .replace("one exact keyword", "one complete weekday phrase")
        )


def problem(q, operations):
    if not operations or not enabled(q):
        return None
    if len(operations)==1 and getattr(operations[0],"destination",None):
        from .workout_day_v27 import decision
        verified=decision(q)
        return None if verified and verified.operations==operations else "DAY_EDIT_MISMATCH"
    if re.search(r"\b(?:khong|ko|k) (?:muon )?nghi tap\b", fold(q.message)):
        return "NEGATED_WORKOUT_SKIP"
    if os.getenv("AI_AGENT_V29_ENABLED")=="true" and any(o.kind=="SKIP_WORKOUT" for o in operations):
        from .exercise_v28 import DATE, resolve
        text=fold(q.message)
        labels=re.findall(DATE,text)
        if len(labels)==1 and not re.search(r"\bbuoi(?: tap)? thu ",text):
            try:
                target=resolve(q,labels[0])
            except ValueError:
                return "AMBIGUOUS_SKIP"
            if any(str(o.date)!=str(target) for o in operations if o.kind=="SKIP_WORKOUT"):
                return "SKIP_DATE_MISMATCH"
    task=(getattr(q,"memory",None) or {}).get("imageTask") or {}
    if (os.getenv("AI_AGENT_V32_ENABLED")=="true" and task.get("step")=="SELECT"
            and len(operations)==1 and operations[0].kind=="ADD_EXERCISE"):
        from .task_v32 import ordinal_choice
        if ordinal_choice(fold(q.message)):
            return None if str(operations[0].date)==task.get("date") else "IMAGE_TASK_DATE_MISMATCH"
    targets = {n for _, n in anchors(q.message)}
    dates = {
        dt.date.fromisoformat(o.date) if isinstance(o.date, str) else o.date for o in operations
    }
    ordinal = ordinal_dates(q)
    if ordinal is not None and ordinal != dates:
        return "SESSION_ORDINAL_MISMATCH"
    if not targets:
        return None
    return check_dates(q, dates, targets)


def check_dates(q, dates, targets):
    if {day.weekday() for day in dates} != targets:
        return "WEEKDAY_DATE_MISMATCH"
    text = fold(q.message)
    explicit = re.findall(r"(?<![\d/])(\d{1,2})/(\d{1,2})(?:/(\d{4}))?(?![\d/])", text)
    for day, month, year in explicit:
        if not any(
            d.day == int(day) and d.month == int(month) and (not year or d.year == int(year))
            for d in dates
        ):
            return "CONFLICTING_DATE"
    weeks = list(_WEEK.finditer(text))
    if weeks:
        monday = q.today - dt.timedelta(days=q.today.weekday())
        if len(weeks) != 1 or dates != {
            monday + dt.timedelta(days=n + (0 if weeks[0][1] == "nay" else 7)) for n in targets
        }:
            return "WEEK_MISMATCH"
    elif q.durationDays > 7:
        candidates = {
            q.startDate + dt.timedelta(days=i)
            for i in range(q.durationDays)
            if (q.startDate.weekday() + i) % 7 in targets
        }
        if len(candidates) > len(targets) and not all(
            re.search(rf"(?<!\d)0?{day.day}/0?{day.month}(?!\d)", text) for day in dates
        ):
            return "AMBIGUOUS_WEEKDAY"
    return None


def ambiguous_session_time(q, operations):
    # A timed move can refer to either the Nth session or the weekday.
    return (os.getenv("AI_AGENT_V24_ENABLED") == "true"
            and any(op.get("kind") == "MOVE_WORKOUT" for op in operations)
            and re.search(r"\bbuoi tap thu (?:[2-7]|hai|ba|tu|nam|sau|bay)\b", fold(q.message))
            and not re.search(r"\d{1,2}/\d{1,2}", q.message))
