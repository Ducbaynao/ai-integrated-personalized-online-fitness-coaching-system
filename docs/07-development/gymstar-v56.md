# GymStar v5.6 — kiểm tra trước khi duyệt

Base main efb4afbc. Draft, chưa nghiệm thu giao diện. Không thay đổi migration, danh mục hoặc ảnh bài tập.

## Phát hiện và phạm vi

| Khu vực | Hiện tượng và nguyên nhân | Thay đổi |
| --- | --- | --- |
| Admin | Bản trước cho mở duyệt khi không có tài liệu. Nút dựa vào PENDING và trạng thái gửi. API thiếu bước kiểm tra lại trước khi cấp trạng thái. | Hồ sơ có fullName hoặc có ảnh định danh cần đủ ba loại ảnh riêng biệt, CLEAN và đúng loại tệp. API kiểm tra thêm dữ liệu trong storage khi duyệt. Giữ từ chối độc lập. |
| Lịch hẹn | Mở từ học viên vẫn hiện bộ chọn chung | Đi thẳng đến form khi xác định được một học viên hợp lệ. Giữ bộ chọn ở lịch chung. |
| Lịch thường và lặp | Gợi ý tuần và dữ liệu nhập tách rời | Gợi ý ngày theo buổi, giữ giờ khi đổi tuần, đặt lại liên kết hẹn trong đề xuất và ghi rõ cần giờ kết thúc. |
| Theo dõi | Lịch sử hiện MEDIUM và DETECTED | Nhãn tiếng Việt cho mức độ và sự kiện. Tách form theo quan hệ khi đổi học viên. |
| Số đo và InBody | Chỉ số đã chọn có thể nằm ngoài vùng nhìn, đơn vị cũ còn trong form | Đưa lựa chọn lên đầu, gợi ý số thập phân, tóm tắt chỉ số và ngày đo. |
| Dinh dưỡng và chương trình | Lịch sử lẫn với form, phiên bản lặp thông tin, thêm buổi ngoài vùng nhìn | Tách lịch sử khi soạn, rút gọn tiêu đề và cuộn đến buổi mới. |
| Đăng nhập và chat | Phản hồi email và nhận diện build | Lỗi email tại trường nhập và marker gymstar-v56-ui-qa-v5.6. |

Hồ sơ cũ thiếu cả tên snapshot và các slot định danh vẫn theo hợp đồng cũ, có cảnh báo. Không suy ra mọi hồ sơ thiếu ảnh đều vi phạm. Cần kiểm thử thêm khi metadata hợp lệ nhưng tệp gốc đã mất. Frontend chỉ biết metadata đến khi yêu cầu tệp. Không nhận diện khuôn mặt.

## Bằng chứng và giới hạn

- Trước sửa đã thấy mã kỹ thuật, nút duyệt hồ sơ trống và thao tác thêm buổi không cuộn. Không dùng quan sát bản cũ làm bằng chứng sau sửa.
- PostgreSQL Testcontainers, 96 test đạt trong 6 nhóm. Lịch hẹn 11, lịch lặp 11, đề xuất 33, số đo 28, dinh dưỡng 11, nhận InBody 2. Có kiểm tra quyết định hai bên, quyền thay đổi, thử lại và xung đột theo từng hợp đồng API.
- Hồ sơ HLV có 26 unit và 20 integration đạt. Admin Web có 25 test đạt. Mobile chạy các nhóm theo tính năng, không cộng trùng các lượt.
- DB demo chỉ đọc đối chiếu 5 học viên đang hoạt động, 71 buổi, 426 hiệp. Không ghi quyết định, gửi tin hoặc thay đổi lịch demo.
- Browser tích hợp không kết nối được sau sửa. BLOCKED cho mọi nhóm trên ở 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768. Expo Go thực tế NOT RUN.
- Khi kết nối lại, xác minh marker chat, kiểm tra cuộn, bàn phím, quay lại, tên dài, trạng thái trống, lỗi và thiếu quyền. Dùng fixture riêng cho luồng tạo, xác nhận, từ chối và xem lại từ cả hai tài khoản.
- Còn mở kiểm tra xuyên suốt cá nhân hóa, kho giáo án, bộ lọc, chi tiết bài tập, đăng ký, chat và các màn con. Không coi kiểm tra mã hay HTTP 200 là nghiệm thu giao diện.
