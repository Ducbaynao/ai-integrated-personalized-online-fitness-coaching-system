import json
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import httpx
import langgraph_v21_bench as b
from langgraph_v21_bench import key, lock, save

if len(sys.argv)<3 or not __debug__:
    raise SystemExit("Specify a new run label and explicit synthetic case IDs. No default paid run.")
label = sys.argv[1]
if not label.isalnum():
    raise SystemExit("Invalid label")
ids = list(map(int, sys.argv[2:]))
if len(set(ids))!=len(ids) or not all(0 <= i < 100 for i in ids):
    raise SystemExit("Specify unique case IDs 0..99")
out = Path("scratch/v364") / label
out.mkdir(exist_ok=True)


def apply(c, t, start):
    month = start[:7]
    m = c.get("planner/months/" + month).raise_for_status().json()
    active = c.get("planner/active-selection").raise_for_status().json()
    body = {
        "expectedVersion": m["version"],
        "templateVersion": t["version"],
        "month": month,
        "timezone": t.get("timezone") or "Asia/Ho_Chi_Minh",
        "commandKey": b.key(),
        "expectedSelectionVersion": active["selectionVersion"] if active["active"] else 0,
        "expectedMonthVersions": {month: m["version"]},
        "scopeMode": "REPLACE_ALL",
        "startDate": start,
        "replaceConfirmed": True,
        "useSuggestedTimes": True,
    }
    end = (date.fromisoformat(start) + timedelta(days=6)).isoformat()[:7]
    if end != month:
        body["expectedMonthVersions"][end] = (
            c.get("planner/months/" + end).raise_for_status().json()["version"]
        )
    return c.post(f"planner/templates/{t['id']}/apply-range", json=body)


def verify(c, job, p, t):
    a = c.get("planner/active-selection").raise_for_status().json()
    assert a["active"] and a["templateId"] == t["id"] and a["appliedStartDate"] == job["start"]
    m = c.get("planner/months/" + job["start"][:7]).raise_for_status().json()
    times = []
    for i in range(7):
        day = date.fromisoformat(job["start"]) + timedelta(days=i)
        if str(day)[:7] != job["start"][:7]:
            m = c.get("planner/months/" + str(day)[:7]).raise_for_status().json()
        day_plan = m["days"][str(day.day)]
        es = p["days"][str(day)]["exercises"]
        ms = p["nutritionPlan"]["days"][str(day)]["meals"]
        assert len(ms) == len(day_plan["meals"]) == 3
        assert sorted((x["title"], x.get("time") or x.get("suggestedTime")) for x in ms) == sorted(
            (x["name"], x["time"]) for x in day_plan["meals"]
        )

        def sig(x):
            return (
                x.get("catalogVariationId") or x.get("displayName") or x.get("name"),
                x["time"],
                int(x["sets"]),
                int(x["count"]),
                x["restSeconds"],
            )

        assert sorted(map(sig, es)) == sorted(map(sig, day_plan["exercises"]))
        times.append(len(es))
    assert sum(bool(n) for n in times) == job["frequency"] - int(job.get("rest", False))
    return {
        "version": m["version"],
        "selection": a["selectionId"],
        "exercises": times,
        "meals": 21,
    }


