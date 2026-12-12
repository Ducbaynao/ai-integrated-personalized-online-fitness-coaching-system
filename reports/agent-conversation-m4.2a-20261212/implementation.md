# ChatGiHiHi M4.2A · Chuẩn bị CV-13

CV-12 IN_REVIEW. CV-13 và CV-14 TODO. Giữ working tree kế thừa. Không dùng model, cổng 8080, DB dev hoặc bundle điện thoại.

- app/api/routes/internal_intent.py và app/core/config.py bổ sung adapter OpenAI qua HTTPX và quota semantic QA trong SQLite. Mặc định tắt. Xem [audit](ai-architecture-audit.md), [hợp đồng](semantic-classifier-contract.md), [adapter](real-provider-adapter.md), [quota](quota-guard.md).
- tests/test_intent_qa.py và AiPlanRangeAcceptIntegrationTest kiểm tra đường thật giữa hai service dưới transport giả, gồm khóa nội bộ, deadline, thu hồi và trạng thái muộn. Xem [HTTP](spring-fastapi-integration.md).
- AiAgentConversationService hỏi phạm vi trước khi đổi giờ trên các ngày đã sinh. Không chặn ghi nhận sở thích trên bản đang thiếu dữ liệu. Giữ 47/49 baseline. [Ma trận](acceptance-matrix-c01-c16.md) và [trace](acceptance-http.txt).
- PlanRangeGenerationService, PlanRangeGenerationServiceTest và ScopedPlanEditTest kiểm tra catalog có nhiều ứng viên, không chọn tùy ý và bảo vệ lịch nhiều bài. Fixture dùng lại mã thay vì seed ngẫu nhiên. [Row](catalog-ambiguity.md).
- MonthlyPlannerService, MonthlyPlannerReadPort, PlanRangeAcceptHandler, PlanDayPatchAcceptHandler, monthly-planner.yaml, plannerDraft.ts, aiAgent.ts và plannerSessionId.test.ts bảo toàn [sessionId](session-id-roundtrip.md).
- Cập nhật ba tài liệu agent-conversation ở docs/07-development. [Kết quả](regression-results.md), [JAR](candidate-and-rollback.md), [kế hoạch tiếp theo](m4.2b-implementation-handoff.md).
