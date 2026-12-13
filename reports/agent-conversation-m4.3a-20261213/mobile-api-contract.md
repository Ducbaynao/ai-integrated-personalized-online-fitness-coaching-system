# API qua USB

|Phương thức|Đường dẫn|Nội dung|
|---|---|---|
|GET|/qa/session|204 nếu còn quyền|
|POST|/qa/session/logout|Thu hồi phiên hiện tại|
|GET|/api/v1/ai/conversations|Danh sách theo cursor và limit|
|GET|/api/v1/ai/conversations/{id}|Lịch sử theo trang|
|POST|/api/v1/ai/conversations|actorRole STUDENT và title|
|POST|/api/v1/ai/conversations/{id}/turns|message, turnId và operationKey|
|POST|/api/v1/ai/conversations/{id}/turns/{turnId}/cancel|Hủy lượt đang chạy|

Bearer QA, không cookie, không tự retry. Chặn subjectId tùy ý, file và lệnh ngoài danh sách. HTTP 401 kết thúc phiên, 403 báo thiếu quyền, mất mạng chuyển lỗi kết nối, timeout 15 giây. Không đưa nội dung lỗi thô vào UI. Lượt API thử nghiệm trả INFORMATION, SUCCEEDED và GET có cùng turnId. Không sửa OpenAPI production.
