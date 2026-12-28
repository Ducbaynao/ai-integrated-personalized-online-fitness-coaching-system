"""Read-only cross-check of LangGraph handoffs for synthetic benchmark conversations."""

import hashlib
import json
from collections import Counter

import ormsgpack
import psycopg
from dotenv import dotenv_values
from langgraph_preview import KEYS, ROOT, dsn, execute_sql

OUT = ROOT / "docs/08-ai/v22"


def check(label, db):
    rows = [
        json.loads(s)
        for s in (OUT / (label + ".jsonl")).read_text(encoding="utf8").splitlines()
    ]
    refs = {r["cid"]: r for r in rows}
    assert len(refs) == len(rows)
    sql = """select conversation_id,concat_ws('|',actor_id,subject_id,coalesce(coaching_period_id::text,'null'),coalesce(source_turn_id,id))
           from fitness.ai_workflow_drafts where actor_role='STUDENT'"""
    threads = {}
    for s in execute_sql(sql, db).splitlines():
        cid, key = s.split("|", 1)
        if cid in refs:
            threads[hashlib.sha256(key.encode()).hexdigest()] = refs[cid]["id"]
    assert len(threads) == len(rows)
    events = {i: [] for i in threads.values()}
    lengths = Counter()
    action_counts = Counter()
    with psycopg.connect(dsn(dotenv_values(KEYS))) as conn:
        for thread, blob in conn.execute(
            """
            select thread_id,blob from checkpoint_blobs where channel='working' and type='msgpack'
            and thread_id=any(%s) order by thread_id,version
        """,
            (list(threads),),
        ):
            memo = ormsgpack.unpackb(bytes(blob))
            steps = memo["steps"]
            if "actions" in memo:
                assert (
                    1 <= len(memo["actions"]) <= 6
                    and memo["actions"][-1] == steps[-1]["action"]
                )
                action_counts[len(memo["actions"])] += 1
            assert 1 <= len(steps) <= 6
            lengths[len(steps)] += 1
            step = steps[-1]
            for key, status in [("ready", "READY"), ("dispatch", "RUNNING")]:
                assert set(memo[key]) == {
                    k.upper() for k, v in step["tasks"].items() if v == status
                }
            events[threads[thread]].append(step["action"])
    summary = {
        "cases": len(rows),
        "withMemory": sum(bool(v) for v in events.values()),
        "actionDepth": dict(action_counts),
        "depth": dict(lengths),
        "actions": Counter(a for seq in events.values() for a in seq),
    }
    print(label, summary)
    (OUT / (label + "-memory.json")).write_text(
        json.dumps({**summary, "events": events}, indent=2, sort_keys=True),
        encoding="utf8",
    )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Require assertions")
    for name, database in [
        ("final22", "gymstar_e2e_22"),
        ("retest22", "gymstar_e2e_retest22"),
    ]:
        if (OUT / (name + ".jsonl")).exists():
            check(name, database)
