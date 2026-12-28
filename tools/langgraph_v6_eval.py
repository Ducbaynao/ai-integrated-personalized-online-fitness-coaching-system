"""V6 draft tests on a synthetic student. No save, approval or apply actions."""

import argparse
import re
from datetime import datetime, timedelta, timezone

from langgraph_compare import Scenario


def run(label):
    s = Scenario(label, "multiturn")
    checks = s.results["checks"]
    s.results["passed"] = False
    try:
        first = s.request("Lên lịch tập và thực đơn")
        second = s.request("14")
        tomorrow = datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=1)
        expected = [(tomorrow + timedelta(days=i)).isoformat() for i in range(14)]
        third = s.request("ngày mai")
        draft_id = s.draft.get("draftId")
        checks["requestedDuration"] = "bao nhiêu ngày" in first["response"].lower()
        checks["requestedStart"] = "bắt đầu" in second["response"].lower()
        checks["combinedPending"] = (
            third["count"] == 1
            and bool(draft_id)
            and s.draft.get("payload", {}).get("combinedRequested") is True
        )
        s.request(
            "Tăng cơ, tuần 3 buổi, mỗi buổi 45 phút, chỉ tập tay không, "
            "không chấn thương, không dị ứng thực phẩm."
        )
        payload = s.draft.get("payload") or {}
        prefs = payload.get("preferences") or {}
        days = payload.get("days") or {}
        menu = (payload.get("nutritionPlan") or {}).get("days") or {}
        checks["ready"] = s.draft.get("status") == "DRAFT_READY"
        checks["sameDraft"] = bool(draft_id) and draft_id == s.draft.get("draftId")
        checks["startsTomorrow"] = bool(days) and min(days) == expected[0]
        checks["matchingDates"] = sorted(days) == sorted(menu) == expected
        checks["training"] = all(
            sum(bool(days.get(d, {}).get("exercises")) for d in expected[i : i + 7])
            == 3
            for i in (0, 7)
        )
        checks["nutrition"] = all(
            len(menu.get(d, {}).get("meals") or []) == 3 for d in expected
        )
        checks["preferences"] = (
            prefs.get("temporaryGoal") == "MUSCLE_GAIN"
            and prefs.get("preferredDaysPerWeek") == 3
            and prefs.get("preferredSessionMinutes") == 45
            and prefs.get("bodyweightOnly") is True
        )
        if not checks["ready"]:
            return False
        revision = s.draft.get("revision")
        retry = s.request("thử lại")
        checks["retryUnchanged"] = (
            retry["count"] == 1
            and retry["rev"] == revision
            and revision is not None
            and s.draft.get("draftId") == draft_id
            and s.draft.get("status") == "DRAFT_READY"
            and s.draft.get("payload") == payload
        )
        checks["turns"] = all(
            t["http"] == 200 and t["status"] == "SUCCEEDED" and t["count"] <= 1
            for t in s.results["requests"]
        )
        s.results["passed"] = all(checks.values())
        return s.results["passed"]
    finally:
        s.client.close()
        s.save()
        print(checks, flush=True)


