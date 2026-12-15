# GymStar v5.7 · PR 230

Tiếp tục từ 1cc27b8e, đã tích hợp main 23b404d6. Giữ nguyên đường dẫn API và dữ liệu Dev A. Chính sách xem của HLV được cập nhật theo yêu cầu bổ sung bên dưới.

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

## Browser tích hợp · kiểm tra trên d5d7f2d2

Đã đo innerWidth, innerHeight và độ rộng tài liệu ở cả sáu kích thước nêu trên cho lịch học viên, đề xuất đơn và lặp, bộ chọn đổi lịch, kho và chi tiết giáo án, các bảng chia sẻ, hồ sơ cá nhân, bộ lọc, chi tiết bài tập, soạn dinh dưỡng, đánh giá và tạo kế hoạch. Không thấy tràn ngang ở cấp tài liệu. Dải nhóm cơ cuộn ngang có chip bị cắt ở cạnh. Chỉ kiểm tra một số thao tác ở từng màn, chưa xác nhận mọi trạng thái ở mọi kích thước.

- P01 chọn 14/12, Buổi 1 nhận đúng ngày, 18:00 cộng 45 phút ra 18:45. Chỉnh lại rồi xem trước vẫn đúng. Lịch lặp giữ ngày đầu, không đặt ngày cuối. Back đúng học viên.
- P02 tháng trống có tháng sau và tạo đề xuất, Back về danh sách thay đổi.
- P03–P05 mở kho cá nhân, đi đến Tin nhắn, chọn người, mở liên kết, xem trước mẫu 30 ngày, chọn lại. Khi thiếu hồ sơ có thể mở form và quay lại đúng chat. Chưa gửi hoặc lưu dữ liệu demo.
- P06–P07 vùng trống gọn ở 360×540, Ngực có 7 kết quả sau khi quay lại. Checkbox trên Web thiếu aria-checked mặc dù số lượng đúng. Bổ sung thuộc tính cho chip và lựa chọn bài.
- P08–P10 lịch sử ẩn khi soạn, chu kỳ có hạn riêng, thêm buổi thứ hai tự cuộn tới ngày 2, có xác nhận xóa và bỏ bản nhập. Ô phút rơi xuống dòng ở 360×400. Cho phép ba trường co cùng hàng.
- Đã kiểm tra lại P07 và P10 trên 23c888e5 ở cả sáu kích thước. Trạng thái chọn đúng và ba trường cùng hàng. Đổi học viên 20 lần, mở lịch đúng người cuối. Bảng chia sẻ giáo án vẫn mở sau gần ba phút và chọn lại được. P11 mới kiểm tra một số trạng thái. P12 chưa thực hiện chuỗi ghi liên vai trò qua Browser.

## Bổ sung sau 23c888e5 · Bỏ màn quản lý chia sẻ

- Bỏ nút ở chi tiết quan hệ và chuyển liên kết cũ về chi tiết. Giữ chia sẻ giáo án, chỉ số trong tin nhắn.
- Khi quan hệ chưa có bất kỳ cấu hình riêng nào, HLV đủ điều kiện trong quan hệ đang hoạt động được xem mục tiêu, kế hoạch, lịch sử tập và kế hoạch, số đo, nhật ký và mục tiêu dinh dưỡng. Truy vấn lịch sử mặc định bắt đầu từ kỳ hiện hành.
- Không cấp thêm quyền sửa, ảnh tiến trình hoặc đề xuất AI. Tôn trọng các quyết định cũ, kể cả từ chối, thu hồi và hết hạn. Dữ liệu và API cũ được giữ để tương thích. Không chạy migration.
- Kiểm tra lại giao diện của thay đổi bổ sung khi Browser kết nối lại. Cần khởi động backend mới để sử dụng quyền xem tự động.
