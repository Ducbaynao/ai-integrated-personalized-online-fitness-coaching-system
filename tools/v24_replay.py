"""Synthetic, opt-in LangGraph replay. Keep raw traces outside the repository index."""

import asyncio, contextvars, datetime as dt, json, os, pathlib, sys, time, dataclasses, functools
from dotenv import dotenv_values
import httpx

root = pathlib.Path(__file__).resolve().parents[1]
ai = root / "services/ai-service"
sys.path.insert(0, str(ai))
os.chdir(ai)
label = sys.argv[1]
assert label in ("v23","v24","fix24","final24","release24","extra23","guard24") and "--live" in sys.argv
os.environ["AI_AGENT_V24_ENABLED"] = str(label not in ("v23","extra23")).lower()
for n in "2 4 5 6 7 8 14 16 17 18 19 20 21 22 221".split():
    os.environ["AI_AGENT_V" + n + "_ENABLED"] = "true"
os.environ.update(
    AI_AGENT_V23_ENABLED=str(
        label not in ("baseline", "control", "probe221", "transport221")
    ).lower(),
    OPENAI_API_KEY=dotenv_values(".env")["OPENAI_API_KEY"],
    F01_PROVIDER="openai",
    LANGSMITH_TRACING="false",
)
from app.agent_v2 import dialogue_v7 as d

out = root / "scratch/v24" / label
out.mkdir(exist_ok=True, parents=True)
current = contextvars.ContextVar("events")


def enc(x):
    if hasattr(x, "model_dump"):
        return x.model_dump(mode="json")
    if dataclasses.is_dataclass(x):
        return dataclasses.asdict(x)
    return str(x)


def event(name, obj):
    current.get().append(json.loads(json.dumps([name, time.monotonic(), obj], default=enc)))


def watch(fn):
    @functools.wraps(fn)
    def wrapped(*args, **kwargs):
        event(fn.__qualname__ + ".in", [args, kwargs])
        try:
            r = fn(*args, **kwargs)
        except Exception as e:
            event(fn.__qualname__ + ".error", str(e))
            raise
        event(fn.__qualname__ + ".out", r)
        return r

    return wrapped


for mod, names in [
    (d, "authorize recall supervise _patch"),
    (d.edit_graph, "supervise"),
    (d.edit_parser, "extract_v5"),
    (d.semantic_v7, "_decode"),
    (d.repair, "validate_candidate"),
    (d.repair.RepairState, "reflect"),
]:
    for name in names.split():
        setattr(mod, name, watch(getattr(mod, name)))
d._graph = d.compile_graph()
orig = httpx.AsyncClient.__init__


async def before(req):
    assert req.url.host == "api.openai.com"
    event("request", req.content.decode())


async def after(res):
    event("response", [res.status_code, (await res.aread()).decode()])


def init(self, *a, **kw):
    orig(self, *a, **kw)
    self.event_hooks["request"].append(before)
    self.event_hooks["response"].append(after)


httpx.AsyncClient.__init__ = init


