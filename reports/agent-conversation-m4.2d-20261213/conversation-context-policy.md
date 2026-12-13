# Ngữ cảnh tối thiểu

Backend nạp draft theo conversation, actor, erased_at, expires_at, trạng thái NEEDS_INPUT hoặc DRAFT_READY. PendingPlan còn hiệu lực phụ thuộc actor, subject, conversation và coaching period. Khi có đúng một draft, đọc lại bằng service có kiểm quyền. Không lấy ID do model đưa ra. Không tự chọn draft mới nhất khi có nhiều đích. Trường hợp yêu cầu tạo thêm rõ ràng vẫn theo router hiện hành.

|Ngữ cảnh|Hành vi|
|---|---|
|Trống, draft đã hủy hoặc hết hạn|Chỉ xét tạo khi có mục đích lập kế hoạch. “Đổi thành 3 buổi” phải hỏi đích.|
|Pending|Ưu tiên trả lời câu hỏi và giữ dữ liệu trước. Không gửi model.|
|Một draft đang hỏi thêm|Tiếp tục qua luồng chỉnh sửa hợp lệ.|
|Đã sinh|Hỏi lại nếu dữ liệu cũ xung đột hoặc mục tiêu mới chưa rõ đích.|
|Đang sinh, không thuộc tập draft mở|Không cấp quyền model chỉnh bản đang sinh. Guard lifecycle hiện tại vẫn áp dụng.|
|Nhiều đích|Hỏi lại khi chưa có chỉ định rõ ràng.|

Snapshot cho ASSIST gồm số draft, trạng thái, domain, câu đang chờ, các giá trị đã có. Chỉ version, câu tổng hợp, cờ pending và domain parser đi đến adapter. Hiện chỉ cho gọi khi không có đích nên không gửi preferences, lịch sử, ID hoặc hồ sơ. Thay đổi quyền, run, period, danh sách draft, pending hoặc revision trong lúc chờ làm kết quả hết hiệu lực. Nhánh so revision của draft có sẵn là phòng vệ bổ sung, không tạo cuộc gọi khi có draft.
