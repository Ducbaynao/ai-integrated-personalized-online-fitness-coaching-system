# Bàn giao M3

1. CV-09 ưu tiên cao. Generator lịch sử vẫn UNKNOWN. B và C03 mô phỏng DAYS_EMPTY, không chứng minh lỗi cũ cùng nguyên nhân. Đối chiếu reason và kích thước đầu ra đã lọc, thử recovery trên một phần ăn lỗi mà phần tập còn hợp lệ. Không đổi token cap dựa vào mock.
2. CV-10 ưu tiên cao. X8 có FIRST_SESSION và 19:00, draft đang thiếu dữ liệu. Xác định buổi tập đầu có nội dung bằng ID ổn định sau generation, revalidate revision và các ngày còn lại. Không ghi preferredTime toàn cục. Tương tự với buổi thứ n, món và bữa. Bổ sung kiểm tra bản combined.
3. CV-11 đồng bộ thẻ sau chat và form, chọn draft bằng tên gọn, hiển thị lý do hỏi lại và retry cùng operation key. Kiểm tra app khởi động lại, quyền thay đổi và hai thiết bị.
4. Trong review M2 cần thêm mẫu độc lập sau tuning, câu phủ định lồng nhau, nhiều draft cùng mục tiêu, pending đồng thời và tham chiếu sau erasure. Chưa có provider structured production. Live và Device UAT cần kế hoạch riêng.
