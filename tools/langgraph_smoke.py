"""Opt-in live smoke through the local V2 Spring API. Creates a synthetic draft only."""

import argparse
import time
from uuid import uuid4

import httpx
from dotenv import dotenv_values
from langgraph_preview import KEYS


def require(ok, detail):
    if not ok:
        raise RuntimeError(detail)


def run(client):
    def api(path, body=None):
        start = time.monotonic()
        result = client.get(path) if body is None else client.post(path, json=body)
        print(
            path.split("/")[-1],
            result.status_code,
            f"{time.monotonic() - start:.1f}s",
            flush=True,
        )
        result.raise_for_status()
        return result.json()

    keys = dotenv_values(KEYS, interpolate=False)
    login = api(
        "auth/sessions",
        {
            "email": "s-dom1@synthetic.fit.local",
            "password": keys["STUDENT"],
            "deviceName": "V2 smoke",
        },
    )
    client.headers["Authorization"] = "Bearer " + login["accessToken"]
    cid = api(
        "ai/conversations", {"actorRole": "STUDENT", "title": "Kiểm thử LangGraph V2"}
    )["conversationId"]
    identity = None

    def snapshot(question=None):
        nonlocal identity
        drafts = api(f"ai/workflows/conversations/{cid}/drafts")
        require(len(drafts) == 1, "Expected a single shared draft")
        draft = drafts[0]
        identity = identity or draft["draftId"]
        require(draft["draftId"] == identity, "Draft changed")
        if question:
            require(
                (draft.get("clarification") or {}).get("graphAction") == question,
                f"Expected {question}",
            )
        return draft

    def chat(message, question=None):
        result = api(
            f"ai/conversations/{cid}/turns",
            {"message": message, "operationKey": str(uuid4())},
        )
        require(result["status"] == "SUCCEEDED", "Conversation turn failed")
        return snapshot(question)

    def chip(draft, question, **selection):
        api(
            f"ai/workflows/drafts/{identity}/clarify",
            {
                "expectedRevision": draft["revision"],
                "commandKey": str(uuid4()),
                "clarificationType": "PROVIDE_RANGE_PREFERENCES",
                "selection": selection,
            },
        )
        return snapshot(question)

    chat("Gợi ý lịch tập và thực đơn trong 10 ngày cho tôi", "ASK_GOAL")
    d = chat("tăng cơ", "ASK_WORKOUT")
    d = chip(d, "ASK_WORKOUT", preferredDaysPerWeek=7)
    d = chip(d, "ASK_WORKOUT", preferredSessionMinutes=75)
    d = chip(
        d,
        "ASK_ALLERGY",
        equipment=["DUMBBELL", "BARBELL", "BENCH", "CABLE_MACHINE", "RESISTANCE_BAND"],
        allowBodyweight=True,
        bodyweightOnly=False,
        noLimitations=True,
    )
    before = d["payload"]["days"]
    d = chat("ko")
    p = d["payload"]
    require(d["status"] == "DRAFT_READY", "Draft is incomplete")
    require(p["generationProvider"] == "OPENAI", "Expected live provider")
    require(
        len(before) == 10 and before == p["days"], "Workout was lost or regenerated"
    )
    require(all(day["exercises"] for day in before.values()), "Missing training date")
    meals = p["nutritionPlan"]["days"]
    require(
        meals.keys() == before.keys()
        and all(len(day["meals"]) == 3 for day in meals.values()),
        "Missing meals",
    )
    day = min(before)
    for message, clock in [
        (
            "Dời buổi tập đầu tiên sang 16h, tiện đổi bữa trưa ngày đầu sang 11h30 nhé.",
            "11:30",
        ),
        ("Bữa trưa hôm đó để lúc 12h45 đi.", "12:45"),
    ]:
        after = chat(message)["payload"]
        require(
            after["days"][day]["exercises"][0]["time"] == "16:00", "Wrong workout time"
        )
        updated = after["nutritionPlan"]["days"]
        lunch = next(m for m in updated[day]["meals"] if m["mealSlot"] == "LUNCH")
        require(lunch.get("time") == clock, "Wrong lunch time")
        for other in before.keys() - {day}:
            require(
                after["days"][other] == before[other]
                and updated[other] == meals[other],
                "Unrelated date changed",
            )
    print(
        "PASS: one draft, ten training days, thirty meals, two edits. No schedule applied."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live",
        action="store_true",
        required=True,
        help="Run with the configured paid model",
    )
    parser.parse_args()
    with httpx.Client(
        base_url="http://127.0.0.1:8081/api/v1/", trust_env=False, timeout=100
    ) as client:
        run(client)
