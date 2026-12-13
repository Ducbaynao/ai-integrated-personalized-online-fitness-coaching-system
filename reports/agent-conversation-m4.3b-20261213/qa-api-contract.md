# Contract Spring QA

Bearer ngắn hạn, tiền tố /api/v1. Kiểm tra quyền trên Spring. Không đưa các route này vào hợp đồng production.

|Thao tác|Ý nghĩa|
|---|---|
|POST /ai/conversations/{chat}/turns|message, operationKey, turnId. Kết quả INFORMATION, đọc trạng thái riêng|
|GET /ai/qa-plans/{chat}|phase, id, revision, start, timezone, days, savedVersion của chủ sở hữu|
|POST /ai/qa-plans/{chat}/save|id và revision. Chỉ hiển thị đã lưu khi nhận SAVED|
|GET /planner/templates?includeDated=true|Kho học viên|
|PUT /planner/templates/{id}|SaveTemplate, expectedVersion, commandKey|
|GET /planner/active-selection và /planner/months/{yyyy-MM}|Phiên bản và lịch|
|POST /planner/templates/{id}/apply-range|Ngày đích, timezone, phiên bản, commandKey, replaceConfirmed và lựa chọn giờ gợi ý|

401 khi phiên hết hạn, 404 khi không có checkpoint thuộc tài khoản, 409 khi phiên bản cũ hoặc dịch sang ngày bận. Không tự retry mutation.