def one(c, j, label, live=None):
    start = time.monotonic()
    row = {"id": j["id"], "stage": "chat", "ok": False}
    try:
        cid = (
            c.post(
                "ai/conversations",
                json={"actorRole": "STUDENT", "title": label + " " + str(j["id"])},
            )
            .raise_for_status()
            .json()["conversationId"]
        )
        row["cid"] = cid

        def drafts():
            return c.get(f"ai/workflows/conversations/{cid}/drafts").raise_for_status().json()

        for text in [j["message"], j["goal"]]:
            a = (
                c.post(
                    f"ai/conversations/{cid}/turns",
                    json={"message": text, "operationKey": key()},
                )
                .raise_for_status()
                .json()
            )
            row.setdefault("runs", []).append(a["aiRunId"])
            ds = drafts()
            if not ds:
                row["reason"] = a.get("reasonCode")
                return row
            d = ds[0]
            row["stage"] = d["clarification"].get("graphAction", "chat")
            if text == j["message"] and row["stage"] != "ASK_GOAL":
                return row
        equip = (
            {
                "equipment": ["DUMBBELL", "CABLE_MACHINE"],
                "allowBodyweight": True,
                "bodyweightOnly": False,
            }
            if j["gear"] == "DB"
            else {"equipment": [], "bodyweightOnly": True, "allowBodyweight": True}
        )
        for item in [
            {"preferredDaysPerWeek": j["frequency"]},
            {"preferredSessionMinutes": j["minutes"]},
            equip,
            {"noLimitations": True},
        ]:
            if d["status"] == "DRAFT_READY":
                break
            r = (
                c.post(
                    "ai/workflows/drafts/" + d["draftId"] + "/clarify",
                    json={
                        "expectedRevision": d["revision"],
                        "commandKey": key(),
                        "clarificationType": "PROVIDE_RANGE_PREFERENCES",
                        "selection": item,
                    },
                )
                .raise_for_status()
                .json()
            )
            row["stage"] = (r.get("clarification") or {}).get("graphAction") or r.get("status")
            row.setdefault("actions", []).append(row["stage"])
            if r.get("aiRunId"):
                row["runs"].append(r["aiRunId"])
            d = drafts()[0]
            if row["stage"] == "RETRY":
                break
        if d["status"] != "DRAFT_READY" and (
            "ASK_ALLERGY" in str(d.get("clarification"))
            or "allerg" in str(d.get("missingData")).lower()
        ):
            a = (
                c.post(
                    f"ai/conversations/{cid}/turns",
                    json={"message": j["allergy"], "operationKey": key()},
                )
                .raise_for_status()
                .json()
            )
            row["runs"].append(a["aiRunId"])
            d = drafts()[0]
            row["stage"] = (d.get("clarification") or {}).get("graphAction") or d["status"]
        if row["stage"] == "RETRY":
            earlier = d["payload"].get("days")
            a = (
                c.post(
                    f"ai/conversations/{cid}/turns",
                    json=dict(message="thử lại phần ăn", operationKey=key()),
                )
                .raise_for_status()
                .json()
            )
            d = drafts()[0]
            assert not earlier or earlier == d["payload"].get("days")
            row["stage"] = (d.get("clarification") or {}).get("graphAction") or d["status"]
        row["missing"] = d.get("missingData")
        row["draft"] = d["draftId"]
        if d["status"] != "DRAFT_READY":
            return row
        p = d["payload"]
        row["stage"] = "validate_draft"
        row["minutes"] = [
            x["estimatedDurationMinutes"] for _, x in sorted(p["days"].items()) if x["exercises"]
        ]
        assert len(row["minutes"]) == j["frequency"] and all(
            j["minutes"] * 0.8 <= n <= j["minutes"] for n in row["minutes"]
        )
        assert p["combinedRequested"] and len(p["nutritionPlan"]["days"]) == 7
        assert p["preferences"]["temporaryGoal"] == (
            "MUSCLE_GAIN" if j["goal"] == "Tăng cơ" else "WEIGHT_LOSS"
        )
        d = edit(c, j, d, cid, drafts, row)
        p = d["payload"]
        if live:
            c = live
            actual = drafts()[0]
            assert d == actual
        with lock:
            row["stage"] = "save"
            title = label + " " + str(j["id"]) + " " + key()[:6]
            saved = save(c, d, title).raise_for_status().json()
            assert saved["status"] == "SAVED_TO_LIBRARY"
            t = next(
                x
                for x in c.get("planner/templates?includeDated=true").raise_for_status().json()
                if x["name"] == title
            )
            assert t["startDate"] == j["start"]
            row["template"] = t["id"]
            if label.startswith("Test replayChain"):
                # Same seed account already has today's schedule from replayFull.
                row.update(stage="saved_chain", chainVerified=True)
                return row
            row["stage"] = "apply"
            apply(c, t, j["start"]).raise_for_status()
            row["stage"] = "readback"
            row.update(verify(c, j, p, t))
            row.update(ok=True, stage="verified")
    except httpx.HTTPStatusError as e:
        row.update(
            http=e.response.status_code,
            detail=e.response.text[:190],
            stage=e.response.json().get("errorCode", row["stage"]),
            failedAt=row["stage"],
        )
    except Exception as e:  # noqa: BLE001 - retain failed cases in the denominator
        import traceback
        row["error"] = type(e).__name__ + " " + str(e)[:120] + " " + str(traceback.extract_tb(e.__traceback__)[-1].lineno)
    finally:
        row["ms"] = round((time.monotonic() - start) * 1000)
    return row


