# GymStar v5.7 · PR 230

Tiếp tục từ 1cc27b8e, đã tích hợp main 23b404d6. Giữ nguyên API, dữ liệu Dev A và chính sách truy cập.

## Kiểm tra mã và các thay đổi

| Mục | Phát hiện và xử lý | Cần kiểm tra trên giao diện |
| --- | --- | --- |
| P01 | Lịch ngày chỉ truyền quan hệ. Truyền thêm ngày địa phương, tính thứ Hai tuần đầu theo số tuần buổi tập. Báo trước ngày khác và giữ tuần chọn thủ công. | Kiểm tra quay lại, đổi người, ngày qua năm, 30/45/60 phút và lặp. |
| P02 | Hai màn điều hướng ngược nhau. Dùng chế độ chọn riêng có Back, tháng sau và đề xuất mới khi có quyền. | API phân trang theo tháng. Không khẳng định chưa từng có lịch từ một trang trống. Backend quyết định xung đột và quyền cuối cùng. |
| P03 | Kho cá nhân lặp nút bị khóa cho từng mẫu. Gộp hướng dẫn, giữ kiểm tra khi áp dụng. | Chia sẻ mở Tin nhắn, cần chọn người và chọn lại giáo án. Không gửi ngầm. |
| P04 | Phân biệt Giáo án, Chỉ số, Tệp tin, Liên kết với Kế hoạch huấn luyện. | Thử gửi lại và chuyển hội thoại. |
| P05 | Dùng lại form hồ sơ cá nhân từ chat, giữ màn hội thoại trong stack. Chặn truy vấn khi chưa có hồ sơ. | Kiểm tra lưu thành công, hủy và bản nháp sau khi cập nhật quyền. |
| P06 | Khung ảnh trống dùng tỷ lệ của ảnh thật. Dùng chiều cao tối thiểu riêng. | Kiểm tra ảnh lỗi và viewer. |
| P07 | Rút gọn nhóm cơ, ưu tiên nhóm phổ biến, giữ chip đã chọn và footer. | Kiểm tra Ngực và quay lại từ cả ba bộ chọn. |
| P08 | Lịch sử điều chỉnh nằm ngoài điều kiện soạn. Tách tổng quan, soạn và xem trước. | Kiểm tra chỉnh lại và lỗi gửi. |
| P09 | Dùng ngày bắt đầu làm tiêu đề, hạn đánh giá riêng và nhãn trạng thái. | Kiểm tra chu kỳ dài, múi giờ và vị trí cuộn. |
| P10 | Giữ accordion, thu gọn ghi chú, xác nhận xóa buổi theo ID cục bộ. | Kiểm tra thêm nhiều buổi và lưu nháp. |
| P11 | Giữ nút quay lại khi thiếu quyền xem lịch, phân biệt trống và lỗi. | Chưa rà toàn bộ màn con. |
| P12 | 221 test tích hợp đạt trên PostgreSQL Testcontainers. | Chưa chạy toàn bộ chuỗi liên vai trò trên cùng một fixture giao diện. |

## Bằng chứng

- Chat 33, lịch hẹn 11, kế hoạch 14, lịch lặp 11, đổi lịch 11, đề xuất lịch 33, dinh dưỡng 11, số đo 28, hồ sơ HLV 18, đăng ký HLV 20, Admin 31.
- Chat có kiểm tra snapshot 30 ngày, khoảng ngày qua năm, quyền người nhận, lỗi quét và gửi lại. Không suy luận đã thử scanner thật từ test giả lập.
- Demo chỉ đối chiếu số lượng. Đang huấn luyện 5 người, 71 buổi, 426 hiệp. Tạm dừng 1 người, 13 buổi, 156 hiệp.
- Các kích thước cần kiểm tra là 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768. Chưa nghiệm thu sau đăng nhập. Expo Go thiết bị thật chưa chạy.
