# Khi nào cần semantic

|Tín hiệu|Quyết định|
|---|---|
|Đọc, hủy, tiếp tục, retry, câu hỏi, parser đủ dữ liệu|DIRECT, giữ router hiện tại|
|UPDATE không có đích, không đủ dấu hiệu lập kế hoạch|UPDATE_WITHOUT_TARGET, hỏi giáo án nào|
|Mục tiêu, kỳ, tần suất và mong muốn lập lịch tập, không có đích|UNMAPPED_EVIDENCE, xét lại CREATE|
|CREATE workout thiếu bộ tạ hoặc khung giờ có bằng chứng|INCOMPLETE_SLOTS, xét bổ sung|
|Nhiều đích, đại từ chưa rõ, phủ định hành động, nhiều khung giờ, ordinal kèm đích mơ hồ|MULTIPLE_TARGETS, UNRESOLVED_REFERENCE, NEGATED_ACTION hoặc AMBIGUOUS_SCOPE, hỏi lại|
|Bận/rảnh không có lệnh|AVAILABILITY_WITHOUT_ACTION, không dịch lịch|
|Xung đột dữ liệu đã xác nhận hoặc domain không giải quyết được|CONTEXT_CONFLICT, hỏi lại|
|Quota thiếu, timeout, response sai, snapshot khác|NO_BUDGET, TIMEOUT, INVALID, STALE, bỏ proposal|

UNKNOWN thông thường tiếp tục qua router cũ. Không kích hoạt theo độ dài. Chặn outbound với dữ liệu nhạy cảm nhận biết được, câu trên 600 ký tự, phủ định hay yêu cầu cần làm rõ. Chỉ dùng dữ liệu tổng hợp, bộ lọc chuỗi không đủ để cho phép dữ liệu cá nhân.

Metric nội bộ theo lượt đi qua HybridPlan gồm turns, parser, semantic, reason, useful, ask và latencyNanos. useful là có slot semantic được chấp nhận. INVALID gộp lỗi adapter và validation. Các bộ đếm nằm trong process, không phải dashboard chi phí. Log debug chỉ có mã, cờ và elapsedMs. Chi phí API phiên này 0 USD.
