"""Project the original 16 fixtures onto a flag-free decision boundary."""

import ast
import json

import live
from signals import decide


def compare():
    tree = ast.parse((live.V / "pilot.py").read_text(encoding="utf8"))
    rows = []
    for test in next(n.iter.elts for n in ast.walk(tree) if isinstance(n, ast.For)):
        text, intent, domain, flag = ast.literal_eval(test)
        q = {"message": text, "pending": False, "domain": domain}
        p = {
            "intent": intent,
            "domain": domain,
            "scope": "UNKNOWN",
            "negated": False,
            "correction": False,
            "slots": [],
            "clarify": False,
        }
        auto = decide(q, p)
        d = {
            "reason": "UPDATE_WITHOUT_TARGET" if intent == "UPDATE" else "OK",
            "availability": {"windows": []},
        }
        if flag:
            d[flag] = True

        def category(call, base):
            return "semantic" if call else "ask" if base["clarify"] else "parser"

        row = {
            "text": text,
            "auto": category(auto["call"], auto["base"]),
            "signals": auto["signals"],
            "reason": auto["reason"],
        }
        for k, fn in (
            ("E", live.lanes.adaptive.route),
            ("E2_fixture", live.lanes.compare_v4.route),
        ):
            _, call, base = fn(q, p, d)
            row[k] = category(call, base)
        rows.append(row)
    return rows


if __name__ == "__main__":
    print(json.dumps(compare(), ensure_ascii=False, indent=2))
