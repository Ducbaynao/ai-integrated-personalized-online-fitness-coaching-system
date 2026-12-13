# GymStar v5.9 · Draft PR 230

## Lịch và đề xuất

- P01, P03. Đồng hồ 15 giây bỏ sót planner-proposals, planner-trainer-month, daily-diary/month-schedule và workout-recurrence. Bổ sung các nhóm này, kiểm tra cả route series, phục hồi lỗi tạm thời khi kết nối lại. Khi ghi thành công làm mới cả bản chiếu lịch. Xác nhận lịch lặp gắn với phiên bản đã xem.
- P02. Sheet trước đây chỉ đọc draft. Hiển thị buổi đã xác nhận từ dữ liệu lịch tháng, không đưa vào payload sửa ngày. Khi mở chi tiết, ẩn sheet và giữ ngày để quay lại. API lịch không có trường xác định người tạo trên từng buổi, tránh gắn nhãn HLV theo suy đoán.
- P04–06. Form HLV trước đây dùng giá trị rỗng. Lấy giờ từ buổi gốc khi chọn đổi, giữ bản sửa khi tải lại, kiểm tra phiên bản, hỗ trợ 30/45/60 phút và ngày kế tiếp. Rút gọn giờ, tên và nội dung sau quyết định.
- P07–09. Trình bày lịch định kỳ theo thứ, tra tên buổi theo phiên bản, hiển thị đối tác khi có dữ liệu. Rút gọn khoảng lịch, lọc buổi có thể đổi trong bộ chọn. Giữ Back theo stack.
- P10. Ẩn chi tiết số đo nếu RESTRICTED. Không gợi ý thử lại khi đã xác định thiếu quyền.
- P11. Route lịch hẹn đã tồn tại nhưng khó tìm. Bổ sung lối vào và số yêu cầu đến trên Trang chủ học viên.

## Kiểm tra ngày 14/12/2026

Hai tab @Browser QA58, Web 18153, API 18152, gymstar_qa58_matrix. Giữ nguyên màn đối phương. Thời gian từ bấm đến nhìn thấy kết quả trong từng lần thử, không phải cam kết độ trễ.

- Gửi Toàn thân C 25/12 16:00–16:45, học viên thấy sau 13,51 giây. Chấp nhận, HLV thấy sau 15,16 giây và mất nút Rút. Back về Cá nhân hóa không còn đề xuất chờ, ngày 25 hiện đúng một buổi. Đã sửa và kiểm lại lỗi sheet che chi tiết. Số buổi planned_workouts QA từ 22 lên 23.
- Bộ chọn HLV hiện một buổi. Form điền đúng hai ngày và hai giờ, báo giờ không đổi, chuyển ngày 26 khi sửa giờ thành 23:45. Kiểm tra chiều rộng DOM danh sách chi tiết đề xuất và form HLV tại 360×780, 390×844, 430×932, 360×540, 360×400, 1366×768. Không coi đây là bao phủ tất cả màn ở mọi kích thước.
- Chấp nhận hẹn 29/12 lúc 15:00. Chi tiết HLV cập nhật sau 10,60 giây, học viên sau 15,35 giây. Badge biến mất khi Back. Cần điều tra thêm độ trễ của phía thao tác.
- P12. Bucket riêng gymstar-qa59-private trên localhost 18359. PNG tổng hợp qua ClamAV 13310 OK, S3 đọc lại đúng, đọc ẩn danh 403. Chưa xác nhận kết nối qua backend, camera và upload theo hai vai trò.
- P13. Demo đối chiếu số học viên, buổi, hiệp và quyền theo HLV mẫu. Active 5/71/426/45, paused 1/13/156/7 khớp v5.8. Chỉ thử ghi trên QA. Không đổi grant.
- P14. Jest 114 ca, 15 suite. Backend 69 ca gồm MeasurementApiIntegrationTest, CoachingSharingIntegrationTest, ChatAttachmentPolicyTest, TrainerApplicationServiceUnitTest. TypeScript và ESLint phạm vi sửa đạt.

## Còn mở

Browser mất kết nối trước lượt kiểm cuối. Cần thử hai phiên với lịch lặp, đổi/hủy liên tiếp, mạng gián đoạn, quyền bị thu hồi, ghi ảnh, dinh dưỡng, chia sẻ chat, Admin và đăng ký. Kiểm lại giao diện sau tinh gọn cuối cùng, thao tác từng màn ở từng kích thước, Expo Go và thời gian đồng bộ phía thao tác. Không merge.