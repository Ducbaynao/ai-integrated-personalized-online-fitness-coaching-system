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

label = sys.argv[1]
out = Path("scratch/v33") / label
out.mkdir(exist_ok=False)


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
    assert sum(bool(n) for n in times) == job["frequency"]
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
        row["error"] = type(e).__name__ + " " + str(e)[:120]
    finally:
        row["ms"] = round((time.monotonic() - start) * 1000)
    return row


def scenario(i):
    start = date(2027, 2, 6) + timedelta(weeks=i)
    group = i % 10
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
        gear="DB",
        minutes=60,
        goal="Tăng cơ" if i % 2 else "Giảm cân",
        group=group,
        allergy="Dị ứng hải sản" if i % 4 == 1 else "Không dị ứng",
    )


import hashlib

source = b.client(38, True)
images = {}
for name, id_, digest in [
    ("lat", "1cf4ee3c-dae2-45f3-b032-c7318769d48a", "cdb40646"),
    ("squat", "d178e5a1-c0fb-438c-86ba-6f9d58145092", "4765fefe"),
]:
    photo = source.get("ai/media/exercise-images/" + id_ + "/bytes").raise_for_status().content
    assert hashlib.sha256(photo).hexdigest().startswith(digest)
    images[name] = photo
source.close()


def edit(c, j, d, cid, drafts, row):
    i, g = j["id"], j["group"]
    start = j["start"]
    p = d["payload"]
    key = start
    if label.startswith("replay"):
        start = key = "2026-12-26"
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
        if expect == "commit":
            assert after["revision"] == d["revision"] + 1
            days = after["payload"]["days"]
            assert after["payload"]["nutritionPlan"]["days"] == p["nutritionPlan"]["days"]
            for day, v in p["days"].items():
                if day not in targets:
                    assert days[day] == v
                    continue
                before = v["exercises"]
                now = days[day]["exercises"]
                ids = {x["itemId"] for x in before}

                def stable(x):
                    return {k: v for k, v in x.items() if k not in ("time", "sequenceNumber")}

                assert [stable(x) for x in now if x["itemId"] in ids] == [stable(x) for x in before]
                assert now[0]["time"] == before[0]["time"]
                extra = [x for x in now if x["itemId"] not in ids]
                assert sorted(x["displayName"] for x in extra) == sorted(targets[day])
                assert all(
                    x["sets"] == 1 and x["sessionId"] == before[0]["sessionId"] for x in extra
                )
        else:
            assert after["revision"] == d["revision"] and after["payload"] == d["payload"]
            if image:
                assert "squat" in low
            if expect == "preview" and "ngày/tháng" in low and "thứ" in text and "/" not in text:
                # Keep the original ambiguous turn. Reply with a full explicit date.
                check.update(expected="date", ok=True)
                return turn(
                    text.replace(when(key), date.fromisoformat(key).strftime("%d/%m/%Y")), expect
                )
            if expect == "preview":
                assert "đồng ý" in low or "xác nhận" in low
                for day, names in targets.items():
                    assert day in low or date.fromisoformat(day).strftime("%d/%m/%Y") in low
                    for n in names:
                        assert (
                            "squat" in low
                            if n == "Air Squat"
                            else "jump rope" in low or "nhảy dây" in low
                        )
                if not squat:
                    assert "squat" not in low
                if not rope:
                    assert "jump rope" not in low and "nhảy dây" not in low
            if expect == "read":
                assert any(x["displayName"].lower() in low for x in p["days"][key]["exercises"])
            if expect == "cancel":
                assert any(k in low for k in ["giữ nguyên", "hủy", "không thêm", "chưa sửa"])
            if expect == "date":
                assert "ngày" in low and "?" in low
        check["ok"] = True
        d = after

    replay = label.startswith("replay")
    hold = i >= 70
    squat = g in (0, 2, 3, 5, 6, 8, 9)
    rope = g not in (2, 3, 8)
    if squat and not replay:
        key = next(
            day
            for day, v in sorted(p["days"].items())
            if not any(x["displayName"] == "Air Squat" for x in v["exercises"])
            and sum(x["sets"] for x in v["exercises"]) <= 20 - (2 if rope and g != 6 else 1)
        )

    def when(day):
        t = date.fromisoformat(day)
        return (
            t.strftime("%d/%m/%Y")
            if i // 10 % 2
            else ("thứ " + str(t.weekday() + 2) if t.weekday() < 6 else "chủ nhật")
        )

    day = when(key)
    other = next(t for t in sorted(p["days"]) if t != key)
    targets = {key: ["Air Squat"] if squat else []}
    if rope:
        targets.setdefault(other if g == 6 else key, []).append("Nhảy dây")
    row["targets"] = targets
    if g not in (5, 7):
        turn("đây là bài gì" if not hold else "Nhận diện giúp mình động tác này", "vision", "squat")
    if g == 4:
        targets = {key: ["Air Squat"]}
        squat, rope = True, False
        key = next(
            t
            for t, v in sorted(p["days"].items())
            if not any(x["displayName"] == "Air Squat" for x in v["exercises"])
        )
        day = when(key)
        targets = {key: ["Air Squat"]}
        turn(f"Thêm bài trong ảnh vào {day} giúp mình", "preview")
        turn("Thôi hủy đề xuất thêm bài đó nhé", "cancel")
        squat, rope = False, True
        targets = {key: ["Nhảy dây"]}
        row["targets"] = targets
    if g == 7:
        turn("Mình muốn thêm bài nhảy dây", "date")
    templates = (
        [
            "thêm bài tập này và bài nhảy dây vào {} cho tôi",
            "thêm bài nhảy dây vào {} cho tôi",
            "thêm bài squat vào {} cho tôi",
            "Cho bài trong hình vào buổi {} nhé",
            "Vậy thêm riêng nhảy dây vào {}",
            "Thêm squat và nhảy dây vào buổi tập {}",
            "Thêm squat vào {} và nhảy dây vào " + when(other),
            "Bổ sung nhảy dây vào {} nhé",
            "Đưa động tác vừa nhận diện vào {}",
            "Buổi {} thêm cả nhảy dây lẫn động tác trong ảnh",
        ]
        if not hold
        else [
            "Gộp động tác trên với nhảy dây vào lịch tập {} giúp mình",
            "Riêng {} cho mình tập thêm nhảy dây",
            "Bổ sung squat cho ngày {} nhé",
            "Mình muốn tập thêm động tác trong ảnh vào {}",
            "Đổi ý rồi, thêm nhảy dây cho {} thôi",
            "Ngày {} thêm hai bài giúp mình, squat với nhảy dây",
            "Nhảy dây thêm vào " + when(other) + ", còn squat thêm vào {}",
            "Ngày {} ấy, thêm nhảy dây cho mình",
            "Thêm động tác bạn nhận ra trên hình cho buổi {}",
            "Cho mình tập thêm nhảy dây cùng bài trong hình vào {}",
        ]
    )
    if label.startswith("replayChain"):
        targets = {key: ["Air Squat", "Nhảy dây"]}
        squat, rope = True, True
        turn(templates[0].format(day), "preview")
        targets = {key: ["Air Squat"]}
        rope = False
        turn(templates[2].format(day), "preview")
        targets = {key: ["Nhảy dây"]}
        row["targets"] = targets
        squat, rope = False, True
        turn(templates[1].format(day), "preview")
    else:
        turn(templates[g].format(day), "preview")
    if g == 8:
        turn(f"Hôm {day} mình tập những bài gì?", "read")
    turn(
        ("Đồng ý thêm, tôi có dây nhảy" if rope else "Tôi đồng ý thêm bài")
        + (" vào " + day if g in (3, 5) else ""),
        "commit",
    )
    return d


