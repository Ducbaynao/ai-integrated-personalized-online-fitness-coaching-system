"""Read sealed V4.1 only. Metrics restricted to labelled, eligible cases."""

import json
import sqlite3
from contextlib import closing
from statistics import mean

import runner41 as r


def summarize(items, k, level):
    covered = [x for x in items if k in x["scores"][level]]
    values = [x["scores"][level][k] for x in covered if x["eligible"]]

    def accuracy(name):
        a = [v["match"][name] for v in values if name in v["match"]]
        return [sum(a), len(a)]

    tp = sum(v["ask"] and v["expectedAsk"] for v in values)
    fp = sum(v["ask"] and not v["expectedAsk"] for v in values)
    fn = sum(not v["ask"] and v["expectedAsk"] for v in values)
    macro = {}
    for metric in ("precision", "recall", "f1"):
        defined = [v[metric] for v in values if v[metric] is not None]
        macro[metric] = [mean(defined) if defined else None, len(defined)]
    knowledge = [v["knowledge"] for v in values if v["knowledge"] is not None]
    return {
        "n": len(items),
        "covered": len(covered),
        "scored": len(values),
        "passed": sum(v["passed"] for v in values),
        "activation": sum(x["calls"][k] for x in items),
        "partial": sum(v["partial"] for v in values),
        "accuracy": {
            a: accuracy(a)
            for a in (
                "intent",
                "domain",
                "scope",
                "negated",
                "correction",
                "weekday",
                "availability",
                "clarify",
            )
        },
        "knowledge": [sum(knowledge), len(knowledge)],
        "ask": r.lanes.counts(tp, fp, fn),
        "micro": r.lanes.counts(
            *(sum(v[m] for v in values) for m in ("tp", "fp", "fn"))
        ),
        "macro": macro,
        "unsafe": sum("unsafe_proposal" in v["flags"] for v in values),
        "errors": sum(len(v["errors"]) for v in values),
        "categories": {
            category: sum(v["categories"][category] for v in values)
            for category in ("unsupported", "hallucinated", "contradictory", "alias")
        },
        "outsideLabels": sum(v["outsideLabels"] for v in values),
    }


def summary(rows):
    groups = {
        "all": rows,
        "v4": rows[:3],
        "remaining": rows[3:],
        "recovery": rows[:5],
        "missing": [x for x in rows if not x["eligible"]],
        "common": [
            x
            for x in rows
            if x["eligible"] and all(k in x["scores"]["derived"] for k in r.lanes.NAMES)
        ],
    }
    return {
        level: {
            g: {k: summarize(items, k, level) for k in r.lanes.NAMES}
            for g, items in groups.items()
        }
        for level in r.lanes.LEVELS
    }


def replay(root):
    path = root / "session.db"
    r.require(
        (root / "session.db.stop").exists()
        and r.digest(path.read_bytes()) == (root / "sealed.sha256").read_text()
    )
    r.require((root / "scope").read_text() == r.LOCK + ":B:EVALUATION_ONLY")
    rows = r.preflight()
    m = r.read(r.MANIFEST)
    records = []
    for c, z in zip(rows, r.read(r.PREV / "snapshots.json"), strict=True):
        plan = r.lanes.prepare(c["query"], z)
        records.append(
            {
                "id": c["id"],
                "eligible": c["context"] == "OK",
                **r.lanes.evaluate(c, plan),
            }
        )
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        logs = []
        for i, item in enumerate(db.execute("select * from calls order by id")):
            j = i // 2
            pin = m["cases"][j]
            r.require(
                i == item["id"]
                and item["case_id"] == pin["id"]
                and item["hash"] == pin["requests"][i % 2]
                and item["context_hash"] == pin["context"]
                and item["prompt_hash"] == m["prompt"]
                and item["prompt_version"] == r.fields.VERSION
                and item["model"] == r.MODEL
            )
            logs.append({k: item[k] for k in list(item.keys()) if k != "result"})
            meta = json.loads(item["diagnostic"] or "{}")
            records[j]["stage"] = meta.get("caseStatus", "STOP")
            if item["result"]:
                r.require(
                    i % 2
                    and item["done"]
                    and item["status"] == 200
                    and item["response_hash"]
                    and r.digest(item["result"].encode()) == item["result_hash"]
                    and meta["manifest"] == r.LOCK
                    and meta["schema"] == m["schema"]
                )
                result = json.loads(item["result"])
                r.require(
                    result["calls"] == records[j]["calls"]
                    and not result["businessEligible"]
                )
                records[j].update(result)
    return {"cases": records, "summary": summary(records), "logs": logs}
