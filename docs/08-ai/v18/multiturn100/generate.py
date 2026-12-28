import datetime as dt
import json
from pathlib import Path

root = Path("docs/08-ai/v18/multiturn100")
inputs = []
expected = []
groups = [
    "meal",
    "workout-show",
    "cross",
    "undo-date",
    "meal-show",
    "negative",
    "switch-day",
    "wrong-meal",
    "undo-slot",
    "wrong-session",
]


def scenario(i):
    g, k = divmod(i, 10)
    scope = [
        "MEALS",
        "WORKOUT",
        "BOTH",
        "BOTH",
        "MEALS",
        "WORKOUT",
        "MEALS",
        "BOTH",
        "MEALS",
        "BOTH",
    ][g]
    key = f"m{101 + i}"
    days = 7 + i % 6

    def date(n):
        return dt.date(2027, 3, 1) + dt.timedelta(days=i + n)

    def fmt(n):
        return date(n).strftime("%d/%m/%Y")

    ordinal = 1 + k % 3
    day = (ordinal - 1) * 2
    slot = ["BREAKFAST", "LUNCH", "DINNER"][(k + g) % 3]
    name = {"BREAKFAST": "sáng", "LUNCH": "trưa", "DINNER": "tối"}[slot]
    label = {
        "WORKOUT": "lịch tập",
        "MEALS": "thực đơn",
        "BOTH": "lịch tập và thực đơn",
    }[scope]
    goal = "tăng cơ" if k % 2 else "giảm cân"
    work = f"3 buổi mỗi tuần, {25 + i % 4 * 5} phút mỗi buổi, tập tại nhà không dụng cụ, không chấn thương"
    food = "không dị ứng thực phẩm"
    intro = [
        "Lên giúp mình",
        "Soạn",
        "Xếp giúp tôi",
        "Tạo",
        "Mình cần",
        "Lập",
        "Cho mình",
        "Mình muốn có",
        "Giúp tôi soạn",
        "Thiết kế",
    ][k]
    profile = [
        "nhân viên thư viện",
        "sinh viên học ca chiều",
        "người làm việc từ xa",
        "người mới tập",
        "người đi công tác",
        "người ở căn hộ nhỏ",
        "người tập cuối giờ làm",
        "người làm ca sáng",
        "người vừa trở lại tập",
        "người có lịch học dày",
    ]
    detail = [
        "thích món Việt",
        "thường bận trưa",
        "hay di chuyển",
        "đang nghỉ hè",
        "thích món hấp",
        "thích tập nhẹ",
        "thường nấu ở nhà",
        "chuộng bữa tối nhẹ",
        "thích rau theo mùa",
        "thích đi bộ",
    ]
    desc = profile[(k + g) % 10] + ", " + detail[g]
    constraints = (
        food if scope == "MEALS" else work if scope == "WORKOUT" else work + ", " + food
    )
    messages = [
        f"{intro} {label} {days} ngày từ {fmt(0)} cho {desc}, mục tiêu {goal}, {constraints}."
    ]
    gold = [
        {
            "action": "CREATE",
            "scope": scope,
            "startDate": str(date(0)),
            "durationDays": days,
        }
    ]

    def add(m, a):
        messages.append(m)
        gold.append({"action": a} if isinstance(a, str) else a)

    def tm(h, t):
        return f"{h:02}:{(5 * k + t) % 60:02}"

    w, w2 = tm(15, 0), tm(17, 5)
    h = {"BREAKFAST": 7, "LUNCH": 12, "DINNER": 19}[slot]
    t, t2 = tm(h, 5), tm(h + 1, 10)

    def edit(time, s=slot, n=day):
        op = {
            "kind": "MOVE_MEAL" if s else "MOVE_WORKOUT",
            "date": str(date(n)),
            "time": time,
        }
        if s:
            op["slot"] = s
        return {"action": "EDIT", "operations": [op]}

    def show():
        add("Cho mình xem lại bản nháp nhé", "SHOW")

    def undo():
        add("Hoàn tác thao tác vừa rồi", "UNDO")

    def meal():
        add(f"Dời bữa {name} ngày {fmt(day)} sang {t}", edit(t))

    def gym():
        add(f"Đổi giờ tập buổi thứ {ordinal} thành {w}", edit(w, None))

    if g == 0:
        meal()
        add(f"Bữa đó đổi lại thành {t2}", edit(t2))
        undo()
        show()
    if g == 1:
        gym()
        show()
        add(f"Buổi ấy chuyển qua {w2} nhé", edit(w2, None))
        undo()
    if g == 2:
        gym()
        add(f"Chuyển bữa {name} hôm đó sang {t}", edit(t))
        add(f"Đổi bữa ấy đến {t2}", edit(t2))
        show()
    if g == 3:
        gym()
        add(f"Đổi buổi đó sang {w2}", edit(w2, None))
        undo()
        add(f"Chuyển bữa {name} hôm đó sang {t}", "ASK")
    if g == 4:
        meal()
        show()
        add(f"Bữa đó cho mình dời sang {t2} nhé", edit(t2))
        show()
    if g == 5:
        gym()
        add(f"Đừng chuyển buổi đó sang {w2}", "ASK")
        show()
        add(f"Chuyển buổi tập ngày {fmt(day)} qua {w2}", edit(w2, None))
    if g == 6:
        meal()
        add(f"Đổi bữa {name} ngày {fmt(day + 1)} sang {t2}", edit(t2, slot, day + 1))
        add(f"Bữa ấy lùi đến {tm(h + 2, 0)}", edit(tm(h + 2, 0), slot, day + 1))
        undo()
    if g == 7:
        gym()
        add(f"Bữa đó đổi lại thành {t}", "ASK")
        show()
        add(f"Đổi bữa {name} ngày {fmt(day)} sang {t2}", edit(t2))
    if g == 8:
        meal()
        undo()
        show()
        add(f"Chuyển bữa đó sang {t2}", "ASK")
    if g == 9:
        meal()
        add(f"Buổi đó đổi sang {w2}", "ASK")
        gym()
        show()
        add(f"Buổi tập đó dời đến {w2}", edit(w2, None))
    inputs.append({"id": key, "group": groups[g], "messages": messages})
    expected.append({"id": key, "gold": gold})


for index in range(100):
    scenario(index)
for name, data in [("inputs", inputs), ("expected", expected)]:
    (root / (name + ".json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf8",
        newline="\n",
    )
