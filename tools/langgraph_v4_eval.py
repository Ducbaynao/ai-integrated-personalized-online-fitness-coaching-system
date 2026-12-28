"""Synthetic local LangGraph comparison. Only draft operations. No calendar changes."""

import argparse
from copy import deepcopy

from langgraph_compare import Scenario


def run(label):
    s = Scenario(label, "exception")
    try:
        checks = s.results["checks"]
        hello = s.request("hé lu")
        checks["greeting"] = bool(hello["response"]) and hello["reason"] == "NONE"
        s.request(
            "Lên lịch tập luyện tại nhà và thực đơn tăng cơ trong 12 ngày kể từ ngày mai cho tôi, 7 buổi/tuần, mỗi buổi 75 phút, chỉ tập tay không, không chấn thương, không dị ứng thực phẩm."
        )
        if s.draft.get("status") != "DRAFT_READY":
            print("Not ready", s.draft.get("missingData"))
            return False
        original = deepcopy(s.draft)
        p = original["payload"]
        w = p["days"]
        m = p["nutritionPlan"]["days"]
        first = min(w)
        checks["initial"] = (
            len(w) == len(m) == 12
            and w.keys() == m.keys()
            and all(v["exercises"] for v in w.values())
            and all(len(v["meals"]) == 3 for v in m.values())
        )
        checks["minutes"] = [v.get("estimatedDurationMinutes") for v in w.values()]

        def compare(prompt, tag, food):
            s.request(prompt)
            q = s.draft["payload"]
            train = q["days"]
            meals = q["nutritionPlan"]["days"]
            other = sum(
                train.get(k) != v or meals.get(k) != m[k]
                for k, v in w.items()
                if k != first
            )
            checks[tag] = {
                "exercises": len(train[first]["exercises"]),
                "meals": len(meals[first]["meals"]),
                "otherChanged": other,
            }
            checks[tag]["pass"] = bool(
                s.draft["draftId"] == original["draftId"]
                and s.draft["status"] == "DRAFT_READY"
                and train.keys() == meals.keys() == w.keys()
                and other == 0
                and train[first].get("isRestDay")
                and not train[first]["exercises"]
                and (not meals[first]["meals"] if food else meals == m)
            )
            s.save()

        compare("xóa lịch tập ngày mai", "skip", False)
        compare("ý tôi là bỏ lịch ăn tập ngày mai đi", "both", True)
        before = s.draft.get("revision")
        compare("bỏ cả lịch ăn và tập ngày mai", "repeat", True)
        checks["idempotent"] = before == s.draft.get("revision")
        # Follow-up hour edit and portion edit use actual synthetic dish names, never
        # assume a particular generated food. Validate the complete before/after snapshots.
        if label != "baseline" and checks["both"]["pass"]:
            second = sorted(w)[1]

            def current():
                payload = s.draft["payload"]
                return payload["days"], payload["nutritionPlan"]["days"]

            def meal(slot):
                return next(
                    x for x in current()[1][second]["meals"] if x["mealSlot"] == slot
                )

            s.request(
                "Đổi lịch tập ngày thứ 2 sang 16h, đổi bữa trưa ngày thứ 2 sang 11h30"
            )
            checks["bothHours"] = (
                current()[0][second]["exercises"][0]["time"] == "16:00"
                and meal("LUNCH").get("time") == "11:30"
            )
            s.request("Bữa trưa hôm đó để lúc 12h45 đi.")
            checks["reference"] = (
                current()[0][second]["exercises"][0]["time"] == "16:00"
                and meal("LUNCH").get("time") == "12:45"
            )
            prev = deepcopy(current())
            item = meal("DINNER")["items"][0]
            s.request("Bữa tối ngày thứ 2 giảm 20% " + item["foodNameQuery"])
            checks["portion"] = (
                abs(meal("DINNER")["items"][0]["quantity"] - item["quantity"] * 0.8)
                < 0.006
                and current()[0] == prev[0]
            )
            if checks["portion"]:
                s.request("Hoàn tác")
            checks["undo"] = current() == prev
            checks["scope"] = all(
                current()[0][d] == w[d] and current()[1][d] == m[d]
                for d in sorted(w)[2:]
            )
            rev = s.draft["revision"]
            s.request("Nếu bỏ lịch tập ngày kia thì sao?")
            checks["conditional"] = s.draft["revision"] == rev and current() == prev
            if not all(
                checks[tag]
                for tag in (
                    "bothHours",
                    "reference",
                    "portion",
                    "undo",
                    "scope",
                    "conditional",
                )
            ):
                return False
        return all(checks[k] for k in ["greeting", "initial", "idempotent"]) and all(
            checks[k]["pass"] for k in ("skip", "both", "repeat")
        )
    finally:
        s.save()
        print(s.results["checks"], flush=True)
        s.client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("label", choices=["baseline", "v4", "v4rc", "v4final"])
    if not run(parser.parse_args().label):
        raise SystemExit(1)
