**[Live Smoke đã hoàn tất về kỹ thuật](live-smoke-summary.md)**. Câu 1 v1, câu 2 và 3 cv13-v2. Đã khóa 10/10 request.

## Ghi nhận trước phiên v2

# M4.2C · next implementation handoff

**[LIVE PARTIAL — STOPPED](live-smoke-summary.md)**. Câu 1 hợp lệ ở lần riêng. Câu 2 dừng tại analysis_incomplete. Câu 3 chưa gửi. Các phiên đã khóa.

## Lịch sử trước khi chạy


Chỉ sau đồng ý. Dùng venv AI Service và môi trường sạch AI_TEST_MODE=true cùng CV13_QA_KEY dành riêng project QA. Trong services/ai-service chạy python -m app.evaluation.cv13_responses authorize với đối số tiếp theo là policy SHA256 trong [token-count-validation](token-count-validation.md). Sau đó dùng cùng module với run. Lệnh stop của module ghi marker bền vững. Không tạo lại thư mục target/cv13-luna-first khi bị dừng. Giữ session.db và comparison.json. Quyền 10 phút, claim độc quyền, kiểm tra mỗi 50 ms lúc chờ và trước/sau gửi. Không thể thu hồi phí đã gửi.

Chỉ xét fallback sau đánh giá độc lập, không mutation sai, không ID bịa, mọi đích mơ hồ phải hỏi lại, kiểm slot F1 và intent so với parser, p95 và chi phí. Parser → resolver ngữ cảnh → đánh giá mơ hồ → semantic nếu cần → kiểm schema → Backend kiểm intent, evidence, target, scope, quyền, revision, slot, phủ định, đính chính, an toàn và xác nhận → hỏi lại hoặc workflow. Model không điều khiển Save, Apply, Delete hoặc Nutrition Target.
