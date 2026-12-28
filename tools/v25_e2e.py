"""Real provider, synthetic account on isolated V25 only."""
import json, sys
from concurrent.futures import ThreadPoolExecutor
import langgraph_v21_bench as b

if not __debug__ or "--live" not in sys.argv:
    raise SystemExit("Requires --live and assertions")
out = b.ROOT / "docs/08-ai/v25/e2e"
out.mkdir(parents=True, exist_ok=True)
from datetime import date
jobs = []
for i in range(100):
    month = 6+i//4
    start = date(2027+month//12,month%12+1,1+7*(i%4))
    verb = ["Tạo giúp mình","Lập cho tôi","Lên cho mình","Soạn giúp tôi","Tôi muốn tạo"][i%5]
    jobs.append(dict(id=i,start=str(start),frequency=2+(i*5+i//6)%6,
        minutes=[30,40,45,60][(i//6+i)%4],gear=["DB","BW"][i//4%2],
        goal="Tăng cơ" if (i+i//8)%2 else "Giảm cân",
        message=f"{verb} lịch tập và thực đơn trong 7 ngày từ {start:%d/%m/%Y}"))
assert len(set(x["message"] for x in jobs))==100
(out / "inputs.json").write_text(json.dumps(jobs, ensure_ascii=False,indent=2),encoding="utf8")
label = sys.argv[2]
if label not in ("v24","v25","retry25","retry24","last25"):
    raise SystemExit("Unknown run")
path = out / (label + ".jsonl")
done = {json.loads(s)["id"] for s in path.read_text(encoding="utf8").splitlines()} if path.exists() else set()
client = b.client(26 if label.endswith("24") else 25)
import threading
consecutive_failures = threading.Event()
recent = []
def run(i):
    if i in done:
        return
    if consecutive_failures.is_set():
        return
    row = b.one(client,jobs[i],"V25 "+label)
    with b.lock:
        with path.open("a",encoding="utf8") as f:
            f.write(json.dumps(row,ensure_ascii=False)+"\n")
        recent.append(row["stage"]=="chat")
        if len(recent)>=3 and all(recent[-3:]):
            consecutive_failures.set()
        print(i,row["stage"],row.get("http"),flush=True)
with ThreadPoolExecutor(4) as pool:
    list(pool.map(run,list(map(int,sys.argv[3:])) or range(100)))
