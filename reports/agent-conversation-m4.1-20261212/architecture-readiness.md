# Kiến trúc M4.1

|Chặng|Production|Kiểm chứng và giới hạn|
|---|---|---|
|Soạn và gửi|StudentChatbotTabScreen → aiAgentApi.sendTurn → /api/v1/ai/conversations/{id}/turns|Mobile dùng API Spring. HTTP test dùng Java HttpClient, JWT ký bởi JwtEncoder của profile test. Không có thiết bị tham gia.|
|Xác thực|Spring Security, AiAgentConversationController.SendTurnRequest → AiAgentConversationService|UUID chủ tài khoản, vai trò và quyền trên conversation được kiểm lại. GET khác người 403.|
|Hiểu câu|PlanIntent, PlanReply, PlanTime, AgentDateResolver|Nhận diện câu hỏi, phủ định, tạo mới, số ngày và tham chiếu. PendingPlan khôi phục phần còn thiếu theo người và conversation. Nhiều đích cần làm rõ.|
|Điều phối|tryContinuePendingDraftFromChat, editProposedPlan, AgentWorkflowRouter|Câu tiếp tục hoặc sửa đã xử lý không đi qua classifier. Chỉ nhánh chưa khớp mới thử ObjectProvider. Nếu không có bean, giữ nhánh knowledge mặc định.|
|Sinh tập|WorkflowRangeContextBuilder → PlanRangeGenerationService → /internal/v1/workflows/plan-range/generate|Trong Flow A–E, HTTP server cục bộ tạo kết quả giả lập. ID thật lấy từ catalog PostgreSQL. PlanRangeDomainValidator chạy thật.|
|Sinh ăn|WorkflowNutritionContextBuilder → NutritionMealPlanService|Fixture thay proposeAndCompute bằng dữ liệu thử rồi gọi revalidateEditedDraft thực qua port catalog. Không đo chất lượng sinh model.|
|Sửa và lưu|ScopedPlanEdit, ScopedMealEdit, AiWorkflowCommandService, AiWorkflowDraftService|Kiểm quyền, nguồn, version và trạng thái. ai_conversation_turns, ai_workflow_drafts, revision cùng receipt là bằng chứng Backend. Người dùng ACCEPT mới tạo template.|
|Đọc lại|AiWorkflowDraftController → WorkflowDraftView hoặc WorkflowCommandResponse → InlineWorkflowCard|So khớp draftId, revision, auth epoch và capability epoch. GET lỗi có tải lại.|
|Kho và lịch|plannerLibraryApi, MonthlyPlannerController, MonthlyPlannerService → templates, apply-range, months|HTTP kết hợp ghi monthly_planner_templates và đọc tháng từ server. Mobile PlannerSession và Dashboard dùng dữ liệu tháng. Chưa kiểm trực tiếp màn hình thiết bị.|

Phân loại ngữ nghĩa có bean HTTP mới nhưng mặc định tắt. Adapter AI chỉ có provider mô phỏng. Không suy cờ của dịch vụ đang chạy từ cấu hình source. Chưa kiểm HTTP mới cho mọi đường media, lịch từng loại, CRUD mục tiêu và hồ sơ, hay toàn bộ lifecycle multi-device.
