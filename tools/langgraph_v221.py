"""Paid V22.1 benchmark on dedicated synthetic accounts."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor

import langgraph_v21_bench as b
from langgraph_preview import ROOT

out = ROOT / "docs/08-ai/v22.1"
out.mkdir(exist_ok=True)
cases = list(b.jobs())
assert cases == json.loads((out.parent / "v22/inputs.json").read_text(encoding="utf8"))
for i in range(100, 110):
    day = [1, 8, 15, 22][i % 4]
    month = 4 + (i - 100) // 4
    cases.append(
        dict(
            cases[2],
            id=i,
            start=f"2029-{month:02}-{day:02}",
            minutes=[60, 60, 50, 55, 60, 65, 75, 90, 15, 20][i - 100],
            gear="BW" if i in (101, 104) else "DB",
            message=f"Tạo lịch tập và thực đơn 7 ngày từ {day:02}/{month:02}/2029",
        )
    )

for i in range(100,110):
    prior=cases[i]
    cases.append(dict(prior,id=i+10,start=prior["start"].replace("2029","2030"),
                      message=prior["message"].replace("2029","2030")))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", required=True, action="store_true")
    parser.add_argument("--retest", action="store_true")
    parser.add_argument("ids", nargs="*", type=int)
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit("Enable assertions")
    label = "retest221" if args.retest else "main221"
    if args.retest and args.ids and min(args.ids)>=110:
        label = "final221"
    path = out / (label + ".jsonl")
    (out / "inputs.json").write_text(
        json.dumps(cases, ensure_ascii=False, indent=2), encoding="utf8"
    )
    done = (
        {json.loads(s)["id"] for s in path.read_text(encoding="utf8").splitlines()}
        if path.exists()
        else set()
    )
    c = b.client(23, args.retest)

    def run(i):
        row = b.one(c, cases[i], label)
        with b.lock:
            with path.open("a", encoding="utf8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(i, row["stage"], flush=True)

    with ThreadPoolExecutor(4) as pool:
        list(
            pool.map(
                run,
                [
                    i
                    for i in args.ids or [100, 101, *range(100), *range(102, 110)]
                    if i not in done
                ],
            )
        )
