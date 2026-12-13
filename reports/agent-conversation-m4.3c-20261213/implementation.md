# M4.3C · Kiến trúc QA ngày 13/12/2026

CV-13 IN_REVIEW. Chủ dự án xác nhận phần đã thử của B chạy tốt trên điện thoại. Các ô riêng A–R của B và nghiệm thu C trên điện thoại vẫn để mở.

## Đường chạy

AgentQaRoot → StudentChatbotTabScreen → aiAgentApi → agentQa.ts → Spring QaJobs → AiAgentConversationService.sendTurn → ContextPreview (QaPreview + QaPlans) → QaBlocks → FastAPI /internal/qa/blocks → Client → Responses HTTP loopback. Sau kiểm tra, MonthlyPlannerService.validateDatedDays → CAS public.qa_preview → QaDraft. Người dùng chọn Save → saveTemplate → kho Unified Planner. Người dùng chọn Apply → apply-range → GET months → HomeScheduleTimeline hoặc PlannerDaySummary.

B chuyển sang QaPlans.localPlan ở pha thu thập, xác nhận và chỉnh sửa. Nhánh này có thể bỏ qua ContextInterpreter, QaDialogue và QaMerge. Đó là lý do chỉ sửa bộ giải nghĩa FastAPI không thay được lượt “Đồng ý”. C đặt hook ngay quanh transition. Các lượt ngoài nhánh này vẫn có thể đi qua bộ hiểu ngữ cảnh B trên loopback. Các cờ QA_TASKS chỉ điều khiển bốn tác vụ mới. PlanRangeGenerationService và AiWorkflowCommandService/AiWorkflowDraftService phục vụ workflow khác có vòng đời riêng. C dùng chung chat, cấu trúc Day, validation và Planner, giữ nháp trong checkpoint QA. Không thêm command hoặc bản ghi draft production.

build_id.py --blocks ghép src/main, src/qa, src/qa-id, src/qa-b, src/qa-c vào thư mục build mới. JAR mặc định B vẫn giữ nguyên. ContextPreview mặc định 3 giây, chỉ worker C có ngân sách 115 giây. HTTP từng lượt Mobile giữ 15 giây, polling tối đa 120 giây. Java dùng HTTP/1.1 trên loopback. Namespace qa43_ tách hợp đồng mới khỏi schema semantic B.

## Hợp đồng, quyền và phục hồi

* POST /api/v1/ai/qa-plans/{chat}/jobs nhận turnId, operationKey, message và version checkpoint. GET cùng đường dẫn lấy trạng thái gần nhất, thêm /{id} để đọc một job. POST /{id}/cancel để hủy. Route tạo turn đồng bộ bị chặn riêng ở C. Mọi lượt đều cần vé QA. Phiên mới cùng chủ có thể đọc lại. GET job trả version, id, state, progress, diagnostics, reason và answer khi hoàn tất.
* PostgreSQL chat_qa kiểm nonce trước khi tạo public.qa_job. Không migration dev. Một job QUEUED/RUNNING mỗi chat, khóa id và actor/chat/op, replay chỉ nhận cùng checksum và sid. Xung đột trả 409. Worker kiểm phiên và version giữa count và generation, sau phản hồi và tại CAS. Khóa hàng và cờ published cùng transaction bảo vệ cuộc đua hủy. Khi thu hồi giữa lượt, kết quả muộn không trở thành nháp.
* DONE, CANCELLED hoặc FAILED. Mở lại đọc GET, không tự POST lại. Khởi động lại Spring cùng DB đánh dấu job dở FAILED, RELOAD_CHECKPOINT nếu đã publish. Các block đã kiểm tra lưu riêng trong hàng job để đối chiếu. Giữ bản nháp tốt gần nhất. Không tự ghép block cũ vào job mới hoặc tiếp tục phiên tính phí. Đóng launcher kết thúc DB dùng một lần.
* Chọn chat cụ thể, một draft mỗi chat. Không chọn nháp mới nhất toàn tài khoản. Save kiểm id/revision, phiên và version template. Chỉnh tay xung đột với tính lại được chặn bảo thủ, có thể cần chọn ngày cụ thể. Không tự lưu, Apply, ghi Food Log hay Nutrition Target.

## Dữ liệu và giới hạn

* QA_OFFLINE_TASKS nhận danh sách semantic,workout,meals,wording hoặc none. Diagnostics ghi LOOPBACK theo tác vụ đã hoàn tất, LOCAL cho logic cục bộ. Không quy chi phí hay chất lượng thực cho fake. Semantic chỉ nhận cụm từ trong danh sách cho phép. Ghép dữ kiện có bằng chứng độc lập, ví dụ “ăn thuần thực vật”. Từ chối trường suy diễn. Wording chỉ chọn câu hỏi theo trường thiếu, Backend giữ nội dung câu và trạng thái.
* Catalog QA tự biên soạn từ 7 bài mẫu B cộng chùng chân và nâng tạ sang hai bên. Mã E theo request chỉ ánh xạ tới bài QA đang hoạt động. Lọc tạ theo kg. Không có ID người dùng hay lịch sử thô trong payload. Bài có số hiệp, lần, nghỉ và thời lượng ước tính bằng số hiệp nhân (5 giây mỗi lần cộng nghỉ). Chưa hỗ trợ mọi loại dụng cụ hay động tác tính theo giây độc lập.
* Chia khối tối đa 7 ngày. Backend cung cấp chỉ số ngày, mục tiêu, giới hạn phút, kg, mã bài cuối khối trước. Bữa ăn dùng F1–F7, danh sách món mẫu tổng hợp, nhiều món tính theo g, không tra catalog thật. Backend giữ giờ gợi ý và giờ đã chọn tách biệt, CUSTOM_REFERENCE và UNVERIFIED. Không điền dinh dưỡng chưa biết. Dị ứng không đủ chứng cứ hoặc loại trừ trùng món mẫu thì dừng hỏi lại. Không xem đây là bộ kiểm định thành phần thực phẩm. Khối ăn dùng chung ràng buộc và khung giờ, chưa tối ưu độ đa dạng giữa các tuần.
* Chỉ công bố sau khi đủ ngày theo thứ tự, đủ phiên/tuần, ngày bận, giới hạn thời gian, mã hợp lệ và validation Planner. Fake dùng dữ liệu tổng hợp và số token cố định, tính tự nhiên và mức phù hợp của đề xuất thật chưa được đo.
