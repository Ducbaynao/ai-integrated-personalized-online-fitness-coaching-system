# Đối chiếu 12/12/2026

HEAD 39f92a0329619e1351b9155304a6897b85d60145. Trước lượt này có 66 mục git status. Cổng 8080 PID 47944 và 8081 PID 34860 tại bước kiểm tra ban đầu. Chưa xác nhận URL bundle điện thoại.

- Chat đi qua AgentWorkflowRouter, AiAgentConversationService, AiWorkflowDraftService, AiWorkflowCommandService rồi handler theo loại. Nutrition được xét trước range, ngày không nêu mốc phải hỏi lại, số tuần chưa hỗ trợ. Hai generator có schema riêng. Khi trả lời thiết bị, command service trực tiếp sinh bài tập nên phải kiểm soát cả nhánh đó.
- Planner ghi monthly_planner_templates, nutrition ghi nutrition_meal_plans (V90), selections (V91–92) xác định lịch dùng. V93 lưu version và biên nhận giờ. Mobile ghép hai nguồn, giới hạn sửa nutrition ở giờ và sử dụng API riêng. meals và nutritionDay có thể lệch khi xóa hoặc đổi món.
- MonthlyPlannerService từng suy phạm vi thay thế theo nội dung. Mobile cũng lọc trùng lịch theo loại. Một ngày trống có thể để lại kế hoạch cũ. Lịch sử thực hiện và mục tiêu thuộc vòng đời riêng.
