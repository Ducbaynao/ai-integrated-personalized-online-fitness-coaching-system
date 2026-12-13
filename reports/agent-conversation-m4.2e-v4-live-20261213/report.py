"""Replay verified projections without a provider or persisted natural language answers."""

import json
import sqlite3
from contextlib import closing

import live as l


def replay(root):
    path = root / "session.db"
    l.require(
        (root / "session.db.stop").exists()
        and l.digest(path.read_bytes()) == (root / "sealed.sha256").read_text()
    )
    l.require(
        (root / "scope").read_text() in (l.LOCK + ":B:controlled", l.LOCK + ":B:strict")
    )
    rows = l.preflight()
    manifest = l.read(l.MANIFEST)
    records = []
    for c, z in zip(rows, l.read(l.HERE / "snapshots.json"), strict=True):
        plan = l.lanes.prepare(c["query"], z)
        records.append(
            {
                "id": c["id"],
                "eligible": c["context"] == "OK",
                "stage": "NOT_RUN",
                "scores": l.lanes.evaluate(c, plan),
                **{k: plan[k] for k in ("calls", "reasons", "signals", "gaps")},
            }
        )
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        logs = []
        for i, item in enumerate(db.execute("select * from calls order by id")):
            j = i // 2
            pin = manifest["cases"][j]
            l.require(
                i == item["id"]
                and item["case_id"] == pin["id"]
                and item["hash"] == pin["requests"][i % 2]
                and item["context_hash"] == pin["context"]
                and item["prompt_hash"] == manifest["prompt"]
                and item["prompt_version"] == "cv13-v4"
                and item["model"] == l.MODEL
            )
            logs.append({k: item[k] for k in list(item.keys()) if k != "result"})
            if not i % 2:
                continue
            meta = json.loads(item["diagnostic"] or "{}")
            records[j]["stage"] = meta.get("caseStatus", "STOP")
            if item["result"]:
                l.require(
                    item["done"]
                    and item["status"] == 200
                    and item["response_hash"]
                    and l.digest(item["result"].encode()) == item["result_hash"]
                    and meta["manifest"] == l.LOCK
                    and meta["schema"] == manifest["schema"]
                )
                scores = json.loads(item["result"])
                for k in l.lanes.NAMES:
                    if records[j]["calls"][k]:
                        records[j]["scores"][k] = scores[k]
    return {"cases": records, "summary": l.lanes.summary(records), "logs": logs}
