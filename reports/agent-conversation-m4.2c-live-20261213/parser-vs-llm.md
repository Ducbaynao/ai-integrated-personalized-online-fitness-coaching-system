**[Live Smoke đã hoàn tất về kỹ thuật](live-smoke-summary.md)**. Câu 1 v1, câu 2 và 3 cv13-v2. Đã khóa 10/10 request.

## Ghi nhận trước phiên v2

# M4.2C · parser vs llm

**[LIVE PARTIAL — STOPPED](live-smoke-summary.md)**. Câu 1 hợp lệ ở lần riêng. Câu 2 dừng tại analysis_incomplete. Câu 3 chưa gửi. Các phiên đã khóa.

## Lịch sử trước khi chạy


[Câu gốc và kỳ vọng](../agent-conversation-m4.2c-20261213/fixtures.json) • [Parser đã chạy](../agent-conversation-m4.2c-20261213/offline-comparison.json)

|Ca|Parser|Kỳ vọng cần đối chiếu|Luna và kết hợp|
|---|---|---|---|
|1|UPDATE, giảm cân, 14 ngày, 3 buổi, HOME|CREATE, thêm buổi tối và đôi tạ 5 kg mỗi quả, không suy giờ|Chưa có|
|2|UPDATE, correction, negation, 3 buổi, loại tạ và giữ dây|Không giữ 4 buổi. RESISTANCE_BAND và BAND cần đối chiếu nghĩa|Chưa có|
|3|UPDATE, suy ngày và thứ năm, không hỏi lại ở parser|Ghi nhận bận/rảnh, hỏi trước khi chuyển. Workflow đã hỏi lại|Chưa có|

Chưa đủ bằng chứng phân nhóm đúng/sai của LLM. Sau chạy đọc confidence, evidence trong calls.result, usage và latency theo từng POST, kiểm thủ công phần tự suy diễn. Không dùng ba ca để chọn model production.
