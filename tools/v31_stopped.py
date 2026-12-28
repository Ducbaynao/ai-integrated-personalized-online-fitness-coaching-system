"""Check previously stopped synthetic drafts without modifying the personal calendar."""

import json
from pathlib import Path
import langgraph_v21_bench as b

root = Path("scratch/v31")
from contextlib import closing
with closing(b.client(38)) as c, (root / "stopped.jsonl").open("x", encoding="utf8") as out:
    for i, msg in [
        (24, "thử lại phần ăn"),
        (28, "Bạn làm tiếp phần thực đơn còn thiếu giúp mình nhé"),
    ]:
        cid = json.loads(
            (root / "main" / str(i) / "result.json").read_text(encoding="utf8")
        )["cid"]

        def snapshot():
            return (
                c.get(f"ai/workflows/conversations/{cid}/drafts")
                .raise_for_status()
                .json()[0]
            )

        old = snapshot()
        cp = old["payload"]["agentRecovery"]
        assert cp["stopped"]
        result = (
            c.post(
                f"ai/conversations/{cid}/turns",
                json={"message": msg, "operationKey": b.key()},
            )
            .raise_for_status()
            .json()
        )
        new = snapshot()
        unchanged = all(
            old[k] == new[k] for k in ("draftId", "payload", "revision", "status")
        )
        row = dict(id=i, message=msg, recovery=cp, result=result, unchanged=unchanged)
        print(json.dumps(row, ensure_ascii=False), file=out, flush=True)
        print(
            i,
            unchanged,
            result.get("clarificationQuestion") or result.get("assistantMessage"),
        )
        assert unchanged
