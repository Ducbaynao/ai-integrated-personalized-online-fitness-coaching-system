"""Reconcile synthetic drafts with the applied history using V22 invariants."""

import json
from collections import Counter
from statistics import median

from langgraph_preview import STATE
from langgraph_v21_report import execute_sql, q, verify
from langgraph_v221 import cases, out


def audit(label, db, log):
    rows = [
        json.loads(s)
        for s in (out / (label + ".jsonl")).read_text(encoding="utf8").splitlines()
    ]
    assert len({r["id"] for r in rows}) == len(rows)
    patterns = dict(
        s.split("|")
        for s in execute_sql(
            "select id,movement_pattern from fitness.exercises", db
        ).splitlines()
    )
    records = {
        x["template"]: x
        for x in map(
            json.loads,
            execute_sql(q + f" where t.name like '{label} %'", db).splitlines(),
        )
    }
    import langgraph_v22_memory as memory
    memory.OUT = out
    memory.check(label,db)
    history=json.loads((out/(label+"-memory.json")).read_text(encoding="utf8"))["events"]
    results = []
    for row in sorted(rows, key=lambda r: r["id"]):
        i = row["id"]
        if row["stage"] not in ("readback", "verified"):
            results.append({"id": i, "error": row["stage"]})
            continue
        assert history[str(i)][-1]=="COMPLETE"
        x = records[row["template"]]
        check = verify(
            dict(cases[i], checkPhases=cases[i]["minutes"] >= 50), row, x, patterns
        )
        assert row["ok"] == (check["changedTimes"] == 0)
        results.append(check)
    events = (
        (STATE / log)
        .read_text(encoding="utf8", errors="replace")
        .split("Application startup complete.")[1 if label=="retest221" else -1]
    )
    trace = [
        s
        for s in events.splitlines()
        if s.startswith(("stage=V21_", "stage=V22_", "stage=workout_", "stage=V221_"))
    ]
    (out / (label + "-trace.txt")).write_text("\n".join(trace), encoding="utf8")
    for name, part in [("paired", False), ("extra", True)]:
        group = [r for r in results if (r["id"] >= 100) == part]
        if not group:
            continue
        ids = {r["id"] for r in group if not r.get("error") and not r.get("quality")}
        raw = [r for r in rows if (r["id"] >= 100) == part]
        summary = {
            "cases": len(raw),
            "verified": len(ids),
            "strict": sum(r["ok"] for r in raw),
            "medianMs": median(r["ms"] for r in raw),
            "stages": dict(Counter(r["stage"] for r in raw)),
            "failed": [r["id"] for r in group if r["id"] not in ids],
        }
        print(label, name, summary)
        (out / (label + "-" + name + ".json")).write_text(
            json.dumps(dict(summary, checks=group), indent=2), encoding="utf8"
        )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable assertions")
    audit("main221", "gymstar_e2e_221", "ai-v21-bench221.log")
    if (out / "retest221.jsonl").exists():
        audit("retest221", "gymstar_e2e_check221", "ai-v21-check221.log")
    if (out / "final221.jsonl").exists():
        audit("final221", "gymstar_e2e_check221", "ai-v21-check221.log")
