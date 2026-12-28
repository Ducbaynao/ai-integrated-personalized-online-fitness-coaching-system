"""V4 provider wire format. Selected exercises always retain the model's complete dose."""

import os
import re

from app.services.compact_plans import _TEXT, _array, _obj, dose_fields, validate

# Each option accounts for 240-300 seconds including inter-set rest.
# Five choices and four transitions therefore fit 24-29 minutes.
TIMED_OPTIONS = ["-", "3x8r/90", "3x10r/75", "3x12r/75", "3x15r/60",
                 "3x20s/90", "3x30s/75", "3x40s/60", "3x45s/60", "3x60s/60"]


# Six 270–330 second movements with five transitions fit a 32–40 minute window.
LONG_OPTIONS = ("4x8r/60","4x10r/60","4x12r/60","3x15r/75","3x30s/90","3x40s/75","3x45s/75","3x60s/60")


# With 60s transitions the totals are 1780-1800s or 2370-2400s.
# These options are offered only on the existing safety-screened timed path.
TARGET_OPTIONS = {
    30: ("3x8r/120", "3x10r/110", "3x12r/100", "3x30s/110", "3x40s/95", "3x60s/65"),
    40: ("4x10r/75", "4x14r/60", "3x15r/105", "3x45s/105", "3x55s/90", "3x60s/85"),
}


def _target_options(minutes):
    if all(os.getenv(f"AI_AGENT_V{n}_ENABLED", "").lower() == "true" for n in (17, 18)):
        return TARGET_OPTIONS.get(minutes)
    return None


def timed_format(dates, candidates, minutes=30):
    count = 6 if minutes == 40 else 5
    choices = _target_options(minutes) or (LONG_OPTIONS if minutes == 40 else TIMED_OPTIONS)
    # Bind each dose to the selected movement instead of looking it up in a second list.
    options = [f"{i}:{dose}" for i in range(1, len(candidates) + 1) for dose in choices if dose != "-"]
    day = {**_array({"type": "string", "enum": options}), "minItems": count, "maxItems": count}
    return {"name": "timed_sessions", "strict": True,
            "schema": _obj(summary=_TEXT, start=_TEXT, calendar=_obj(**{d: day for d in dates}))}


def timed_prompt(minutes=30):
    count, example, window = ("six", "4x8r/60", "32-40") if minutes == 40 else ("five", "3x10r/75", "24-30")
    if choices := _target_options(minutes):
        example, window = choices[0], f"approximately {minutes}"
    return (
        f"For each training date pick {count} DISTINCT suitable exercise indices. Each entry is "
        f"index:setsxcountunit/rest, e.g. 1:{example}. Use r for repetitions, s for timed holds. "
        f"Use only the allowed combinations. Each session must take {window} minutes including transitions. "
        "Respect equipment, experience and safety. Vary emphasis across days. Give a brief Vietnamese "
        "summary and the preferred local start time. If no safe combination exists refuse the request."
    )


def decode_timed(raw, fmt, candidates, *, check_duplicates=False, recovery_count=None):
    validate(raw, fmt["schema"])
    calendar = {}
    for day, entries in raw["calendar"].items():
        if isinstance(entries, dict):
            # Already validated against the server-built, per-index dose schema.
            entries = [f"{i}:{dose}" for i, dose in entries.items() if dose != "-"]
            if len(entries) != recovery_count:
                raise ValueError("Invalid recovery exercise count")
        doses = {str(i): "-" for i in range(1, len(candidates) + 1)}
        refs = []
        for entry in entries:
            index, dose = entry.split(":")
            if doses[index] != "-":
                if check_duplicates:
                    # Preserve the duplicate for the day checker. Never count it as extra work.
                    refs.append(int(index))
                    continue
                raise ValueError("Unknown or repeated exercise")
            doses[index] = dose
            refs.append(int(index))
        if len(refs) not in (5, 6):
            raise ValueError("Invalid workout volume")
        data = {"start": raw["start"], "summary": raw["summary"], "doses": doses, "calendar": {day: refs}, "recovery": []}
        decoded, _, _ = decode_prescriptions(data, prescription_format([day], candidates), candidates)
        if check_duplicates:
            by_key = {row["key"]: row for row in decoded["calendar"][day]}
            calendar[day] = [by_key[candidates[i-1].candidateKey] for i in refs]
        else:
            calendar.update(decoded["calendar"])
    return {"summary": raw["summary"], "start": raw["start"], "calendar": calendar}, [], set()


