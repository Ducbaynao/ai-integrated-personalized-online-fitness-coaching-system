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
out = Path("scratch/v32") / label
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
        "expectedSelectionVersion": active["selectionVersion"]
        if active["active"]
        else 0,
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
    assert (
        a["active"]
        and a["templateId"] == t["id"]
        and a["appliedStartDate"] == job["start"]
    )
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
        assert sorted(
            (x["title"], x.get("time") or x.get("suggestedTime")) for x in ms
        ) == sorted((x["name"], x["time"]) for x in day_plan["meals"])

        def sig(x):
            return (
                x["catalogVariationId"],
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


def one(c, j, label):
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
            return (
                c.get(f"ai/workflows/conversations/{cid}/drafts")
                .raise_for_status()
                .json()
            )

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
            row["stage"] = (r.get("clarification") or {}).get("graphAction") or r.get(
                "status"
            )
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
            row["stage"] = (d.get("clarification") or {}).get("graphAction") or d[
                "status"
            ]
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
            row["stage"] = (d.get("clarification") or {}).get("graphAction") or d[
                "status"
            ]
        row["missing"] = d.get("missingData")
        row["draft"] = d["draftId"]
        if d["status"] != "DRAFT_READY":
            return row
        p = d["payload"]
        row["stage"] = "validate_draft"
        row["minutes"] = [
            x["estimatedDurationMinutes"]
            for _, x in sorted(p["days"].items())
            if x["exercises"]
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
        with lock:
            row["stage"] = "save"
            title = label + " " + str(j["id"]) + " " + key()[:6]
            saved = save(c, d, title).raise_for_status().json()
            assert saved["status"] == "SAVED_TO_LIBRARY"
            t = next(
                x
                for x in c.get("planner/templates?includeDated=true")
                .raise_for_status()
                .json()
                if x["name"] == title
            )
            assert t["startDate"] == j["start"]
            row["template"] = t["id"]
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
    start = date(2027, 1, 2) + timedelta(weeks=i)
    group = next(
        k for k, n in enumerate([15, 30, 40, 55, 65, 75, 85, 95, 100]) if i < n
    )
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
        allergy="Dị ứng hải sản" if group == 7 and i % 2 else "Không dị ứng",
    )


import hashlib

source = b.client(38, True)
images = {}
for name, id_, digest in [
    ("lat", "1cf4ee3c-dae2-45f3-b032-c7318769d48a", "cdb40646"),
    ("squat", "d178e5a1-c0fb-438c-86ba-6f9d58145092", "4765fefe"),
]:
    photo = (
        source.get("ai/media/exercise-images/" + id_ + "/bytes")
        .raise_for_status()
        .content
    )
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
    original = d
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
            assert (
                after["payload"]["nutritionPlan"]["days"] == p["nutritionPlan"]["days"]
            )
            assert all(days[t] == v for t, v in p["days"].items() if t != key)
            before = p["days"][key]["exercises"]
            now = days[key]["exercises"]
            assert len(now) == len(before) + 1
            assert [x["displayName"] for x in now if x["displayName"] != target] == [
                x["displayName"] for x in before
            ]
            assert sum(x["displayName"] == target for x in now) == 1
        else:
            assert (
                after["revision"] == d["revision"] and after["payload"] == d["payload"]
            )
            if image:
                assert (
                    "squat" in low
                    if image == "squat"
                    else "kéo xô" in low or "pulldown" in low
                )
            if expect in ("confirm", "duplicate"):
                assert (
                    "squat" in low
                    if target == "Air Squat"
                    else "kéo xô" in low or "pulldown" in low
                )
                assert key in low or date.fromisoformat(key).strftime("%d/%m/%Y") in low
                assert (
                    "đã có" in low
                    if expect == "duplicate"
                    else "đồng ý" in low or "xác nhận" in low
                )
            if expect == "choose":
                assert "ảnh" in low and "?" in low
            if expect == "date":
                assert "ngày" in low and "?" in low
            if expect == "read":
                assert any(
                    x["displayName"].lower() in low
                    for x in p["days"][start]["exercises"]
                )
            if expect == "meal":
                assert any(
                    x["title"].lower() in low
                    for x in p["nutritionPlan"]["days"][start]["meals"]
                )
            if expect == "cancel":
                assert any(
                    k in low for k in ["giữ nguyên", "hủy", "không thêm", "chưa sửa"]
                )
        check["ok"] = True
        d = after

    def pic(img):
        turn(
            ["đây là bài gì", "Đây là bài tập gì", "Xem giúp mình động tác này"][i % 3],
            "vision",
            img,
        )

    target = "Air Squat"
    if label.startswith("replay"):
        target = "Cable Lat Pulldown"
        pic("lat")

        def expected():
            return (
                "duplicate"
                if any(
                    e["displayName"] == target for e in p["days"][start]["exercises"]
                )
                else "confirm"
            )

        turn("thêm bài này vào lịch tập ngày thứ 7 cho tôi", expected())
        target = "Air Squat"
        pic("squat")
        turn("thêm bài tập này vào thứ 7 cho tôi", expected())
        turn("ảnh này", "vision", "squat")
        turn("thêm bài đó vào thứ 7", expected())
        if expected() == "confirm":
            turn("Tôi đồng ý", "commit")
        return d
    if g == 6:
        for day, session in sorted(p["days"].items()):
            names = [e["displayName"] for e in session["exercises"]]
            if "Cable Lat Pulldown" in names or "Air Squat" in names:
                key = day
                target = (
                    "Cable Lat Pulldown"
                    if "Cable Lat Pulldown" in names
                    else "Air Squat"
                )
                break
        pic("lat" if target != "Air Squat" else "squat")
    else:
        if g in (1, 2, 3, 8):
            pic("lat")
        pic("squat")
        if g == 2:
            pic("squat")
    if g == 4:
        turn("Thứ 7 có những bài tập nào trong lịch?", "read")
    if g == 7:
        turn("Thực đơn thứ 7 có những món gì?", "meal")
    if g == 5:
        key = next(
            (
                day
                for day, x in sorted(p["days"].items())
                if all(e["displayName"] != target for e in x["exercises"])
            ),
            start,
        )
    row.update(target=target, date=key)
    duplicate = any(x["displayName"] == target for x in p["days"][key]["exercises"])
    expectation = "duplicate" if duplicate else "confirm"
    ref = (
        "thứ 7"
        if key == start and i % 2 == 0
        else date.fromisoformat(key).strftime("%d/%m/%Y")
    )
    if g in (3, 8):
        turn(
            "Thêm một trong các bài trong hai ảnh vào "
            + ref
            + ", mình chưa chọn ảnh nào",
            "choose",
        )
        if g == 8:
            turn("Mình vẫn chưa quyết định chọn ảnh nào", "choose")
        turn(
            [
                "ảnh squat",
                "ảnh gần nhất",
                "chọn động tác squat nhé",
                "hình cuối cùng",
                "cái thứ hai",
            ][i % 5],
            expectation,
        )
    else:
        which = [
            "bài tập này",
            "động tác vừa rồi",
            "bài trong ảnh",
            "động tác này",
            "bài đó",
        ][i % 5]
        if g in (1, 2):
            which = [
                "bài trong ảnh gần nhất",
                "bài squat trong hình",
                "động tác ở hình cuối",
                "bài ở ảnh sau cùng",
                "bài tập này",
            ][i % 5]
        if g == 4:
            which = "bài trong ảnh mình gửi lúc nãy"
        turn(
            ["thêm ", "Bạn thêm giúp mình ", "Bổ sung ", "Cho mình tập thêm "][i % 4]
            + which
            + " vào "
            + ref,
            expectation,
        )
    if not duplicate:
        if g == 5:
            turn("Thôi, hủy việc thêm bài này nhé", "cancel")
        else:
            turn(
                [
                    "Đồng ý thêm bài này",
                    "Mình xác nhận thêm bài",
                    "Đúng rồi, thêm đi",
                    "Tôi đồng ý",
                    "Ok, thêm đi",
                ][i % 5],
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
        row = one(c, j, "V32 " + label)
    row["job"] = j
    (dest / "result.json").write_text(
        json.dumps(row, ensure_ascii=False), encoding="utf8"
    )
    with progress_lock:
        early_failures = (
            early_failures + 1 if row["stage"] == "chat" and not row["ok"] else 0
        )
        if row["stage"] == "WF_PROVIDER_RATE_LIMITED" or early_failures >= 4:
            print(
                "Paused due to provider limit or repeated initial failures", flush=True
            )
            halt.set()
    print(i, row["stage"], row.get("error", ""), flush=True)


ids = list(map(int, sys.argv[2:])) or list(range(100))
for k in range(0, len(ids), 20):
    if halt.is_set():
        break
    c = b.client(38 if label.startswith("base") else 39)
    auth, url = c.headers["Authorization"], c.base_url
    c.close()
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(run, ids[k : k + 20]))