def case(i):
    start = dt.date(2028, 3, 3) + dt.timedelta(days=i * 3)
    dates = [start + dt.timedelta(days=k) for k in range(7)]
    day = dates[(i * 5 + 1) % 7]
    wd = ["thứ hai", "thứ ba", "thứ tư", "thứ năm", "thứ sáu", "thứ bảy", "chủ nhật"][day.weekday()]
    if i % 2 and day.weekday() != 6:
        wd = "thứ " + str(day.weekday() + 2)
    text, expected = [
        ("Kiểm tra giờ tập cũ và mới giúp mình","RETRY"),
        ("lên thêm thực đơn cho tôi","RETRY"),
        ("thì kiểm tra giờ đi","RETRY"),
        ("Bổ sung phần ăn uống vào giáo án này","RETRY"),
        ("Cho xem bản nháp thôi nhé","SHOW"),
        ("Cho mình xem lại giáo án","SHOW"),
        ("@ nghỉ buổi tập giúp tôi","SKIP_WORKOUT"),
        ("Chuyển giờ tập @ sang 18:30","MOVE_WORKOUT"),
        ("Bỏ thực đơn ngày @ nhé","SKIP_MEALS"),
        ("Xin bỏ buổi tập hôm "+day.strftime("%d/%m"),"SKIP_WORKOUT"),
        ("Hủy buổi tập hôm @ giúp em, vẫn giữ bữa ăn","SKIP_WORKOUT"),
        ("Dời buổi tập @ tới 18:30 giúp mình nhé","MOVE_WORKOUT"),
    ][i//10]
    q = d.DialogueRequest(
        message=text.replace("@", wd),
        today=start,
        context="BOTH",
        collecting=False,
        missing=[],
        pendingScope=None,
        canRemember=True,
        allowModel=True,
        role="STUDENT",
        media="NONE",
        durationDays=7,
        startDate=start,
        currentFrequency=7,
        memory=dict(
            facts=dict(
                preferredDaysPerWeek=7, preferredSessionMinutes=45, temporaryGoal="MUSCLE_GAIN"
            ),
            openTasks=[],
            workoutDates=list(map(str, dates)),
            recentTurns=["Tạo lịch tập kèm thực đơn 7 ngày", "Tăng cơ", "Không dị ứng"],
            maxCalls=2,
            timeoutMs=8000,
        ),
    )
    if i < 50:
        q.context="WORKOUT"
        q.pendingScope="BOTH"
        q.collecting=True
        q.missing=["WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN","PROVIDE_RANGE_PREFERENCES"]
        q.memory["openTasks"]=["WORKOUT","MEALS"]
        q.memory["lastQuestion"]="Bạn đã có lịch tập ngày "+str(day)+". Cần kiểm tra trùng giờ."
        if label=="v23":
            q.memory.pop("workoutDates")
    return q, expected, str(day)


sem = asyncio.Semaphore(5)


async def run(i):
    path = out / f"{i:03}.json"
    if path.exists():
        return
    async with sem:
        q, k, date = case(i)
        t = d.PlannerTrace()
        events = []
        current.set(events)
        start = time.monotonic()
        if label.startswith("probe"):
            proposal = await d.semantic_v7.plan(q, q.memory, t)
            path.write_text(
                json.dumps(
                    dict(q=q, proposal=proposal, usage=t, events=events),
                    ensure_ascii=False,
                    default=enc,
                ),
                encoding="utf8",
            )
            return
        r, _ = await d.dialogue(q, usage=t)
        ops = r.operations or []
        ok = (
            r.action == "EDIT"
            and len(ops) == 1
            and ops[0].kind == k
            and str(ops[0].date) == date
            and (k != "MOVE_WORKOUT" or ops[0].time == "18:30")
        )
        if k == "KEEP":
            ok = r.action in ["ASK", "SHOW", "INFO"] and not ops
        if k == "RESCHEDULE":
            ok = r.action == k and dt.date.fromisoformat(date).strftime(
                "%A"
            ).upper() in r.slots.get("unavailableWeekdays", [])
        if k in ("SHOW","RETRY"):
            ok = r.action == k
        path.write_text(
            json.dumps(
                dict(
                    id=i,
                    q=q,
                    expected=[k, date],
                    decision=r,
                    usage=t,
                    seconds=time.monotonic() - start,
                    ok=ok,
                    events=events,
                ),
                ensure_ascii=False,
                default=enc,
            ),
            encoding="utf8",
        )
        print(i, r.action, t.calls, ok, flush=True)


async def main():
    ids = (
        range(60, 70)
        if label.startswith("probe")
        else [42, *range(70, 80)]
        if label == "fix"
        else range(100)
    )
    if label == "verify":
        ids = range(80, 100)
    if label == "transport221":
        ids = [
            x["id"]
            for p in (out.parent / "control").glob("*.json")
            if (x := json.loads(p.read_bytes()))["usage"]["stop_reason"] == "TRANSPORT"
        ]
    if label == "release24":
        ids = range(120)
    if label == "guard24":
        ids = range(110,120)
    if label == "extra23":
        ids = range(100,120)
    await asyncio.gather(*(run(i) for i in ids))


asyncio.run(main())