def scenario(i):
    # Each scenario owns one distinct calendar week. Never overwrite a protected rest date.
    start = date(2028, 1, 1) + timedelta(weeks=i)
    group = next(g for top,g in [(10,"create"),(30,"sessions"),(45,"exercise"),(60,"vision"),
        (70,"meal"),(85,"confirm"),(95,"recovery"),(100,"compound")] if i<top)
    msg = [
        "Lên lịch tập và thực đơn trong 7 ngày cho tôi",
        "Tạo giáo án tập luyện và thực đơn 7 ngày",
        "Soạn cho mình lịch tập và thực đơn 7 ngày",
    ][i % 3]
    return dict(
        id=i,
        start=str(start),
        message=msg + start.strftime(" từ %d/%m/%Y"),
        frequency=7,
        rest=group in ("confirm","recovery") or 20<=i<25,
        gear="DB",
        minutes=60,
        goal="Tăng cơ" if i % 2 else "Giảm cân",
        group=group,
        allergy="Dị ứng hải sản" if i % 4 == 1 else "Không dị ứng",
    )


images={"push":Path("scratch/v35/push.jpg").read_bytes()}


def edit(c, j, d, cid, drafts, row):
    i, g = j["id"], j["group"]
    start = j["start"]
    p = d["payload"]
    key = str(date.fromisoformat(start)+timedelta(days=1))
    results = row["checks"] = []

    def turn(text, expect, image=None):
        nonlocal d
        row["stage"] = expect
        body = dict(message=text, operationKey=b.key())
        if image:
            body["mediaId"] = (
                c.post(
                    "ai/media/exercise-images",
                    files={"file": ("exercise.jpg", images[image], "image/jpeg")},
                )
                .raise_for_status()
                .json()["mediaId"]
            )
        r = c.post(f"ai/conversations/{cid}/turns", json=body).raise_for_status().json()
        reply = r.get("clarificationQuestion") or r.get("assistantMessage") or ""
        after = drafts()[0]
        check = dict(text=text, expected=expect, reply=reply, ok=False)
        results.append(check)
        low = reply.lower()
        assert after["draftId"] == d["draftId"] and after["status"] == "DRAFT_READY"
        if expect in ("move", "meal", "compound"):
            assert after["revision"]==d["revision"]+1
            before, updated = d["payload"], after["payload"]
            for path in ("days","nutritionPlan"):
                old, new = before[path], updated[path]
                if path=="nutritionPlan":
                    old, new = old["days"], new["days"]
                assert old.keys()==new.keys()
                for at in old:
                    if at!=start or (path=="days" and expect=="meal") or (path!="days" and expect=="move"):
                        assert old[at]==new[at]
            if expect!="meal":
                old=before["days"][start]["exercises"]
                new=updated["days"][start]["exercises"]
                def mins(x):
                    h,m = map(int,x["time"].split(":"))
                    return h*60+m
                assert len(old)==len(new) and min(map(mins,new))==16*60
                delta=16*60-min(map(mins,old))
                assert all(mins(y)-mins(x)==delta and dict(x,time=y["time"])==y for x,y in zip(old,new))
            if expect!="move":
                old=before["nutritionPlan"]["days"][start]["meals"]
                new=updated["nutritionPlan"]["days"][start]["meals"]
                assert new[1].get("time",new[1].get("suggestedTime"))=="11:30"
                assert old[0]==new[0] and old[2]==new[2] and old[1]["items"]==new[1]["items"]
        elif expect in ("commit","rest"):
            assert after["revision"] == d["revision"]+1
            days = after["payload"]["days"]
            assert after["payload"]["nutritionPlan"]["days"] == p["nutritionPlan"]["days"]
            assert all(days[k]==v for k,v in p["days"].items() if k!=key)
            day=days[key]
            if expect=="rest":
                assert day["isRestDay"] and not day["exercises"]
            else:
                es=day["exercises"]
                assert sorted(x["displayName"] for x in es)==sorted(wanted)
                assert len({x["sessionId"] for x in es})==1
                assert all(x["sets"]==1 for x in es)
        else:
            assert after["revision"]==d["revision"] and after["payload"]==d["payload"]
            if expect=="rest_preview":
                assert key in low and "nghỉ" in low and "xác nhận" in low
            if expect=="date":
                assert "ngày" in low and "?" in low 
            if expect=="vision":
                assert any(w in low for w in ("hít đất","push up","push-up","chống đẩy"))
            if expect=="preview":
                assert key in low and "đồng ý" in low and ("push up" if wanted[-1]=="Push Up" else "jump rope") in low
            if expect=="cancel":
                assert "hủy" in low or "giữ nguyên" in low
        check["ok"]=True
        d=after

    day = date.fromisoformat(key).strftime("%d/%m/%Y")
    if g=="create":
        return d
    if g=="compound":
        turn("Dời buổi tập đầu tiên sang 16h, tiện đổi bữa trưa ngày đầu sang 11h30 nhé.",g)
        return d
    if g=="meal":
        turn("Dời bữa trưa ngày đầu sang 11h30 nhé.",g)
        return d
    if 10<=i<20:
        turn("Dời buổi tập đầu tiên sang 16h nhé.","move")
        return d
    if g=="recovery":
        turn("Tôi muốn nghỉ tập một ngày","date")
        turn(day,"rest_preview")
        turn("Hủy đề xuất","cancel")
    msg=["{} tôi bận nghỉ nhé","Cho mình nghỉ tập vào {}","Mình muốn bỏ lịch tập {}",
         "Hủy lịch tập {} giúp mình","Nghỉ tập {}"][i%5].format(day)
    turn(msg,"rest_preview")
    if g=="confirm" and i%3==0:
        turn("giữ nguyên thực đơn","rest_preview")
    turn(["có","Ừ đúng rồi","Đồng ý","Cứ thế đi bạn","Xác nhận nghỉ tập"][i%5],"rest")
    if j["rest"]:
        return d
    wanted=[]
    if g!="vision" or i>=55:
        wanted.append("Nhảy dây")
        turn(["Thêm bài nhảy dây vào {} cho tôi","Bổ sung nhảy dây vào {} nhé","Thêm nhảy dây cho mình vào {}"][i%3].format(day),"preview")
        turn(["Đồng ý thêm, tôi có dây nhảy","Tôi đã có dây nhảy rồi, đồng ý!",
              "Tôi đồng ý, tôi có dây nhảy."][i%3],"commit")
    if g=="vision":
        turn("Đây là bài gì?","vision","push")
        wanted.append("Push Up")
        ref=["bài này","động tác trong ảnh","bài vừa nhận diện","bài trong hình","động tác này"][i%5]
        turn("Thêm "+ref+" vào "+day,"preview")
        turn("có","commit")
    row["targets"]={key:wanted}
    return d


