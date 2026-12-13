# Hai đường xử lý độc lập

Trong shadow_evaluator.py, combined chỉ chọn kết quả hợp lệ nếu parser trả UNKNOWN. Cả ba câu đều thành UPDATE, nên kết quả live không bao giờ được xét. Trong Spring, AgentWorkflowRouter xét các route xác định trước rồi mới đến WorkflowIntentFallbackClassifier cho yêu cầu chưa phân loại và còn budget. Bộ phân loại READ cũ không hợp nhất slot lập kế hoạch.

M4.2D đặt điểm quyết định ngay sau PlanIntent.parse trong AiAgentConversationService. HybridPlan kết hợp snapshot Backend, thời gian đã đóng băng và evidence. Khi cần, HybridHttpProvider gửi một yêu cầu nội bộ qua loopback tới FastAPI. Phản hồi được kiểm tra hai tầng. Chỉ PlanReply đã kiểm tra mới có thể đi vào PendingPlan và luồng hỏi bổ sung. Backend quyết định tạo draft, hỏi lại hoặc tiếp tục. Không gọi endpoint shadow cũ làm writer.

|Chế độ|Hiệu lực|
|---|---|
|OFF|Mặc định. Không có bean hybrid ngoài profile semantic-qa.|
|SHADOW|Snapshot tại đầu lượt. Phân tích trong virtual thread riêng, bỏ kết quả. Không chờ provider, vẫn có chi phí đọc snapshot.|
|ASSIST|Chỉ cho QA cô lập. Có thể đề xuất CREATE workout khi chưa có đích. Không dùng model để sửa draft đã có.|

Test dùng HTTP/1.1 vì phiên đàm phán mặc định của Java với máy chủ thử nghiệm đã cho INVALID. Lần kiểm chứng với HTTP/1.1 có status 200 và đọc lại được preferences. Chưa xác định riêng nguyên nhân ở tầng truyền tải bằng packet trace.
