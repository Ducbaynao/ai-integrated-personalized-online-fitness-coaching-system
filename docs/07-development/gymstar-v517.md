# GymStar v5.17 · PR #230

Mốc trước 68291f34. Thay đổi lịch d2bef40f, giao diện d7a5457d. Giữ Draft.

## F38–39 · Lịch cá nhân

Lỗi cũ HTTP 403 MONTHLY_PLANNER_403, requestId 5122b6ef-9ee7-441b-a69d-d022f824c573. requireSelfDirected chặn cả người sở hữu. Học viên có hồ sơ hoạt động được chỉnh lịch riêng khi có HLV. Không đổi mode, không tạo yêu cầu phê duyệt. HLV đọc lịch tập bằng quyền WORKOUT_PLAN VIEW, không có quyền ghi qua endpoint này. Kho riêng, bữa ăn và tiêu đề ngày không đi kèm.

Trên gymstar_qa58_matrix, Browser đăng nhập học viên ACTIVE HUMAN_COACH, chọn QA516 và áp dụng một lần. Đối chiếu preview, PostgreSQL, GET tháng, Cá nhân hóa, Trang chủ và GET của HLV sau khởi động lại.

| Ngày | Bài | Giờ | Kết quả |
| --- | --- | --- | --- |
| 29/12/2026 | Bird-dog | 07:00 | Khớp |
| 30/12/2026 | Bò gấu | 08:00 | Khớp |

Tháng từ phiên bản 0 lên 1, một selection. Sau đăng nhập lại vẫn có dấu lịch cả hai ngày. Bốn bản ghi đã đổi và hủy giữ nguyên trạng thái. Lịch tập đơn thuần giữ bữa ăn. REPLACE_ALL với nguồn có bữa thay cả hai phần theo cảnh báo. FROM_TODAY giữ ngày tuyệt đối. Chọn ngày mới dời theo độ lệch. Buổi HLV không bị tự hủy. Bài cá nhân chỉ có giờ bắt đầu, kiểm tra giờ này trong khoảng buổi đã xác nhận, kể cả khi nhận đề xuất sau đó. Không tự suy diễn thời lượng.

## F40–49

- Thư viện dùng hàng ngang, lọc nhóm cơ và thiết bị. Chi tiết gom thông tin và ẩn nhãn bắt buộc cho trọng lượng cơ thể.
- Giáo án có ngày được kéo dài đến 90 ngày. Hủy trả lại khoảng ban đầu. Tách tên học viên khỏi tiêu đề lịch. Đề xuất cho biết khoảng nghỉ đến buổi đầu.
- Dashboard phân biệt thiếu dữ liệu với thay đổi bằng 0. Gallery hai cột, giờ theo tài khoản, menu xóa có xác nhận.
- Có 39 lần cân USER_SCALE ngày 12/12, 14 lần cùng phút. Không đủ dữ liệu xác định nguồn từng lần. Trước đây thả thước gọi lưu. Nay chỉ mở giá trị nháp để xác nhận. Chia sẻ ưu tiên mới nhất từng loại trong các trang đã tải. InBody dùng thời điểm riêng. Bộ chọn ngày giữ hàng xác nhận ngoài vùng cuộn.

## F50 · Bằng chứng và giới hạn

- Backend 101/101 và 26/26 ca CoachingLifecycleIntegrationTest qua. MockMvc và PostgreSQL xác nhận tạo bản nháp cá nhân trả 201, chủ sở hữu STUDENT, giữ kỳ hiện tại, tài khoản học viên khác nhận 403. Mobile 231/231 trong 29 bộ, TypeScript qua. ESLint có hai cảnh báo hook tải lại ảnh. Thêm 7/7 ca chia sẻ số đo sau khi sửa test thu gọn. Web, Android và iOS trả bundle HTTP 200. Xem CI đúng HEAD cho bản cuối.
- Browser 390×844 áp dụng, kiểm hai ngày và Trang chủ. 360×400 và 360×540 kiểm preview. 360×400 kéo dài đến 31/12 rồi hủy, lọc Ngực và Tạ đơn còn 2, đặt lại 40, tìm rỗng, mở Bird-dog. 360×780 và 430×932 kiểm preview. 1366×768 kiểm chi tiết đã áp dụng. Mất kết nối Browser khi nạp lại bản bổ sung lịch HLV. Chưa kiểm bằng mắt bản cuối của bộ chọn ngày, chi tiết bài, tiến độ hay giao diện HLV.
- Chưa chạy trọn ma trận hai phiên, tạm dừng và kết thúc, tài khoản tự tập, đăng ký và duyệt, chat, dinh dưỡng, lỗi scanner, thu hồi ảnh hoặc thiết bị thật. Không gửi tin demo, không đổi môi trường ngoài QA, không xóa ảnh, không reset hay seed.
- Web http://localhost:18153, Admin http://127.0.0.1:18154, API 18155 và 18152, Expo Go exp://192.168.1.6:18153.
