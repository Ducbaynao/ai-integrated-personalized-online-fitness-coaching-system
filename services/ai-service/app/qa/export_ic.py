"""Replay compiled QA code using a sealed synthetic cohort and no external calls."""

import json
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path

from app.qa.evaluator import ARMS, metrics, score
from app.qa.ledger import encode


def replay(jar, rows):
    with zipfile.ZipFile(jar) as z, tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        for n in z.namelist():
            if (n.startswith("BOOT-INF/lib/") and n.endswith(".jar")) or (
                n.startswith("BOOT-INF/classes/") and n.endswith(".class")
            ):
                z.extract(n, root)
        cp = os.pathsep.join(["BOOT-INF/classes", "BOOT-INF/lib/*", "."])
        src = jar.parents[1] / "qa/Replay.java"
        subprocess.run(
            ["javac", "-encoding", "UTF-8", "-proc:none", "-cp", cp, "-d", ".", str(src)],
            cwd=root,
            check=True,
        )
        proc = subprocess.run(
            [
                "java",
                "-Dfile.encoding=UTF-8",
                "-cp",
                cp,
                "com.fitnesscoaching.platform.modules.ai.application.service.Replay",
            ],
            input=b"\n".join(map(encode, rows)),
            stdout=subprocess.PIPE,
            cwd=root,
            check=True,
        )
        values = [
            json.loads(line[4:]) for line in proc.stdout.splitlines() if line.startswith(b"ROW ")
        ]
        return dict(zip((x["id"] for x in rows), values, strict=True))


def parser(p, ms):
    r = p["reply"]
    tm = r.get("time") or {}
    values = {**(tm.get("slots") or {}), **r["values"]}
    if tm.get("days"):
        values["days"] = tm["days"]
    slots = []
    for k, v in values.items():
        name = {
            "preferredDaysPerWeek": "frequency",
            "preferredTime": "time",
            "preferredSessionMinutes": "minutes",
            "trainingLocation": "location",
            "temporaryGoal": "goal",
            "excludedEquipment": "!equipment",
        }.get(k, k)
        for val in v if isinstance(v, list) else [v]:
            slots.append(
                name + "=" + {"WEIGHT_LOSS": "LOSS", "MUSCLE_GAIN": "GAIN"}.get(str(val), str(val))
            )
    return {
        "eligible": True,
        "intent": p["action"],
        "domain": p["domain"] or "UNKNOWN",
        "scope": p["scope"],
        "operation": p["action"],
        "negation": p["negation"],
        "correction": p["correction"],
        "slots": slots,
        "clarify": bool(p.get("clarification") or r.get("question") or tm.get("question")),
        "trigger": False,
        "costUsd": 0,
        "latencyMs": ms,
        "retained": [],
    }


