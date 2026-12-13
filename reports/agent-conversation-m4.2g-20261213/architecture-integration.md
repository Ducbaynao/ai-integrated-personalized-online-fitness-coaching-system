# M4.2G · khảo sát trước khi sửa

Dấu vết thật của M0 trong target/m42f-m0.log và m42f-m0.json. POST ai/conversations/{id}/turns với operationKey. P1 phân giải 14 ngày, PLAN_RANGE_CREATE, CLARIFICATION_REQUIRED và WF_CONTEXT_NEEDS_INPUT. Mobile nhận response của Spring. Không có chứng cứ đã hiển thị trên thiết bị.

AiAgentConversationService.loadAndVerifyAccess và prepare kiểm quyền, cấp run, turnIndex và AgentTimeContext. Idempotent hit ra trước PlanIntent.parse. PlanTime/PlanReply chuẩn hóa thời gian và preference, AgentWorkflowRouter phân luồng. StructuredIntentClassifier có cờ riêng. AiWorkflowDraftService và AiWorkflowCommandService giữ quyền draft và lệnh. PendingPlan.load đọc PLAN_SOURCE theo actor, subject, conversation, coaching period và TTL 24 giờ. Bản có draft sau đó làm mất hiệu lực pending.

HybridPlan và HybridHttpProvider chỉ profile semantic-qa. OFF mặc định. SHADOW cũ chạy virtual thread, không nhận kết quả. Context ở Java có preferences và waitingFor nhưng Interpretation v3 chỉ có version/message/domain/pending. Proposal thiếu nhiều thao tác, evidence theo trường ngoài slot, các ràng buộc cần giữ và target chưa biết. indexed yêu cầu chữ “thứ”. Java và Python đều phân loại intent, chuẩn hóa ordinal/giờ và tự suy phạm vi. Python Shadow trước đây quản lý thêm state trong process, không phù hợp nhiều worker. safe_diagnostics chỉ lọc metadata.

Quyết định trước triển khai: tách extract thành module thuần. Tiếp tục dùng biên FastAPI kiểm quyền, bổ sung contract QA riêng. Spring giữ snapshot và quyết định sau kiểm tra lại. Chỉ test host cấp transport local và lưu checkpoint tổng hợp, không thay luồng ghi nghiệp vụ hoặc response chính.
## Sau tích hợp

Ở nhánh có observer, virtual thread truyền Snapshot đã rút gọn vào ContextHost.observe. ContextInterpreter dùng JDK HTTP/1.1 loopback, tắt proxy và redirect. host.py chạy FastAPI bằng uvicorn, không mở app production. Sau validation, Spring đánh giá trạng thái còn hiệu lực. Quan sát chỉ xuất VALID hoặc DISCARDED. Không có ghi DB nghiệp vụ hay thay thông điệp trả Mobile từ observer.

Đường test hội thoại dùng cùng ContextInterpreter qua ContextHost.exercise. Phần này chạy trong Spring test trực tiếp, không qua controller chat. Các trường và câu hỏi là quyết định dự kiến. Không phải bằng chứng người dùng đã thấy chúng.
