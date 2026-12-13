"""No labels, case identifiers or model response on the routing boundary."""

import re

from compare_v4 import route
from language import facts, norm


def decide(q, p, *, targets=(), pending_valid=True, confirmed=()):
    s = norm(q["message"])
    evidence = facts(q["message"])
    mapped = {(k, str(v).casefold()) for k, v, n in [*p["slots"], *confirmed] if not n}
    for w in p.get("windows", []):
        mapped.update((k, str(v).casefold()) for k, v in w.items() if v is not None)
    missing = {k for k, v in evidence if (k, str(v).casefold()) not in mapped}
    # Domain words alone do not imply a knowledge question.
    if "knowledgeConcept" not in missing:
        missing.discard("knowledgeTopic")
    unsupported = missing & {
        "inactivityDuration",
        "returnToTraining",
        "intensity",
        "inferredConstraint",
        "frequency",
        "afterWork",
        "timeWindow",
    }
    if re.search(r"\b(lau roi|thoi gian dai)\b", s) and re.search(
        r"\b(nghi|bo|khong)\b", s
    ):
        unsupported.add("unknownBreak")
    if ("equipment", "DUMBBELL") in evidence and not any(
        k == "equipmentWeight" for k, _ in evidence
    ):
        missing.add("weightUnknown")
    if re.search(r"\b(bien the|quen thuoc|nhu cu)\b", s) and not p["slots"]:
        missing.add("unresolvedModifier")
    verbs = set(
        re.findall(r"\b(doi|sua|chuyen|cap nhat|tao|lap)\b", s.replace("doi ta", "ta"))
    )
    edit = bool(verbs - {"tao", "lap"})
    ref = bool(re.search(r"\b(no|bai do|mon vua roi|hom truoc|cai nay|nhu cu)\b", s))
    read = bool(re.search(r"\b(xem|la gi|tac dung|co gi|co nen)\b", s))
    denied = bool(
        re.search(r"\b(khong|dung|chua) (?:muon )?(doi|tao|sua|lap|chuyen)\b", s)
    )
    mutation = p["intent"] in ("CREATE", "UPDATE", "CANCEL", "RESUME")
    matches = sum(
        t in (p["domain"], "BOTH") or p["domain"] == "UNKNOWN" for t in targets
    )
    stale = q["pending"] and not pending_valid
    unresolved = matches != 1 and not (
        matches == 0
        and not targets
        and q["pending"]
        and pending_valid
        and q["domain"] == p["domain"] != "UNKNOWN"
    )
    absent = (
        stale or (ref or edit or p["intent"] in ("UPDATE", "RESUME")) and unresolved
    )
    conflict = (
        (mutation and (read or denied or ("status" in dict(evidence) and not verbs)))
        or (edit and p["intent"] == "CREATE")
        or (p["intent"] == "UPDATE" and unresolved)
    )
    flags = {
        "intentConflict": conflict,
        "missingContext": absent,
        "unsupportedSlot": bool(unsupported),
        "unmappedEvidence": bool(missing),
    }
    reason, call, base = route(q, p, flags)
    if denied and mutation:
        reason, call = "NEGATED_ACTION", False
        base["clarify"] = True
    return {
        "reason": reason,
        "call": call,
        "base": base,
        "signals": flags,
        "gaps": sorted(missing | unsupported),
    }