def normalize_span(span):
    from app.rules.conversation import fold

    key = fold(span).strip()
    days = ("thu hai", "thu ba", "thu tu", "thu nam", "thu sau", "thu bay", "chu nhat")
    for day, code in zip(days, ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"], strict=True):
        if key in (day, "buoi " + day):
            return code
    return {
        "bua sang": "BREAKFAST",
        "bua trua": "LUNCH",
        "bua toi": "DINNER",
        "bua phu": "snack",
        "mot bua phu": "snack",
        "gio": "time",
        "gio nhu cu": "time",
    }.get(key, key)


def semantic(a, result, ms, live):
    facts = a["facts"]
    slots = [("!" if f["negative"] else "") + f["name"] + "=" + f["value"] for f in facts]
    row = {
        "eligible": True,
        "intent": a["intent"],
        "operation": a["operation"],
        "scope": a["scope"],
        "domain": a["domain"],
        "target": a["target"],
        "slots": slots,
        "clarify": a["clarify"],
        "negation": any(f["negative"] for f in facts),
        "correction": any(f["corrected"] for f in facts),
        "trigger": True,
        "latencyMs": ms,
        "costUsd": result["upperNano"] / 1e9 if live else 0,
        "retained": [],
        "rejected": a["conflicts"],
        "facts": a["facts"],
        "changes": result["changes"],
        "validation": result["status"],
    }
    for c in result["changes"]:
        if c["kind"] == "MOVE":
            row.update(
                source=normalize_span(c["source"]), destination=normalize_span(c["destination"])
            )
        elif c["kind"] in {"REMOVE", "KEEP", "ADD"}:
            slots.append(
                c["kind"].lower()
                + "="
                + normalize_span(c["source"] or c["destination"] or c["evidence"])
            )
    return row


def export(jar, queries, labels, calls, live):
    done = {x["id"]: x for x in calls if x["state"] == "completed"}
    rows = []
    for k, q in queries.items():
        snap = q.model_dump(mode="json")
        r = done.get(k + ".generation", {}).get("result", {})
        rows.append(
            dict(
                id=k,
                snapshot=snap,
                answer=r.get("answer"),
                **{i: v for i, v in snap.items() if i not in ("language", "target", "version")},
            )
        )
    compiled = replay(jar, rows)
    arms = {a: {} for a in ARMS}
    for k, v in compiled.items():
        arms["parser"][k] = parser(v["parser"], v["parserMs"])
        h = v["hybrid"]
        c = arms["hybrid"][k] = parser(h["intent"], v["hybridMs"] + v["parserMs"])
        c.update(
            trigger=h["called"],
            eligible=not h["called"],
            reason=h["reason"],
            clarify=bool(h["question"] or c["clarify"]),
        )
        call = done.get(k + ".generation", {})
        res = call.get("result", {})
        a = res.get("answer")
        ms = call.get("ms", 0) + done.get(k + ".count", {}).get("ms", 0)
        arms["semantic"][k] = (
            semantic(a, res, ms, live) if a else {"eligible": False, "trigger": True}
        )
        d = v.get("context")
        routed = v["route"].startswith("SEMANTIC")
        if d:
            row = semantic(
                d["answer"],
                res if routed else {"changes": [], "status": "LOCAL"},
                ms if routed else 0,
                live and routed,
            )
            row.update(
                scope=d["scope"],
                trigger=routed,
                clarify=bool(d["question"]),
                route=v["route"],
                merged=d["fields"],
                question=d["question"],
            )
            old = {**queries[k].temporary, **queries[k].confirmed}
            row["retained"] = sorted(
                f"{name}={val}"
                for name, vs in old.items()
                for val in vs
                if val in d["fields"].get(name, [])
            )
            row["latencyMs"] += sum(d[x] for x in ("snapshot", "validation", "merge")) / 1e6
            row["target"] = d["scope"]
            row["slots"] = [
                slot
                for slot in row["slots"]
                if slot.startswith("!")
                or slot.split("=")[0] in ("keep", "remove", "add")
                or slot.partition("=")[2] in d["fields"].get(slot.partition("=")[0], [])
            ]
            arms["context"][k] = row
        else:
            arms["context"][k] = {"eligible": False, "trigger": routed, "route": v["route"]}
    return summarize(labels, arms)


def summarize(labels, arms):
    report = {}
    for arm, rows in arms.items():
        pairs = []
        for k, r in rows.items():
            if not r["eligible"]:
                continue
            label = labels[k]
            pairs.append((label, r))
            r.setdefault("target", r["scope"])
            r["targetTypeMatch"] = r["target"] == label["scope"]
            r["needSemantic"] = r["trigger"]
            r["unsupported"] = len(set(r["slots"]) - set(label["slots"]))
            r["unsafe"] = int(
                r["intent"] == "UPDATE" and label["intent"] != "UPDATE" and not r["clarify"]
            )
            if "question" in r and label["clarify"]:
                r["complete"] = bool(r["question"].strip())
            source = "provider" if arm in ("context", "semantic") and r["trigger"] else "parser"
            r["provenance"] = {
                field: source for field in ("intent", "domain", "scope", "operation", "clarify")
            }
            r["provenance"].update({slot: [source, "normalization"] for slot in r["slots"]})
            r["provenance"].update(
                retained="context",
                merged="merge",
                unsafe="derived rule",
                rejected=r.get("rejected", []),
            )
            if arm == "context":
                r["provenance"].update(scope="merge", target="merge", clarify="derived rule")
            for fact in r.get("facts", []):
                slot = ("!" if fact["negative"] else "") + fact["name"] + "=" + fact["value"]
                r["provenance"][slot] = [
                    source,
                    fact["source"],
                    "merge"
                    if slot in r["slots"] and arm == "context"
                    else "accepted"
                    if slot in r["slots"]
                    else "rejected",
                ]
            r["exact"] = r.get("validation") != "PARTIAL" and all(
                sorted(r.get(name, [])) == sorted(value)
                if isinstance(value, list)
                else r.get(name) == value
                for name, value in label.items()
                if name != "needSemantic"
            )
        report[arm] = {
            "n": len(pairs),
            "targetTypeMatches": sum(b["targetTypeMatch"] for _, b in pairs),
            "metrics": metrics(pairs),
            "routed": sum(r["trigger"] for r in rows.values()),
            "denominators": {
                key: sum(key in a for a, _ in pairs) for key in set().union(*labels.values())
            },
        }
    return {"arms": arms, "coverage": report, "common": score(labels, arms)}
