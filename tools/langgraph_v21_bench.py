"""Paid synthetic end-to-end evaluation. Only dedicated benchmark servers."""

import argparse
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from uuid import uuid4

import httpx
from dotenv import dotenv_values
from langgraph_preview import KEYS, ROOT

OUT = ROOT / "docs/08-ai/v21"
OUT.mkdir(parents=True, exist_ok=True)
lock = threading.Lock()


def key():
    return str(uuid4())


def client(v, retest=False):
    c = httpx.Client(
        base_url=f"http://127.0.0.1:{18300 + v + 100 * retest}/api/v1/",
        timeout=150,
        trust_env=False,
    )
    token = (
        c.post(
            "auth/sessions",
            json={
                "email": "s-dom1@synthetic.fit.local",
                "password": dotenv_values(KEYS)["STUDENT"],
                "deviceName": "V21 E2E",
            },
        )
        .raise_for_status()
        .json()["accessToken"]
    )
    c.headers["Authorization"] = "Bearer " + token
    return c


def jobs():
    for i in range(100):
        week = i % 10
        freq = [7, 3, 4, 5, 6, 2, 4, 3, 5, 7][week]
        minutes = [45, 30, 40, 45, 30, 45, 30, 40, 30, 45][week]
        goal = "Tăng cơ" if i // 10 % 2 == 0 else "Giảm cân"
        start = date(2027 + (2 + i // 4) // 12, 1 + (2 + i // 4) % 12, 1 + 7 * (i % 4))
        message = f"Tạo lịch tập và thực đơn 7 ngày từ {start:%d/%m/%Y}"
        yield {
            "id": i,
            "message": message,
            "start": str(start),
            "frequency": freq,
            "minutes": minutes,
            "goal": goal,
            "gear": "DB" if i // 20 % 2 == 0 else "BW",
        }


def save(c, d, title):
    r = c.post(
        f"ai/workflows/drafts/{d['draftId']}/decision",
        json={
            "expectedRevision": d["revision"],
            "commandKey": key(),
            "action": "ACCEPT",
            "saveMode": "SAVE_AS_NEW_TEMPLATE",
            "templateName": title,
        },
    )
    return r


def apply(c, t, start):
    month = start[:7]
    m = c.get("planner/months/" + month).raise_for_status().json()
    active = c.get("planner/active-selection").raise_for_status().json()
    body = {
        "expectedVersion": m["version"],
        "templateVersion": t["version"],
        "month": month,
        "timezone": t.get("timezone") or "Asia/Ho_Chi_Minh",
        "commandKey": key(),
        "expectedSelectionVersion": active["selectionVersion"]
        if active["active"]
        else 0,
        "expectedMonthVersions": {month: m["version"]},
        "scopeMode": "REPLACE_ALL",
        "startDate": start,
        "replaceConfirmed": True,
        "useSuggestedTimes": True,
    }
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
                "equipment": ["DUMBBELL", "BENCH"],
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
                    json={"message": "Không dị ứng thực phẩm", "operationKey": key()},
                )
                .raise_for_status()
                .json()
            )
            row["runs"].append(a["aiRunId"])
            d = drafts()[0]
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("version", type=int, choices=[20, 21, 22])
    parser.add_argument("label")
    parser.add_argument("ids", nargs="*", type=int)
    parser.add_argument("--retest", action="store_true")
    args = parser.parse_args()
    if not __debug__ or (args.retest and args.version not in (21, 22)):
        parser.error("Checks must be enabled and retest requires V21 or V22")
    global OUT
    if args.version == 22:
        OUT = ROOT / "docs/08-ai/v22"
        OUT.mkdir(exist_ok=True)
        assert list(jobs()) == json.loads((OUT.parent/"v21/inputs.json").read_text(encoding="utf8"))
    c = client(args.version, args.retest)
    cases = list(jobs())
    path = OUT / (args.label + ".jsonl")
    inputs = OUT / "inputs.json"
    if not inputs.exists():
        inputs.write_text(
            json.dumps(cases, indent=2, ensure_ascii=False), encoding="utf8"
        )
    assert cases == json.loads(inputs.read_text(encoding="utf8"))
    done = (
        {
            json.loads(line)["id"]
            for line in path.read_text(encoding="utf8").splitlines()
        }
        if path.exists()
        else set()
    )

    def run(j):
        row = one(c, j, args.label)
        with lock:
            with path.open("a", encoding="utf8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(
                row["id"], row["stage"], row.get("http"), row.get("error"), flush=True
            )

    with ThreadPoolExecutor(4) as pool:
        list(
            pool.map(
                run,
                [
                    j
                    for j in cases
                    if j["id"] not in done and (not args.ids or j["id"] in args.ids)
                ],
            )
        )


if __name__ == "__main__":
    main()
