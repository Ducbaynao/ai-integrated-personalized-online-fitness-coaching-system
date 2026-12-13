# Trả lời qua API

[Xem 14 câu trả về](messages.txt). Kiểm assistantMessage có nội dung, dưới 180 ký tự, không lặp thương hiệu, không có mã WF_, JSON, ép DD/MM hay tuyên bố đã lưu hoặc áp dụng.

- Chưa chọn → “Bạn muốn chỉnh giáo án nào?”. Chọn “Giáo án vừa tạo” khi chỉ có một draft trong chat → 06:00. Đính chính sau restart worker → 06:30.
- X8 đối chứng có SESSION thật → buổi 1 lúc 19:00. Lỗi hiểu “đầu” thành đậu phụ sau bỏ dấu đã được xử lý cho mẫu này.
- X10 hai draft thật liên kết cùng conversation bằng SQL → báo snapshot thay đổi, lượt mơ hồ tiếp theo hỏi giáo án nào. Không chứng minh chọn theo tên giữa hai draft.
- Tiếp tục sau whey không hỏi lại ngày. Hủy dừng đề xuất. MOVE đúng thứ và giữ giờ. Yêu cầu hỗn hợp trả câu hỏi phần nào trước, kiểm ba giá trị qua SQL. Câu trả lời chung chưa liệt kê từng phần. Câu whey là mẫu QA, không gọi knowledge.
