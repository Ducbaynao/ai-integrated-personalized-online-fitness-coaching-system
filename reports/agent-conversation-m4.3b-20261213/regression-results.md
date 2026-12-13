# Kiểm thử đã chạy

|Phạm vi|Kết quả|
|---|---|
|Maven offline UTC, ContextBoundary, HybridPlan, SemanticEdits, SemanticRouting, AgentTimeContext và hai suite MonthlyPlanner|44 PASS, 2 SKIPPED|
|Maven offline UTC, 12 lớp Intent, Router, Draft, PlanRange generation, accept và concurrency|118 PASS, 17 SKIPPED|
|pytest test_context_qa, test_conversation_qa, test_ib_context, test_semantic_independent, test_time_context|103 PASS, 3 cảnh báo gồm quyền ghi cache|
|Ruff AI Service|PASS|
|npm run test:contracts|22 PASS|
|Jest Mobile liên quan QA, Agent, conversation, planner, navigation, preview, meal và timeline|32 suite, 189 PASS|
|npm run typecheck:mobile|PASS|
|npm run lint:mobile|0 lỗi, 31 cảnh báo|
|Wi-Fi smoke, Metro Android, kiểm hash, session logout, restart FastAPI|PASS|
|Smoke M4.3B và HTTP qua client Mobile|PASS|
|Device UAT, provider thật|NOT RUN|

Hai nhóm Maven không trùng lớp. Các test skipped nằm trong ContextBoundaryTest, HybridPlanTest, IndependentIntentTest và AiPlanRangeAcceptIntegrationTest. Log ở services/backend/target với tiền tố 43b. Không chạy lại trọn bộ từng mốc M0–M4.3A, chỉ các suite liên quan. Chưa chạy tình huống provider trả thiếu một ngày hay khóa màn hình thật. Không tính kết quả M4.3A cũ vào M4.3B.