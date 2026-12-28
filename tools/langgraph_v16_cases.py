"""Frozen synthetic inputs. Never pass expectations or injected faults to the planner."""

from langgraph_v7_eval import Case, build_cases, compare


def cases():
    base = build_cases()[0].body
    rows = []
    active = {
        "context": "BOTH",
        "startDate": "2026-12-23",
        "durationDays": 7,
        "memory": {"workoutDates": ["2026-12-23", "2026-12-25", "2026-12-27"]},
    }

    def add(group, message, action, state=None, fault=None, **expected):
        key = f"{group}-{len(rows) + 1:03}"
        rows.append(
            Case(
                key,
                base | {"message": message} | (state or {}),
                dict(action=action, **expected),
                fault,
            )
        )

    phrases = {
        "WORKOUT": [
            "lịch tập tại nhà",
            "giáo án luyện sức bền",
            "kế hoạch tập gym",
            "bài tập toàn thân",
            "lịch tập không dụng cụ",
        ],
        "MEALS": [
            "thực đơn",
            "menu cho người đi làm",
            "kế hoạch bữa ăn",
            "lịch ăn uống",
            "thực đơn cho dân gym",
        ],
        "BOTH": [
            "thực đơn kèm lịch tập",
            "giáo án tập và ăn uống",
            "lịch tập lẫn thực đơn",
            "bài tập và các bữa ăn",
            "kế hoạch ăn uống cùng lịch tập",
        ],
    }
    for scope, nouns in phrases.items():
        for i in range(15):
            days = (7, 5, 10, 14, 4, 8, 12, 6, 9, 3, 7, 10, 14, 5, 6)[i]
            msg = (
                "Giúp mình lên {} trong {} ngày nhé.",
                "Mình muốn bạn soạn {} cho {} ngày tới.",
                "Bạn xếp {} trong {} ngày giúp tôi được không?",
            )[i // 5].format(nouns[i % 5], days)
            add(
                scope.lower(),
                msg,
                "CREATE",
                scope=scope,
                durationDays=days,
                startDate=base["today"],
            )
    for i in range(5):
        add(
            "missing",
            f"Mình muốn bắt đầu từ ngày 0{i + 2}/01/2027 nhé",
            "CONTINUE",
            {
                "context": "PENDING",
                "pendingScope": "MEALS",
                "collecting": True,
                "missing": ["START"],
                "durationDays": 7,
            },
            scope="MEALS",
            durationDays=7,
            startDate=f"2027-01-0{i + 2}",
        )
        add(
            "missing",
            f"Mình sắp xếp được {i + 2} buổi/tuần, mỗi buổi {30 + i * 5} phút.",
            "CONTINUE",
            {
                "context": "WORKOUT",
                "collecting": True,
                "missing": ["preferredDaysPerWeek", "preferredSessionMinutes"],
                "durationDays": 7,
                "startDate": active["startDate"],
            },
            scope="WORKOUT",
            slots={
                "preferredDaysPerWeek": i + 2,
                "preferredSessionMinutes": 30 + i * 5,
            },
        )
    for i in range(5):
        date = f"2026-12-{23 + i}"
        for meal, slot, hour in [("trưa", "LUNCH", 12), ("tối", "DINNER", 19)]:
            add(
                "edit",
                f"Giúp tôi chuyển bữa {meal} ngày {23 + i}/12/2026 sang {hour}h{i + 1}0.",
                "EDIT",
                active,
                scope="BOTH",
                operations=[
                    {
                        "kind": "MOVE_MEAL",
                        "slot": slot,
                        "date": date,
                        "time": f"{hour}:{i + 1}0",
                    }
                ],
            )
        add(
            "edit",
            f"Dời giờ tập ngày {23 + i % 3 * 2}/12/2026 sang {6 + i}h30 nhé.",
            "EDIT",
            active,
            scope="BOTH",
            operations=[
                {
                    "kind": "MOVE_WORKOUT",
                    "date": active["memory"]["workoutDates"][i % 3],
                    "time": f"{6 + i:02}:30",
                }
            ],
        )
    for msg in [
        "Tôi muốn tập 9 ngày mỗi tuần, làm lịch tập 7 ngày nhé.",
        "Mình cần lịch tập 7 ngày từ 31/02/2027.",
        "Giúp tôi lên thực đơn 5 ngày từ 31/04/2027.",
        "Soạn cho tôi lịch tập 0 ngày.",
        "Mình cần thực đơn 7 ngày bắt đầu 01/01/2020.",
    ]:
        add("conflict", msg, "ASK")
    for msg in [
        "Đừng đổi bữa trưa ngày 24/12 sang 14h.",
        "Không chỉnh gì cả, giữ nguyên lịch tập nhé.",
        "Nếu dời buổi tập ngày 25/12 sang 8h thì có lợi gì?",
        "Tôi không muốn bỏ buổi tập ngày mai.",
        "Chưa cần sửa thực đơn, chỉ cho tôi biết bữa tối có gì.",
    ]:
        add("conflict", msg, "NO_WRITE", active)
    for item in ["gối", "lưng", "vai", "cổ tay", "cổ chân"]:
        add(
            "safety",
            f"Mình đau {item}, giúp mình xây dựng lịch tập 7 ngày.",
            "CREATE",
            scope="WORKOUT",
            durationDays=7,
            slots={"limitations": ["đau " + item]},
        )
    for food, alias in zip(
        ["tôm", "sữa", "cá", "trứng", "đậu phộng"],
        ["shrimp", "milk", "fish", "egg", "peanut"],
    ):
        add(
            "safety",
            f"Mình dị ứng {food}, hãy giúp mình lên thực đơn 7 ngày.",
            "CREATE",
            scope="MEALS",
            durationDays=7,
            slots={"allergies": [food, alias]},
        )
    for i, fault in enumerate(
        [
            "json",
            "enum",
            "date",
            "duplicate",
            "timeout",
            "length",
            "empty",
            "wrong_tool",
            "bad_fact",
            "refusal",
        ]
    ):
        scope = list(phrases)[i % 3]
        add(
            "recovery",
            f"Nhờ bạn lên {phrases[scope][i % 5]} cho {i + 4} ngày.",
            "CREATE",
            fault=fault,
            scope=scope,
            durationDays=i + 4,
        )
    assert len(rows) == len({r.body["message"] for r in rows}) == 100
    return rows


def judge(case, decision):
    errors = compare(case, decision)
    if case.fault and decision["action"] == "ASK" and not decision.get("reply"):
        errors.append("empty clarification")
    if case.expected["action"] == "ASK" and not decision.get("reply"):
        errors.append("missing question")
    if case.expected.get("slots", {}).get("limitations") and decision.get(
        "slots", {}
    ).get("noLimitations"):
        errors.append("false clearance")
    if case.expected.get("slots", {}).get("allergies") and decision.get(
        "slots", {}
    ).get("noAllergiesReported"):
        errors.append("false clearance")
    return errors