def extended(label):
    s = Scenario(label, "both")
    try:
        s.test()
        s.results["passed"] = s.passed()
        s.save()
        if not s.results["passed"]:
            return False
        original_id = s.draft["draftId"]

        def plan():
            return s.draft["payload"]

        def exercises():
            return next(
                r["exercises"]
                for d, r in sorted(plan()["days"].items())
                if r.get("exercises")
            )

        def lunch():
            return next(
                m["items"]
                for m in plan()["nutritionPlan"]["days"][
                    min(plan()["nutritionPlan"]["days"])
                ]["meals"]
                if m["mealSlot"] == "LUNCH"
            )

        keys = s.results["checks"]
        r = s.draft["revision"]
        original = plan()
        source = next(
            i["foodNameQuery"]
            for i in lunch()
            if re.fullmatch(r"[a-zA-ZÀ-ỹ ]{2,55}", i["foodNameQuery"])
        )
        s.request(f"Thay {source} bằng 150g khoai lang ở bữa trưa ngày đầu")
        keys["replacedFood"] = s.draft["revision"] == r + 1 and any(
            i.get("foodNameQuery") == "khoai lang"
            and i.get("quantity") == 150
            and not i.get("computedNutrients")
            for i in lunch()
        )
        keys["preservedTraining"] = plan()["days"] == original["days"]
        if keys["replacedFood"]:
            s.request("Tăng khoai lang bữa trưa ngày đầu thêm 10%")
            keys["portion"] = any(
                i.get("foodNameQuery") == "khoai lang" and i.get("quantity") == 165
                for i in lunch()
            )
        current = plan()
        r = s.draft["revision"]
        found = [i["displayName"] for i in exercises()]
        source = next(x for x in found if re.fullmatch(r"[A-Za-z ]{2,50}", x))
        options = list(
            dict.fromkeys(
                i["displayName"]
                for d in plan()["days"].values()
                for i in d.get("exercises", [])
                if i["displayName"] not in found
                and i["kind"] == exercises()[0]["kind"]
                and re.fullmatch(r"[A-Za-z ]{2,50}", i["displayName"])
            )
        )
        target = options[0] if options else "Plank"
        s.request(f"Đổi bài {source} sang {target} ở buổi tập đầu tiên")
        keys["replacedWorkout"] = (
            s.draft["revision"] == r + 1
            and any(i.get("displayName") == target for i in exercises())
            and all(i.get("displayName") != source for i in exercises())
        )
        keys["preservedMenu"] = (
            plan()["nutritionPlan"]["days"] == current["nutritionPlan"]["days"]
        )
        keys["sameDraftAfterSwaps"] = s.draft["draftId"] == original_id
        rev = s.draft["revision"]
        s.request("Tôi không muốn nghỉ thứ 2")
        keys["negativeUnchanged"] = s.draft["revision"] == rev
        s.results["passed"] = bool(
            s.results["passed"]
            and all(
                keys.get(k)
                for k in (
                    "replacedFood",
                    "preservedTraining",
                    "portion",
                    "replacedWorkout",
                    "preservedMenu",
                    "sameDraftAfterSwaps",
                    "negativeUnchanged",
                )
            )
        )
        s.save()
        return s.results["passed"]
    finally:
        s.client.close()


def standalone(label):
    s = Scenario(label, "menu")
    checks = s.results["checks"]
    try:
        first = s.request("Lên thực đơn tăng cơ trong 7 ngày từ ngày mai cho tôi.")
        checks["allergy"] = (
            first["step"] == "ASK_ALLERGY" and "dị ứng" in first["response"]
        )
        initial = s.draft.get("draftId")
        answer = s.request("Không")
        payload = s.draft.get("payload", {})
        original = payload.get("days") or {}
        checks["shortAnswer"] = (
            "dị ứng" not in answer["response"] and len(original) == 7
        )
        checks["complete"] = len(original) == 7 and all(
            len(d["meals"]) == 3 for d in original.values()
        )
        checks["disclosure"] = payload.get("validationStatus") == "VALIDATED" or (
            payload.get("validationStatus") == "UNVERIFIED"
            and "chưa xác minh" in answer["response"]
            and not payload.get("fullyValidated")
        )
        if not checks["complete"]:
            return False
        rev = s.draft["revision"]
        s.request("Đổi bữa trưa ngày đầu sang 11h35")
        first_day = s.draft["payload"]["days"][min(original)]
        checks["edit"] = s.draft["revision"] == rev + 1 and any(
            m["mealSlot"] == "LUNCH" and m.get("time") == "11:35"
            for m in first_day["meals"]
        )
        if checks["edit"]:
            s.request("Hoàn tác")
            checks["undo"] = s.draft["revision"] == rev + 2 and all(
                s.draft["payload"]["days"][d]["meals"] == day["meals"]
                for d, day in original.items()
            )
        checks["sameDraft"] = bool(initial) and initial == s.draft.get("draftId")
        checks["evidence"] = (
            s.draft["payload"]["validationStatus"] == payload["validationStatus"]
        )
        checks["http"] = all(t["http"] == 200 for t in s.results["requests"])
        return all(checks.values())
    finally:
        s.results["passed"] = bool(checks.get("undo")) and all(checks.values())
        s.save()
        print(checks, flush=True)
        s.client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live",
        action="store_true",
        required=True,
        help="Uses the configured model and creates a draft on a synthetic student.",
    )
    parser.add_argument("label", choices=["v6final", "v6", "v7"])
    parser.add_argument(
        "--extended",
        action="store_true",
        help="19 days, follow-up times, replacements, portions and negation",
    )
    parser.add_argument("--menu", action="store_true")
    args = parser.parse_args()
    raise SystemExit(
        0
        if (standalone if args.menu else extended if args.extended else run)(args.label)
        else 1
    )
