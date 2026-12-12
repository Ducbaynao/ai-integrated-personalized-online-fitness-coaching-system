# M2 · khảo sát trước sửa

Mobile Chat → API sendTurn → prepare → thử tiếp tục pending/draft → AgentWorkflowRouter → draft service/command hoặc knowledge agent → validation → finalize → Mobile.

|Quan sát M1|Nguyên nhân|Hướng xử lý|
|---|---|---|
|X13/14|Pattern create yêu cầu dấu, PlanReply chỉ lowercase|Chuẩn hóa trước cả hai nhánh|
|X8|preferredTime là toàn cục, guard hỏi lại ngày|Nhận scope, chặn patch toàn cục, CV10 xử lý thao tác|
|D|Nhánh simulated không có câu trả lời chuyên môn, guard câu hỏi trùng lặp|Chặn trước mutation, phân biệt mock|
|X10|Setup lặp create cùng mục tiêu và thời lượng bị dedup|Giữ fixture gốc và đối chứng hai draft|
|X16|MockitoBean mealProvider mặc định tắt|Tách fixture|
|Phủ định|contains mục tiêu trên toàn câu|Tách mệnh đề|
|UNKNOWN|Khi thiếu classifier, router sang knowledge mặc định, model không có quyền tạo draft|Làm rõ khi chỉ dẫn mơ hồ|

Lỗi generator lịch sử UNKNOWN. Trước M2 có 114 mục status tại HEAD 39f92a0. Không quy các thay đổi này cho M2.

## Thay đổi trên nền M1

- Backend modules/ai/application/service/PlanIntent.java mới. Chuẩn hóa NFC, cụm từ viết tắt, mệnh đề đính chính, câu hỏi và phạm vi. Giữ nguyên tin gốc khi lưu turn và khi gọi knowledge agent.
- PlanReply.java và MealPlanChatPreferences.java xử lý dụng cụ, dị ứng có phủ định, tiếp tục hội thoại. Dùng PlanTime và AgentDateResolver của M1.
- AiAgentConversationService.java tạo một kết quả trước khi ghép PendingPlan hoặc gọi tryContinuePendingDraftFromChat. Tra theo mục tiêu, thứ tự turn và tập draft mở. Giữ đường command, revalidation và finalize sẵn có.
- AgentWorkflowRouter.java tách câu hỏi trước khi lập lịch, thu hẹp quyền của classifier và áp deadline. StructuredIntentClassifier.java bổ sung contract nội bộ cho port cũ. Không thêm router thứ hai.
- Test PlanIntentTest, AgentWorkflowRouterTest, AiPlanRangeAcceptIntegrationTest, resources/conversation-m2.json. Không đổi dataset M0. Cập nhật ba tài liệu agent-conversation ở docs/07-development và agent-workflow-extension-contracts ở docs/08-ai.
- Không sửa Mobile hay AI Service. Model không có quyền thay quyết định Backend. Các câu ngoài từ vựng vẫn có thể sang knowledge chung và bị từ chối khi không đủ evidence.
