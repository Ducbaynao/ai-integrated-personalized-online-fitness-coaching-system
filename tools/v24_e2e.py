"""Real provider, synthetic account on isolated V24 only."""
import json, sys
from concurrent.futures import ThreadPoolExecutor
import langgraph_v21_bench as b

if not __debug__ or "--live" not in sys.argv:
    raise SystemExit("Requires --live and assertions")
out = b.ROOT / "docs/08-ai/v24/e2e"
out.mkdir(parents=True, exist_ok=True)
jobs = list(b.jobs())
(out / "inputs.json").write_text(json.dumps(jobs, ensure_ascii=False,indent=2),encoding="utf8")
label = sys.argv[2]
if label not in ("first", "fixed", "release", "releasecheck"):
    raise SystemExit("Unknown run")
path = out / (label + ".jsonl")
done = {json.loads(s)["id"] for s in path.read_text(encoding="utf8").splitlines()} if path.exists() else set()
client = b.client(25, True) if label.startswith("release") else b.client(24, label != "first")
def run(i):
    if i in done:
        return
    row = b.one(client,jobs[i],"V24 "+label)
    with b.lock:
        with path.open("a",encoding="utf8") as f:
            f.write(json.dumps(row,ensure_ascii=False)+"\n")
        print(i,row["stage"],row.get("http"),flush=True)
with ThreadPoolExecutor(5) as pool:
    list(pool.map(run,list(map(int,sys.argv[3:])) or range(100)))