halt = threading.Event()
early_failures = 0
progress_lock = threading.Lock()


def run(i):
    global early_failures
    if halt.is_set():
        return
    j = scenario(i)
    dest = out / str(i)
    dest.mkdir()

    def capture(r):
        r.read()
        with (dest / "trace.jsonl").open("a", encoding="utf8") as f:
            print(
                json.dumps(
                    [
                        r.request.url.path,
                        "multipart"
                        if r.request.url.path.endswith("/exercise-images")
                        else r.request.content.decode(),
                        r.status_code,
                        r.text,
                    ],
                    ensure_ascii=False,
                ),
                file=f,
            )

    with httpx.Client(
        base_url=url,
        headers={"Authorization": auth},
        timeout=155,
        trust_env=False,
        event_hooks={"response": [capture]},
    ) as c:
        row = one(c,j,"Test "+label)
    row["job"] = j
    (dest / "result.json").write_text(json.dumps(row, ensure_ascii=False), encoding="utf8")
    with progress_lock:
        early_failures = early_failures + 1 if row["stage"] == "chat" and not row["ok"] else 0
        if row["stage"] == "WF_PROVIDER_RATE_LIMITED" or early_failures >= 4:
            print("Paused due to provider limit or repeated initial failures", flush=True)
            halt.set()
    print(i, row["stage"], row.get("error", ""), flush=True)


for k in range(0, len(ids), 20):
    if halt.is_set():
        break
    c=b.client(51)
    auth, url = c.headers["Authorization"], c.base_url
    c.close()
    with ThreadPoolExecutor(7) as pool:
        list(pool.map(run, ids[k : k + 20]))
