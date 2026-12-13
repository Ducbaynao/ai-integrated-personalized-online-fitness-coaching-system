# GymStar v5.4 · Kiểm tra PR 226

Mốc trước sửa 4e976cd0. Đối chiếu danh mục [v5.3](gymstar-v53.md) với các nhóm sau.

| Màn hoặc thành phần | Phát hiện trước | Thay đổi và bằng chứng |
|---|---|---|
| HomeMetricDetail | Browser 360 × 540 hiển thị 89,9 kg khi chọn ngày có 76,7 kg | Dùng điểm đang chọn, phân biệt dữ liệu thiếu và một phần. Test homeSelectedDay |
| StudentLibraryScreen, ExerciseCatalogContent | Browser 360 × 540 chưa thấy tên bài đầu tiên | Chung dải nhóm cơ, bớt tiêu đề và bộ lọc thường trực |
| PersonalizationTabScreen, RecurrenceCreateScreen | Thiếu hành động theo quyền và tên người nhận | Phân biệt kế hoạch trống, nháp, quyền, phiên bản. Giữ quyết định ở máy chủ |
| WorkoutPlanBuilderScreen, PlannerDayEditor | Nút lưu nằm dưới form dài | Tách footer, cân đối bốn bữa, nhóm từng món |
| ConversationDetails | Danh sách không có tên đã gửi | Đọc tên từ snapshot sau lọc quyền. ChatContentIntegrationTest kiểm cả hai kiểu giáo án |
| SignInScreen | Request thiếu giới hạn chờ | 15 giây, bỏ qua phản hồi muộn. Test apiClient |
| Admin, đăng ký HLV | Audit tiếng Anh, số bước lặp | Ánh xạ hiển thị, giữ lịch sử gốc |

Đã xem ảnh giao diện tham chiếu trước sửa bằng Browser. Sau restart, Browser mất kết nối. Các kích thước sau sửa, thao tác ghi hai chiều trên tài khoản riêng, camera, group chat, kiểm tra thu hồi quyền trực tiếp, lịch 20 → 35 và Expo Go còn cần nghiệm thu. Không dùng dữ liệu demo để thử ghi.

Kiểm thử cục bộ gồm 200 test Mobile, 21 test Admin, 10 test tích hợp nội dung chat trên PostgreSQL riêng, 22 test hợp đồng và kiểm tra OpenAPI. DB QA giữ 5 học viên, 71 buổi, 426 hiệp. Danh mục có 40 bài.

Cần rà thêm giao diện đổi/hủy lịch, chi tiết phiên bản, tín hiệu, lịch hẹn, xử lý mất quyền khi đang gửi và màn nhỏ có bàn phím. Không gọi AI tính phí.
