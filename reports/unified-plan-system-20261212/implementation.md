# Phạm vi sửa

Backend
- AgentWorkflowRouter.java, AiAgentConversationService.java, AiWorkflowDraftService.java, AiWorkflowCommandService.java, PlanRangeAcceptHandler.java, NutritionMealPlanAcceptHandler.java xử lý ý định, ghép phần ăn sau khi đủ dữ liệu, tiếp tục revision và kiểm tra khi lưu.
- MonthlyPlannerReadPort.java, MonthlyPlannerService.java, NutritionReferenceMealTimeService.java xử lý rich day, chuyển đổi theo ID, bảo vệ version và áp dụng toàn khoảng.
- Kiểm thử AgentWorkflowRouterTest, AiNutritionMealPlanSaveIntegrationTest, MonthlyPlannerIntegrationTest, AiPlanRangeAcceptIntegrationTest, AiPlanRangeGenerateIntegrationTest, AiPlanRangeAcceptConcurrencyIntegrationTest, PlanRangeAcceptHandlerTest. Những fixture kiểm riêng tập yêu cầu lịch tập rõ ràng.

Mobile
- InlineWorkflowCard.tsx, WorkflowDraftPreviewSheet.tsx, PlannerDayEditor.tsx, PlannerLibrary.tsx, plannerDraft.ts, monthlyPlanner.ts, plannerLibraryApi.ts, monthlyPlannerApi.ts. Test savedMealPlanLibrary, planRangeWorkflowAndLibrary, unifiedPlanner.
- Cùng editor cho các nguồn. Sửa món có items theo trường tên, lượng và đơn vị. Món đổi chuyển CUSTOM_REFERENCE và làm mất hiệu lực tổng cũ. Món thủ công chưa có rich data tiếp tục dùng trường văn bản.
- Metadata nguồn dùng tại adapter để chọn đường tương thích. Không mở editor giờ riêng. Cơ chế snapshot Back và Apply riêng giữ nguyên.

AI Service và contract
- nutrition_meal_plan_proposer.py, test_nutrition_meal_plan_proposer.py. Giữ schema riêng cho từng generator. Spring ghép payload, không có RPC tổng hợp mới.
- inbody_extract.py và test_time_context.py chỉ sửa hai lỗi Ruff DTZ001, vẫn dùng giờ địa phương và kiểm đầu vào naive.
- contracts/openapi/monthly-planner.yaml, docs/08-ai/agent-workflow-extension-contracts.md, docs/07-development/agent-workflow-extension-progress.md.

Bổ sung sau hồi quy
- AiAgentConversationTimeContextTest dùng “1 tháng” cho thời lượng cần hỏi lại. Kiểm tra “10 ngày từ ngày mai” và snapshot qua nửa đêm vẫn giữ nguyên.
- AiAgentConversationScreen.tsx, StudentChatbotTabScreen.tsx, chatbotPresentation.ts và aiAgent.ts dùng cùng cách chọn lượt thao tác mới nhất. aiAgentConversation.test.tsx kiểm hai revision khác loại trên cùng ID.
- MonthlyPlannerService nhận cặp LEGACY_30_DAY và schemaVersion 1 khi không truyền mốc ISO. Dữ liệu cũ không cần ghi lại.
- Tài liệu đồng bộ tại docs/04-database/data-model.md và docs/06-ui-ux/component-specifications.md.

- plannerLibraryNavigation.test.tsx tách thao tác sửa ngày và thao tác lưu, thử lại, quay về lịch cá nhân thành hai test với cùng dữ liệu khởi tạo. Giữ các assertion và timeout cũ.
