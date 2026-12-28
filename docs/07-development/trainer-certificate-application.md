# GymStar · Đăng ký huấn luyện viên

Người dùng mở **Cá nhân → Trở thành HLV**, nhập thông tin cá nhân và chuyên môn, đính kèm 1–5 chứng chỉ, kiểm tra lại và xác nhận gửi. Mỗi tệp PDF, JPEG hoặc PNG có dung lượng tối đa 10 MB. Không yêu cầu chụp giấy tờ hay khuôn mặt.

Ứng dụng gửi từng tệp tới `POST /trainer-applications/documents`. Dùng `documentMediaIds` trong `POST /trainer-applications`. Chỉ dùng tài liệu riêng tư của người nộp đã qua quét. Mã chứng chỉ khai báo và ảnh định danh cũ không thay thế tệp chứng chỉ. Giữ lịch sử cũ. Hồ sơ thiếu chứng chỉ cần nộp bổ sung qua luồng từ chối kèm lý do và gửi lại.

Admin mở **Hồ sơ HLV**, xem hoặc tải tệp và đối chiếu nội dung trước khi phê duyệt. Hệ thống kiểm tra tệp và quyền truy cập. Quản trị viên đánh giá chuyên môn và tính xác thực của chứng chỉ. Gửi hồ sơ chưa cấp quyền huấn luyện.

Khi chạy local, truyền các biến CHAT_S3_* và CHAT_CLAMD_* từ cấu hình riêng vào tiến trình backend. Kiểm tra storage và scanner đều UP. Khởi động lại Metro sau khi đổi mã vì chế độ CI không tự tải lại.

Kiểm thử hồi quy gồm CoachApplicationScreen, TrainerProfileScreen, TrainerApplicationPages, TrainerApplicationIntegrationTest và AdminTrainerApplicationIntegrationTest. Kiểm tra thêm trên thiết bị thật với ba định dạng, hủy chọn, tệp quá lớn, mất kết nối, gỡ tệp cuối, tải lại và gửi lại sau từ chối.

## Gửi và xét duyệt

- Khi mở xác nhận, ứng dụng đọc `GET /trainer-applications/me/approval-impact`. Quan hệ đang hoạt động hoặc tạm dừng và lời mời chờ của học viên được cảnh báo riêng. Nếu chưa lấy được trạng thái, dùng lời nhắc có điều kiện. Việc kết thúc quan hệ chỉ xảy ra khi phê duyệt thành công.
- Admin xem hồ sơ theo ngày nộp giảm dần và mã giảm dần khi trùng thời điểm. Tìm sau 400 ms hoặc nhấn Enter. Xóa hết từ khóa đưa về tất cả trạng thái, trang đầu. Liên kết quay lại danh sách giữ bộ lọc và trang.
- Kiểm tra chứng chỉ trước khu vực xét duyệt. Khi phê duyệt hồ sơ đang chờ, kiểm tra cảnh báo quan hệ hiện tại. Ghi chú nội bộ tùy chọn được thu gọn, lý do từ chối bắt buộc. Lịch sử và thông tin kỹ thuật có thể mở rộng.
