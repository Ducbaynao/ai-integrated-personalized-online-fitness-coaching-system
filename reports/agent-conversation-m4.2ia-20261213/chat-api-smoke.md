# HTTP chat

[Đầu ra nguyên văn đã giới hạn trên dữ liệu tổng hợp](smoke.txt). POST /api/v1/ai/conversations và /{id}/turns, xác thực JWT. Nhận assistantMessage, replay so turnId, không đưa proposal JSON vào nội dung chat. Tám chuỗi A–H có 35 tin theo kịch bản và hai tin chọn giáo án bổ sung C,D. Trước và sau mỗi chuỗi so fingerprint draft, revision, template, tháng, goal, hồ sơ, food_log_items và daily_nutrition_targets.

Tất cả câu trả lời là template Java. Parser Spring cung cấp intent và route. Câu đơn giản đủ ngữ cảnh có thể giải quyết cục bộ, phần còn lại qua FastAPI fake dùng rules và checked. Whey là câu mẫu. Không có kiến thức hay sinh câu từ LLM. Không có trace phân loại từng request theo provider nên không báo tỷ lệ model.
