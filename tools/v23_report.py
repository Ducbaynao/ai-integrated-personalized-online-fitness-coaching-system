"""Generate paired report without substituting retries into the primary run."""

import pathlib, json, csv, statistics, collections

root = pathlib.Path(__file__).resolve().parents[1]
src = root / "scratch/v23"
out = root / "docs/08-ai/v23"
out.mkdir(exist_ok=True, parents=True)


def load(label):
    return [json.loads(p.read_bytes()) for p in sorted((src / label).glob("*.json"))]


a, b = load("control"), load("complete")
assert len(a) == len(b) == 100 and all(
    x["q"] == y["q"] and x["expected"] == y["expected"] for x, y in zip(a, b)
)
rows = []
for name, data in [
    ("V22.1", a),
    ("V23", b),
    ("release", load("release")),
    ("verify", load("verify")),
    ("before_fix", load("final")),
    ("fix", load("fix")),
]:
    times = sorted(x["seconds"] for x in data)
    summary = dict(
        n=len(data),
        passed=sum(x["ok"] for x in data),
        calls=sum(x["usage"]["calls"] for x in data),
        local=sum(not x["usage"]["calls"] for x in data),
        tokens=sum(
            (x["usage"]["input_tokens"] or 0) + (x["usage"]["output_tokens"] or 0) for x in data
        ),
        wrong_edit=sum(not x["ok"] and x["decision"]["action"] == "EDIT" for x in data),
        stops=collections.Counter(x["usage"]["stop_reason"] for x in data),
        p50=round(statistics.median(times), 2),
        p95=round(times[int(0.95 * (len(times) - 1))], 2),
    )
    print(name, summary)
    rows.append([name, summary])
with (out / "cases.csv").open("w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f)
    w.writerow(
        [
            "id",
            "message",
            "start",
            "expected",
            "target_for_scoped_action",
            "v221_pass",
            "v23_pass",
            "v221_decision",
            "v23_decision",
        ]
    )
    for x, y in zip(a, b):
        w.writerow(
            [
                x["id"],
                x["q"]["message"],
                x["q"]["today"],
                *x["expected"],
                x["ok"],
                y["ok"],
                *[json.dumps(z["decision"], ensure_ascii=False) for z in (x, y)],
            ]
        )
(out / "summary.json").write_text(json.dumps(dict(rows), indent=2))
for n in ("probe", "probe221", "probeSafe"):
    print(n, len(load(n)), collections.Counter(x["usage"]["stop_reason"] for x in load(n)))
