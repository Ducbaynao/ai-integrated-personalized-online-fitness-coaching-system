# isort: skip_file
import recovery as r

"""Replay sealed QA data only. No calls to provider."""

import json
import sqlite3
from contextlib import closing

import score
from probe import probe

import adaptive


def events(root):
    if not root.exists():
        return {}, []
    path = root / "session.db"
    r.require(
        (root / "session.db.stop").exists()
        and r.digest(path.read_bytes()) == (root / "sealed.sha256").read_text()
    )
    signature = (root / "scope").read_text().split(":")
    r.require(signature[0] == r.LOCK and signature[1] in ("A", "B"))
    rows = r.preflight()[int(signature[1] == "A") :]
    answers = {}
    logs = []
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        for i, c in enumerate(db.execute("select * from calls order by id")):
            row = rows[i // 2]
            r.require(
                c["id"] == i
                and c["hash"] == r.digest(r.canonical(row)[i % 2])
                and c["model"] == r.MODEL
                and c["case_id"] == row["id"]
                and c["context_hash"] == r.context(row)
                and c["prompt_version"] == r.v3.VERSION
                and c["prompt_hash"] == r.digest(r.v3.INSTRUCTIONS.encode())
            )
            meta = json.loads(c["diagnostic"] or "{}")
            if "stage" in meta:
                meta["validation_stage"] = meta.pop("stage")
            logs.append(
                {
                    **{k: c[k] for k in dict(c) if k not in ("result", "diagnostic")},
                    "schema": r.v3.VERSION,
                    **meta,
                }
            )
            if c["result"]:
                r.require(
                    i % 2
                    and c["done"]
                    and c["status"] == 200
                    and c["response_hash"]
                    and r.digest(c["result"].encode()) == c["result_hash"]
                )
                value = json.loads(c["result"])
                value["slots"] = [tuple(v) for v in value["slots"]]
                answers[row["id"]] = value
    return answers, logs


def compare(root):
    rows = r.preflight()
    answers, logs = events(root)
    snapshots = probe(r.orig.read(r.OLD / "inputs.json"))
    cases = []
    for row, z in zip(rows, snapshots, strict=True):
        r.require(z["query"] == row["query"] and not z["hybrid"]["called"])
        a = score.project(z["parser"])
        b = answers.get(row["id"])
        c = b if a["intent"] == "UNKNOWN" else a
        d = score.project(z["hybrid"]["intent"], z["hybrid"])
        reason, trigger, base = adaptive.route(z["query"], a, z["hybrid"])
        e = adaptive.combine(base, b) if trigger else base
        lanes = {
            k: score.evaluate(row, v)
            for k, v in zip("ABCDE", (a, b, c, d, e), strict=True)
        }
        cases.append(
            {
                "id": row["id"],
                "eligible": row["context"] == "OK",
                "reason": reason,
                "trigger": trigger,
                **lanes,
            }
        )
    lanes = {}
    for name in "ABCDE":
        metrics = score.summary([c[name] for c in cases])
        eligible = [c for c in cases if c["eligible"]]
        valid = [c for c in eligible if "match" in c[name]]
        metrics.update(
            eligible=len(eligible),
            scored=len(valid),
            passed=sum(c[name]["status"] == "PASS" for c in valid),
            regressions=sum(
                c["A"]["status"] == "PASS" and c[name]["status"] == "FAIL"
                for c in valid
            ),
            improvements=sum(
                c["A"]["status"] == "FAIL" and c[name]["status"] == "PASS"
                for c in valid
            ),
        )
        metrics["triggerCount"] = sum(
            {
                "A": False,
                "B": True,
                "C": c["A"]["predicted"]["intent"] == "UNKNOWN",
                "D": False,
                "E": c["trigger"],
            }[name]
            for c in cases
        )
        metrics["avoided"] = len(cases) - metrics["triggerCount"]
        metrics["coverage"] = len(valid) / len(eligible)
        metrics["eligibleAccuracy"] = (
            metrics["passed"] / len(eligible) if logs and len(logs) == 40 else None
        )
        lanes[name] = metrics
    return {
        "cases": cases,
        "metrics": lanes,
        "diagnostics": logs,
        "requests": len(logs),
        "valid": len(answers),
        "generated": len(logs) // 2,
        "usageNanos": sum(l.get("usage_usd_nanos", 0) for l in logs),
        "reservedMicro": sum(l["reserved"] for l in logs),
    }


if __name__ == "__main__":
    target = r.HERE / ("sealed-report.json" if r.LIVE.exists() else "offline.json")
    with target.open("x", encoding="utf8") as out:
        json.dump(compare(r.LIVE), out, ensure_ascii=False, indent=2)
