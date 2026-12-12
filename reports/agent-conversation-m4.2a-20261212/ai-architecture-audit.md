# M4.2A · Kiến trúc và cấu hình

|Đường|Trước|Sau|Nguồn và kiểm soát|
|---|---|---|---|
|Tạo, sửa, tiếp tục|Java|Java, hỏi phạm vi khi chuyển giờ không có đích|PlanIntent, PlanReply, AgentWorkflowRouter và AiAgentConversationService. WorkflowIntentFallbackClassifier cũ tách khỏi StructuredIntentClassifier. Quyền, nguồn, revision, commandKey và quyết định thuộc Backend.|
|Semantic|HTTP simulated|HTTP simulated hoặc OpenAI có cổng duyệt QA|HttpStructuredIntentClassifier, internal_intent.py. Khi không bật ai.workflow.semantic-classifier-enabled, không đăng ký HTTP bean. Không truyền ID, lịch sử hay tool.|
|Lịch tập|PlanRangeGenerationService → plan_range_generator|Như trước|AI_WORKFLOW_PLAN_RANGE_GENERATE_ENABLED, PLAN_RANGE_PROVIDER và PLAN_RANGE_MODEL. Mặc định model gpt-4o-mini-2024-07-18.|
|Thực đơn|NutritionMealPlanService → FastAPI|Như trước|AI_WORKFLOW_NUTRITION_MEAL_PLAN_ENABLED, NUTRITION_MEAL_PLAN_PROVIDER auto theo F02, NUTRITION_MEAL_PLAN_MODEL mặc định gpt-4o-mini-2024-07-18. Lưu có cờ riêng AI_WORKFLOW_NUTRITION_MEAL_PLAN_SAVE_ENABLED.|
|Kiến thức|Truy xuất nội dung được phép, có đường F01|Như trước|F01_PROVIDER, OPENAI_MODEL mặc định gpt-4o-mini-2024-07-18. Citation cần kiểm tra đủ điều kiện. READ không bảo đảm có gọi model.|
|Ảnh bài tập và InBody|Vision|Như trước|Cấu hình model mặc định gpt-4.1-mini-2025-04-14, provider auto theo F01.|

Đối chiếu app/core/config.py và tên cấu hình không nhạy cảm trong .env cục bộ thấy F01_PROVIDER, F02_PROVIDER và PLAN_RANGE_PROVIDER chọn openai. Đây là cấu hình trên đĩa. Chưa xác nhận biến môi trường của tiến trình đang phục vụ hay lịch sử billing. Không dùng cấu hình live để chạy QA. Số cuộc gọi model thật của phiên này bằng 0.

Cả hai adapter dùng Chat Completions, cấu hình OpenAI dùng chung và HTTPX. Đường semantic tách khỏi generator F02 và vòng lặp agent. Không tự chọn model thay thế. Chỉ đếm request và trạng thái, không ghi input vào ledger.
