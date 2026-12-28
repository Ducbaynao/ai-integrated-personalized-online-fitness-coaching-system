"""Live regression on the isolated LangGraph synthetic student. Never saves or applies a plan."""

import argparse
from copy import deepcopy
from datetime import datetime, timedelta, timezone

from langgraph_compare import Scenario
from langgraph_preview import sql


def week(label):
    s = Scenario(label, "nextweek")
    try:
        checks = s.results["checks"]
        start = datetime.now(timezone(timedelta(hours=7))).date()
        monday = start + timedelta(days=7 - start.weekday())
        wanted = {(monday + timedelta(days=i)).isoformat() for i in (1, 3)}
        s.request(
            "Lên lịch tập luyện tại nhà và thực đơn tăng cơ trong 12 ngày kể từ ngày mai cho tôi, 7 buổi/tuần, mỗi buổi 75 phút, chỉ tập tay không, không chấn thương, không dị ứng thực phẩm."
        )
        if s.draft.get("status") != "DRAFT_READY":
            return False
        p = deepcopy(s.draft["payload"])
        w = p["days"]
        m = p["nutritionPlan"]["days"]
        checks["initial"] = (
            len(w) == len(m) == 12
            and all(v["exercises"] for v in w.values())
            and all(len(v["meals"]) == 3 for v in m.values())
        )
        before = s.draft["revision"]
        busy = "Tuần sau mình bận thứ 3 với thứ 5, hai hôm đó nghỉ tập nhé, phần ăn vẫn giữ nguyên"
        s.request(
            busy
            + ", tiện đổi mấy món có cá sang thịt gà giúp mình, đừng thay đổi tổng calo nhiều quá."
        )
        checks["atomic"] = s.draft["revision"] == before and s.draft["payload"] == p
        s.request(busy)
        after = s.draft["payload"]
        days = after["days"]
        checks["onlyTwo"] = {k for k in w if days.get(k) != w[k]} == wanted and all(
            days[k].get("explicitOneOffSkip") and not days[k]["exercises"]
            for k in wanted
        )
        checks["preserved"] = m == after["nutritionPlan"]["days"]
        s.request("Hoàn tác thao tác vừa rồi")
        checks["undo"] = (
            w == s.draft["payload"]["days"]
            and m == s.draft["payload"]["nutritionPlan"]["days"]
        )
        return all(checks.values())
    finally:
        print(s.results["checks"])
        s.save()
        s.client.close()


def dialogue(label):
    s = Scenario(label, "dialogue")
    try:
        checks = s.results["checks"]
        s.request(
            "Lo giúp mình cả ăn lẫn tập trong 14 ngày với, mục tiêu của mình là tăng cơ."
        )
        p = s.draft.get("payload", {})
        checks["both"] = p.get("combinedRequested") is True
        checks["goal"] = p.get("preferences", {}).get("temporaryGoal") == "MUSCLE_GAIN"
        s.new_chat()
        s.request("Lên lịch tập cho tôi 7 ngày")
        original = s.draft.get("draftId")
        s.request("Lo luôn phần ăn nhé")
        checks["add"] = (
            bool(original)
            and original == s.draft.get("draftId")
            and s.draft["payload"].get("combinedRequested") is True
        )
        return all(checks.values())
    finally:
        print(s.results["checks"])
        s.save()
        s.client.close()


def wording(label):
    if (
        sql("""SELECT count(*) FROM fitness.ai_conversation_contexts c
             JOIN fitness.users u ON u.id=c.actor_id WHERE u.email='s-dom1@synthetic.fit.local'
             AND c.source_schema_version='workout-preference-v1'""")
        != "0"
    ):
        raise ValueError("Use a clean synthetic student with no workout memory")
    s = Scenario(label, "wording")
    phrases = [
        "Nhớ giúp mình tập 4 buổi mỗi tuần, mỗi buổi 45 phút",
        "Nhớ giùm mình nhé, mỗi tuần 4 buổi, 45 phút một buổi",
        "Ghi nhớ 4 buổi/tuần, 45 phút/buổi",
        "Từ giờ cứ xếp cho mình 4 buổi một tuần, mỗi buổi 45 phút, nhớ nhé",
        "Nhớ giúp mình tập bốn buổi mỗi tuần, mỗi buổi 45 phút",
        "Nhớ giúp mình 45 phút mỗi buổi, 4 buổi mỗi tuần",
    ]
    try:
        for i, p in enumerate(phrases):
            entry = s.request(p)
            s.results["checks"][f"memory{i + 1}"] = (
                entry["count"] == 0 and "4 buổi/tuần, 45 phút" in entry["response"]
            )
        s.new_chat()
        s.request("Lên lịch tập cho tôi 7 ngày, tuần 3 buổi")
        prefs = s.draft.get("payload", {}).get("preferences", {})
        s.results["checks"]["override"] = (
            prefs.get("preferredDaysPerWeek") == 3
            and prefs.get("preferredSessionMinutes") == 45
        )
    finally:
        s.results["checks"]["forgot"] = (
            "đã xóa" in s.request("Quên sở thích tập")["response"]
        )
        s.save()
        s.client.close()
    print(s.results["checks"])
    return all(s.results["checks"].values())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live",
        action="store_true",
        required=True,
        help="Calls the configured model and changes synthetic student drafts.",
    )
    parser.add_argument("label", choices=("v5", "v5beta", "v5rc", "v5final", "v6", "v6final", "v7"))
    scenarios = {"wording": wording, "dialogue": dialogue, "week": week}
    parser.add_argument("cases", nargs="+", choices=list(scenarios))
    args = parser.parse_args()
    results = [scenarios[case](args.label) for case in args.cases]
    raise SystemExit(0 if all(results) else 1)
