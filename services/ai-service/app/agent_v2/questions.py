"""Deterministic prompts contain only the missing inputs for the current task."""

from app.agent_v2.contracts import Action

LABELS = {"WORKOUT": "lịch tập", "MEALS": "thực đơn", "BOTH": "lịch tập và thực đơn"}


def schedule_question(days: int | None) -> str:
    if days is None:
        return "Lịch hiện tại chưa đủ ngày tập mỗi tuần. Bạn có thể tập vào những thứ nào?"
    if days == 0:
        return "Hiện chưa có ngày nào phù hợp trong tuần. Bạn có thể tập vào những thứ nào?"
    return (
        f"Mỗi tuần hiện có {days} ngày phù hợp. "
        f"Bạn muốn tập {days} buổi mỗi tuần hay bổ sung ngày tập?"
    )


def workout_question(missing: list[str]) -> str:
    frequency = "preferredDaysPerWeek" in missing
    minutes = "preferredSessionMinutes" in missing
    prompts = []
    if frequency and minutes:
        prompts.append("Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao nhiêu phút?")
    elif frequency:
        prompts.append("Bạn muốn tập mấy buổi mỗi tuần?")
    elif minutes:
        prompts.append("Mỗi buổi bạn muốn tập bao nhiêu phút?")
    if "equipment" in missing:
        prompts.append("Bạn có dụng cụ tập nào?")
    if "limitations" in missing:
        prompts.append("Bạn có chấn thương hoặc hạn chế vận động nào cần lưu ý không?")
    return " ".join(prompts)


def question(action: Action, event: dict) -> str | None:
    scope = event["scope"]
    if action == "ASK_DURATION":
        return f"Bạn muốn lên {LABELS[scope]} cho bao nhiêu ngày (từ 1 đến 90 ngày)?"
    if action == "ASK_SCHEDULE":
        return schedule_question(event["availableDays"])
    if action == "ASK_GOAL":
        goal = "Bạn muốn tăng cơ, giảm mỡ, giữ cân hay có mục tiêu khác?"
        if scope == "BOTH":
            if event["workoutReady"]:
                return f"Lịch tập đã sẵn sàng. {goal}"
            return f"Mình sẽ lên cả lịch tập và thực đơn. {goal}"
        return goal
    if action == "ASK_WORKOUT":
        return workout_question(event["missing"])
    if action == "ASK_ALLERGY":
        if scope == "BOTH":
            return "Lịch tập đã sẵn sàng. Để lên thực đơn, bạn có dị ứng thực phẩm nào không?"
        return "Bạn có dị ứng thực phẩm nào không?"
    if action == "RETRY":
        failed = LABELS[event["failedTask"]]
        kept = ""
        if scope == "BOTH":
            if event["workoutReady"]:
                kept = "Mình đã giữ lịch tập. "
            elif event["mealsReady"]:
                kept = "Mình đã giữ thực đơn. "
        return f"{kept}Mình chưa tạo được {failed}. Bạn muốn thử lại không?"
    return None
