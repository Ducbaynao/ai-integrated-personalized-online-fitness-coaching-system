# M4.2D · CV-13 IN_REVIEW

Ngày 13/12/2026. Mục tiêu là dùng semantic có chọn lọc ngay trong đường hội thoại QA và giữ Backend quyết định. Không mở thêm phiên live. [So sánh](parser-vs-hybrid.md) và [kết quả](regression-results.md).

## Thay đổi

- Backend thêm HybridPlan, HybridHttpProvider và PlanAvailability trong modules/ai/application/service, nối tại AiAgentConversationService. Không thay API Mobile hay schema lưu trữ.
- FastAPI thêm app/api/routes/internal_interpretation.py, đăng ký theo môi trường trong app/main.py. Host tests/test_intent_qa.py chỉ inject fixture giả. Kiểm tra schema và bằng chứng bằng tests/test_hybrid_interpretation.py.
- Backend kiểm tra HybridPlanTest, AiPlanRangeAcceptIntegrationTest và fixture hybrid-create.json. IndependentIntentTest và PlanIntentTest cho phép chọn output riêng để bảo toàn kết quả cũ.
- Thư mục này chứa [kiến trúc](hybrid-routing-architecture.md), [trigger](semantic-trigger-policy.md), [contract](semantic-contract-v3.md), [hợp nhất](slot-merge-policy.md), [thời gian](temporal-and-availability.md), [context](conversation-context-policy.md) và [quyền](backend-authority.md).

## Kết quả thực thi

Trong Spring → FastAPI giả → PostgreSQL Testcontainers, Q1 ghi preferences vào draft đang hỏi thêm. Q3 hỏi lại và giữ nguyên fingerprint các bảng nghiệp vụ. Q2 sửa cùng draft, revision 1 lên 2, retry vẫn 2. Trình tự này nhằm kiểm tra Q3 trước khi đổi thiết bị tập. Replay A/B/C/D dùng ba tình huống riêng theo thứ tự gốc.

Fixture ban đầu thiếu bài dùng dây nên Backend trả NO_SUITABLE_EXERCISE_CANDIDATES. Bổ sung Band Row chỉ trong DB test. Không bỏ guard catalog hoặc tạo bài trên runtime.

## Giới hạn

ASSIST chỉ cho nhánh lập kế hoạch tập có evidence kiểm tra được. Không có dịch vụ LLM thật phía sau route mới. Câu mơ hồ và nhiều đích ưu tiên hỏi lại. Regex chưa đủ chứng minh xử lý tổng quát mọi mệnh đề. Chưa đo độ chính xác hoặc độ trễ live v3, chưa có Device UAT.
