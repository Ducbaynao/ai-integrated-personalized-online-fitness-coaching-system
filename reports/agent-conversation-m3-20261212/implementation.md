# M3 · khảo sát trước sửa

HEAD và working tree kế thừa M0–M2 với 120 mục status và 82 file tracked thay đổi. Mobile → sendTurn → PlanIntent → tryContinue → router → range context → FastAPI → materialize → domain validator → revision → Save → Planner Apply.

|Hiện trạng và bằng chứng|Xử lý|Rủi ro và test|
|---|---|---|
|PlanRangeGenerationService trả ex.getMessage, bỏ giờ sai, gom lỗi provider|Phân loại và lọc lỗi|Giữ reason cũ, test output lỗi|
|AiWorkflowCommandService chỉ đếm ngày ăn, reuse chỉ xét nonempty|Kiểm coverage theo kỳ và revision|Thiếu 2 ngày, retry và CAS|
|editProposedPlan đổi theo ngày ghi toàn bộ bài, chưa hiểu ordinal|Nhóm theo ngày và giờ, validate rồi commit|Ngày nghỉ, xung đột, GET, không đổi phần ăn|
|Chat và form cùng nhận summary|Kiểm tra card theo ID và revision|Stale form và retry|

## File M3

Backend modules/ai/application/service gồm PlanRangeGenerationService, PlanGenerationGuard (mới), AiWorkflowCommandService, AiAgentConversationService, PlanIntent, ScopedPlanEdit (mới). Mobile gồm StudentChatbotTabScreen.tsx, chatbotPresentation.ts, rangeClarification.ts. Test gồm AiPlanRangeAcceptIntegrationTest, IndependentIntentTest, ScopedPlanEditTest, conversation-m3.json, conversationM3.test.ts. Không thay code AI Service. Cập nhật roadmap, plan, progress, contract workflow và báo cáo M3. Không thay dataset, báo cáo và JAR M0–M2.
