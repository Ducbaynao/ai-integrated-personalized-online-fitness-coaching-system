"""In-memory fake provider only. No live entry point, credentials or persistent session."""

import json
from dataclasses import dataclass, field

from app.core.qa_budget import unique
from contract import Reject, checked, envelope

MODEL = "gpt-6-luna"
INPUT = 16384
OUTPUT = 2400
RESERVE = (INPUT + 5 * OUTPUT + 9) // 10


def require(condition, code):
    if not condition:
        raise Reject("STOP", code)


@dataclass
class Fake:
    replies: list
    calls: list = field(default_factory=list)

    def send(self, body):
        self.calls.append(body)
        status, raw = self.replies.pop(0)
        require(status == 200 and len(raw.encode()) <= 65536, "HTTP_SIZE")
        try:
            return json.loads(
                raw, object_pairs_hook=unique, parse_constant=lambda _: int("invalid")
            )
        except (ValueError, RecursionError):
            raise Reject("STOP", "JSON") from None


def unpack(d, n):
    require(
        d["model"] == MODEL
        and d["status"] == "completed"
        and not d.get("error")
        and not d.get("incomplete_details")
        and d.get("service_tier", "default") == "default",
        "PROVIDER",
    )
    u = d["usage"]
    x, y, z = (u[k] for k in ("input_tokens", "output_tokens", "total_tokens"))
    require(
        all(type(v) is int for v in (x, y, z))
        and x == n
        and 0 < y <= OUTPUT
        and x + y == z,
        "USAGE",
    )
    msgs = [i for i in d["output"] if i["type"] != "reasoning"]
    require(len(msgs) == 1, "MESSAGE")
    m = msgs[0]
    require(
        m["type"] == "message"
        and m["role"] == "assistant"
        and m["status"] == "completed"
        and len(m["content"]) == 1
        and m["content"][0]["type"] == "output_text",
        "OUTPUT",
    )
    return m["content"][0]["text"], (x + 5 * y) * 100


@dataclass
class Controlled:
    limit: int = 15
    stopped: bool = False
    reserved: int = 0
    nanos: int = 0
    results: list = field(default_factory=list)

    def run(self, queries, fake, stop=lambda: False):
        require(
            type(fake) is Fake
            and not self.stopped
            and self.limit in (15, 20)
            and len(queries) <= self.limit,
            "SCOPE",
        )
        self.stopped = True
        streak = 0
        for q in queries:
            require(
                not stop()
                and self.reserved + RESERVE + 17034
                <= (60000 if self.limit == 15 else 80000),
                "STOP_QUOTA",
            )
            self.reserved += RESERVE
            body = dict(model=MODEL, **envelope(q))
            n = fake.send(body)["input_tokens"]
            require(type(n) is int and 0 < n <= INPUT and not stop(), "COUNT_STOP")
            raw, cost = unpack(
                fake.send(dict(body, store=False, max_output_tokens=OUTPUT)), n
            )
            self.nanos += cost
            try:
                proposal = checked(raw, q)
            except Reject as exc:
                if exc.stage not in ("CONTRACT_FAIL", "SCHEMA_FAIL"):
                    raise
                self.results.append((exc.stage, exc.code))
                streak += 1
                if streak >= 3:
                    break
            else:
                self.results.append(("VALID", proposal))
                streak = 0
        return self.results


def benchmark(rows, fake, limit=15, stop=lambda: False):
    """Carry labels only on the scoring side of the provider boundary."""
    from compare_v4 import mapping, tables
    from contract import Query

    mapping()
    queries = [Query.model_validate(row["query"]) for row in rows]
    run = Controlled(limit=limit)
    outcomes = []
    for i, (status, value) in enumerate(run.run(queries, fake, stop)):
        if status != "VALID":
            outcomes.append({"index": i, "stage": status, "reason": value})
            continue
        scores = tables(rows[i], value, queries[i])
        verdict = scores["v4"]["status"]
        outcomes.append(
            {
                "index": i,
                "stage": "SEMANTIC_FAIL" if verdict == "FAIL" else verdict,
                "scores": scores,
            }
        )
    return outcomes