def prescription_format(dates, candidates, *, timed=False):
    doses = dose_fields(candidates)
    if timed:
        for key in doses["properties"]:
            doses["properties"][key] = {"type": "string", "enum": TIMED_OPTIONS}
    refs = {"type": "integer", "enum": list(range(1, len(candidates) + 1))}
    return {
        "name": "weekly_prescriptions",
        "strict": True,
        "schema": _obj(
            summary=_TEXT,
            start=_TEXT,
            doses=doses,
            calendar=_obj(
                **{
                    d: {**_array(refs), "minItems": 5 if timed else 1, "maxItems": 5 if timed else min(8, len(candidates))}
                    for d in dates
                }
            ),
            recovery=_array({"type": "string", "enum": dates}),
        ),
    }


def prescription_prompt(minutes, gain, count, *, minimum=None, timed=False):
    target = min(count, 8, max(2, round(minutes / 7)))
    guidance = ""
    if minimum:
        guidance = f"Check every date including recovery against {minimum}-{minutes} minutes. "
        if timed:
            target = 5
            guidance += (
                "Choose exactly five different suitable movements per date, all with non-dash doses. "
                "Choose a permitted dose per exercise. Use seconds for holds and reps for dynamic exercises. "
                "Skip unsuitable exercises even if that means the session cannot be completed safely. "
            )
        elif minutes == 30:
            target = min(5, count)
            guidance += (
                "Timing examples including transitions: five distinct 3x12r/75 movements take 25.5 min, "
                "four distinct 4x10r/75 take 26 min. Three 3x10r/30 take only 9.5 min and fail. "
                "Adapt to ability, vary doses and use seconds for holds. "
            )
    return (
        "Design a rolling week for exactly the training dates in calendar. "
        "Give each suitable movement one reusable dose in doses, even if unused, '-' for unsuitable. "
        "Use SETSxCOUNTunit/REST with r for reps, s for seconds (static holds), REST in seconds between sets. "
        "Use 1-5 sets, up to 30 reps or 180 seconds, up to 180 seconds rest. "
        f"Each date lists {5 if timed else 1}-{5 if timed else min(8, count)} distinct indices with valid doses. "
        f"Aim for {target} movements and {minimum or max(10, minutes * 3 // 4)}-{minutes} min for regular sessions. "
        "Total seconds = sum(sets * (3*reps or hold seconds) + (sets-1)*rest) + 60 per transition. "
        "Vary compatible exercises across days, alternate emphasis. Mark lighter sessions in recovery. "
        "Respect experience, limitations, equipment and inactivity before duration. "
        "Never pad time with extra rest or excessive work. All sessions including recovery need at least 10 min. "
        + guidance
        + (
            "Include two resistance exercises where available, and at most one mobility drill. "
            if gain
            else ""
        )
        + "Use preferredTime or local HH:mm. Vietnamese summary under 25 words, no dates."
    )


def decode_prescriptions(raw, fmt, candidates, *, allow_empty=False):
    validate(raw, fmt["schema"])
    doses = {}
    for index, candidate in enumerate(candidates, 1):
        value = raw["doses"][str(index)]
        if value == "-":
            continue
        match = re.fullmatch(r"([1-5])x([1-9][0-9]{0,2})([rs])/([0-9]{1,3})", value)
        if not match:
            raise ValueError("Invalid workout volume")
        sets, count, unit, rest = match.groups()
        if int(count) > (30 if unit == "r" else 180) or int(rest) > 180:
            raise ValueError("Invalid workout volume")
        doses[index] = {
            "key": candidate.candidateKey,
            "sets": int(sets),
            "count": int(count),
            "kind": "REPS" if unit == "r" else "DURATION",
            "rest": int(rest),
        }
    calendar = {}
    for day, refs in raw["calendar"].items():
        # Repeating an index never means additional sets. A '-' dose always wins over a
        # calendar reference. The remaining rows still need the normal goal and time checks.
        usable = list(dict.fromkeys(i for i in refs if i in doses))
        if len(usable) > 8 or (not usable and not allow_empty):
            raise ValueError("Unknown or repeated exercise")
        calendar[day] = [doses[i] for i in usable]
    return (
        {"summary": raw["summary"], "start": raw["start"], "calendar": calendar},
        list(doses.values()),
        set(raw["recovery"]),
    )
