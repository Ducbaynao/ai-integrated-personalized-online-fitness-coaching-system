# Một lượt replay, sáu lượt giả

|Lượt|Nguồn|Kết quả|
|---|---|---|
|1|Result2 Luna cũ PARTIAL|GAIN, HOME, 35 ngày, 3 buổi. Hỏi ngày bắt đầu|
|2|Fake VALID|Theo TimeContext 13/12/2026, tuần sau từ 14/12/2026, hết 17/01/2027. Hỏi dụng cụ|
|3|Fake VALID|WEIGHTS, count 2, kg 5. Hỏi số phút|
|4|Fake VALID|45 phút mỗi buổi|
|5|Fake VALID|EVENING, không gán giờ cụ thể|
|6|Fake VALID|Frequency 3 → 4, giữ phần còn lại|
|7|Fake PARTIAL|Parser ghi busy WED, giữ nguyên bốn buổi và các dữ kiện khác|

Lượt 7 cố ý trả danh sách facts trống để kiểm tra parser giữ ràng buộc khi semantic thiếu dữ kiện. Không gán kết quả fake cho Luna. Context vẫn đủ và executable=false. DB chỉ có thay đổi của cuộc hội thoại QA. Không gọi provider ở bất kỳ lượt nào.

Guard dữ liệu riêng tư R2 không nhận date ISO trong temporary. ContextInterpreter.wire giữ mốc tuyệt đối date/endDate tại Spring và gửi start tương đối khi có. Đây là giới hạn cần lưu ý với các lượt dựa trên mốc tuyệt đối. Không thay bộ lọc R2.
