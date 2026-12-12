# API và Mobile

OpenAPI trước QA thiếu các path draft và workflowDraftSummary trên turn. Bổ sung GET và PATCH /ai/workflows/drafts/{draftId}, POST clarify và decision, revision, commandKey và phản hồi 202. Schema AiWorkflowSnapshot cho phần chung. payload vẫn là object mở theo workflow. Không thay các route public hiện có. Endpoint classifier là nội bộ và FastAPI khai báo request/response qua Pydantic.

|Dữ liệu|Đối chiếu|
|---|---|
|draftId, revision, operationKey|AiAgentConversationController và AiWorkflowDraftController, aiAgentApi.ts, WorkflowDraftView trong types/aiAgent.ts. HTTP dùng lại operationKey và commandKey. 409 khi revision cũ.|
|sessionId và itemId tập|Có trong GET payload. Không có sessionId trên MonthlyPlannerService.Exercise phẳng. Không suy quan hệ theo giờ khi mở lịch cũ.|
|mealId, itemId, danh sách món, giờ|Kiểm draft, template và GET tháng. plannerLibraryApi chỉ giữ time HH:mm hợp lệ, không ghi suggestedTime thành giờ đã chọn. ID fallback chỉ phục vụ hiển thị.|
|Trạng thái sinh và retry|HTTP B kiểm NEEDS_INPUT, giữ ngày tập và retry cùng key. A/D xác nhận DRAFT_READY. E kiểm CANCELLED.|
|Validation và lỗi|Giữ UNVERIFIED. Hiển thị hướng dẫn tập lại trong thẻ. Không lấy nội dung exception làm thông báo thành công.|

Mobile Jest gồm planRangeWorkflowAndLibrary, conversationM3, chatbotWave6, workflowDraftPreview. Kiểm form stale, phản hồi đảo thứ tự, đổi tài khoản, GET lỗi và retry, mất phản hồi Save, double tap và trạng thái đã lưu. Hai HTTP client mô phỏng cạnh tranh, không phải hai điện thoại. Chưa kiểm app bị hệ điều hành đóng khi offline, khôi phục key qua cold start, thu hồi quyền giữa thao tác trên điện thoại hoặc hiển thị Dashboard thật. Các kiểm thử đó vẫn NOT RUN.
