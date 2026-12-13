import json

chains = [
    [
        "Tạo giáo án giảm cân trong 2 tuần.",
        "Bắt đầu từ tuần sau.",
        "Tôi tập ở nhà.",
        "Tôi có hai quả tạ 5kg.",
        "Tôi tập 4 buổi mỗi tuần.",
        "45 phút mỗi buổi.",
        "Buổi tối.",
    ],
    ["Đổi buổi 2 sang 6h.", "Giáo án vừa tạo.", "À 6h30.", "Chỉ buổi đó thôi."],
    [
        "Thứ tư tôi bận.",
        "Thứ năm tôi rảnh.",
        "Chuyển buổi thứ tư sang thứ năm.",
        "Giữ nguyên giờ.",
    ],
    [
        "Đổi bữa trưa ngày 4.",
        "Thay thịt gà bằng 120g đậu phụ.",
        "Giữ nguyên cơm.",
        "Không đổi bữa tối.",
    ],
    [
        "Tạo giáo án tăng cơ trong 3 tuần.",
        "Tôi tập được 4 buổi.",
        "Whey là gì?",
        "Quay lại giáo án vừa rồi.",
        "Tôi có tạ đơn.",
    ],
    [
        "Đổi buổi cuối sang 19h.",
        "Giáo án giảm cân.",
        "Cái thứ hai.",
        "À đổi thành 18h30.",
    ],
    [
        "Đổi buổi tập thứ hai sang 18h, bỏ squat và đổi bữa tối sang cá hồi.",
        "Giữ nguyên các ngày khác.",
        "Chỉ chỉnh phần tập trước.",
    ],
    [
        "Tạo giáo án trong 14 ngày.",
        "Tôi tập tại nhà.",
        "Hủy.",
        "Tạo giáo án mới trong một tuần.",
    ],
]


def smoke(q):
    def fingerprint():
        return q.sql(
            "select md5(string_agg(x,'' order by x)) from ("
            + " union all ".join(
                "select to_jsonb(t)::text x from fitness." + n + " t"
                for n in "ai_workflow_drafts ai_workflow_draft_revisions monthly_planner_templates monthly_planner_months fitness_goals student_profiles food_log_items daily_nutrition_targets".split()
            )
            + ") z"
        )

    for label, chain in zip("ABCDEFGH", chains):
        c = q.chat()
        q.seed(c)
        before = fingerprint()
        for i, msg in enumerate(chain):
            op = q.uid()
            r = q.turn(c, msg, op)
            answer = r.get("assistantMessage", "")
            print(label, i, answer, flush=True)
            assert answer and "đã lưu" not in answer and "đã áp dụng" not in answer
            if label == "B" and i in (0, 1):
                q.start("spring" if i == 0 else "ai")
                assert q.turn(c, msg, op)["turnId"] == r["turnId"]
        if label in ("C", "D"):
            print(label, "resolve", q.turn(c, "Giáo án vừa tạo.")["assistantMessage"])
        data = json.loads(q.sql(f"select body from public.qa_preview where chat='{c}'"))
        if label in ("B", "C", "F"):
            target = json.loads(data["target"])
            assert target["id"] == {"B": "s24", "C": "s77", "F": "s77"}[label], label
            if label == "F":
                assert "weekday" not in data["fields"]
                assert (
                    q.sql(
                        f"select payload_json->>'durationDays' from ai_workflow_draft_revisions where draft_id='{data['plan']}'"
                    )
                    == "28"
                )
        if label == "D":
            target = json.loads(data["target"])
            assert target["scope"] == "DISH" and target["day"] == "2026-12-17"
        if label == "G":
            assert len(json.loads(data["proposal"])) == 3
        if label == "H":
            assert data["fields"] == {"days": ["7"]}
        if label == "A":
            assert data["fields"]["frequency"] == ["4"] and data["fields"][
                "minutes"
            ] == ["45"]
        assert fingerprint() == before
        print(
            "state",
            label,
            q.sql(
                f"select body::jsonb->'fields' from public.qa_preview where chat='{c}'"
            ),
        )
    code, _ = q.request(
        q.api,
        "/api/v1/ai/conversations/" + c + "/turns",
        dict(message="Giáo án vừa tạo", operationKey=q.uid()),
        {"Authorization": "Bearer " + q.token(q.other)},
    )
    assert code in (403, 404)
    print("cross-owner", code)
    from races import races

    races(q)