halt = threading.Event()
early_failures = 0
progress_lock = threading.Lock()


def run(i):
    global early_failures
    if halt.is_set():
        return
    j = scenario(i)
    if label.startswith("replay"):
        j.update(
            goal="Tăng cơ",
            start="2026-12-25",
            allergy="Dị ứng hải sản",
            message="lên cho tôi lịch tập và thực đơn trong 7 ngày",
        )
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
        if label.startswith("basecontinue"):
            # A previous harness required all timestamps unchanged after insertion.
            # Re-check the actual prior conversation and finish the original draft.
            src = Path("scratch/v33/baseretry") / str(i)
            old = json.loads((src / "result.json").read_text(encoding="utf8"))
            assert old["stage"] == "commit" and old["job"] == j
            history = (src / "trace.jsonl").read_text(encoding="utf8")
            lines = iter(history.splitlines())
            (dest / "trace.jsonl").write_text(history, encoding="utf8")

            class Resume:
                def replay(self, path):
                    entry = json.loads(next(lines))
                    assert entry[0].endswith(path) and entry[2] < 300
                    return httpx.Response(
                        entry[2], text=entry[3], request=httpx.Request("GET", url)
                    )

                def get(self, path, *a, **kw):
                    return self.replay(path)

                def post(self, path, *a, **kw):
                    return self.replay(path)

            row = one(Resume(), j, "Test " + label, live=c)
            row["ms"] += old["ms"]
            row["continuedFrom"] = "baseretry"
        else:
            row = one(c, j, "Test " + label)
    row["job"] = j
    (dest / "result.json").write_text(json.dumps(row, ensure_ascii=False), encoding="utf8")
    with progress_lock:
        early_failures = early_failures + 1 if row["stage"] == "chat" and not row["ok"] else 0
        if row["stage"] == "WF_PROVIDER_RATE_LIMITED" or early_failures >= 4:
            print("Paused due to provider limit or repeated initial failures", flush=True)
            halt.set()
    print(i, row["stage"], row.get("error", ""), flush=True)


ids = list(map(int, sys.argv[2:])) or list(range(100))
for k in range(0, len(ids), 20):
    if halt.is_set():
        break
    c = b.client(
        41
        if label.startswith("base")
        else 40
        if label == "retry" or label.startswith(("replayFull", "fixed2", "replayChain", "fixed3"))
        else 42
    )
    auth, url = c.headers["Authorization"], c.base_url
    c.close()
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(run, ids[k : k + 20]))
