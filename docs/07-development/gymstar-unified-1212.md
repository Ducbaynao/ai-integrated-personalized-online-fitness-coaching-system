# GymStar · Tài khoản huấn luyện viên · 12/12/2026

Khi tiếp tục QA, đọc [bàn giao Metro](metro-qa.md). Cặp cổng của phiên này là API 18102 và Metro 18103. Xác minh lại trước khi chạy. Dùng terminal tại `apps/mobile` và kiểm tra bằng `npm run metro:status` trước.

Nhánh dựa trên 184bf98e của PR #225, main 17e612c4. Không thay đổi triển khai Cá nhân hóa, Kho hay mô hình giáo án của Dev A. Không migration, không đổi DTO.

## Phạm vi và bằng chứng

| Tài khoản | Hành vi cần kiểm tra | Bằng chứng hiện có |
|---|---|---|
| A–C học viên, chờ duyệt, bị từ chối | Mục tiêu cá nhân, nộp lại, không tự cấp quyền | TrainerApplicationIntegrationTest, AdminTrainerApplicationIntegrationTest |
| D–F vừa duyệt, chỉ HLV, hai hồ sơ | Không đổi tài khoản. HLV cũ mở bổ sung hồ sơ hoặc để sau. Chỉ có hồ sơ cá nhân mới dùng API tự tập | AuthContext, routeGuard, StudentOnboardingScreen, cần kiểm tra tương tác |
| G–H không nhận thêm, tạm ngưng | Tách trạng thái nhận mới và quyền. Khi đổi capability xóa cache phiên | Cần kiểm tra thu hồi khi đang xem |
| I–J đang huấn luyện, tạm dừng, kết thúc | Kiểm tra từng chủ thể và kỳ, giữ lịch sử theo quyền | AppointmentHttpIntegrationTest, coachingScreens |

| Nhóm chức năng | Học viên | HLV |
|---|---|---|
| Nhật ký, cân nặng, dinh dưỡng, năng lượng, tiến độ, InBody, BMI và số đo | Chính mình | Chính mình khi đã kích hoạt hồ sơ |
| Thư viện, buổi tập, lịch sử, kế hoạch, ChatGiHiHi | Quyền cá nhân | Cùng giao diện theo quyền cá nhân. Không cấp quyền bằng UI |
| Bạn bè, chat, media, giáo án, chỉ số, thông báo | SOCIAL và COACHING theo quyền | Thêm lọc học viên và bạn bè. Giữ riêng hai kênh |
| Hồ sơ, đăng xuất | Hồ sơ cá nhân và mục tiêu | Thêm nghề nghiệp, nhận học viên. Ẩn mục tiêu khi canCoach |
| Học viên và lịch hẹn | Lịch của bản thân | Quản lý từ Trang chủ. Lịch theo hai vai trò, lọc lịch phụ trách ở lịch tháng |

Thước cũ dịch vạch theo cả giá trị preview và translation. MetricRuler dùng chung một bước làm tròn 0,1 kg cho vị trí vạch và commit. Test component và MockMvc/PostgreSQL riêng biệt cho 70,0 / 76,6 / 80,0 / 80,1 / 90,0 kg. Chưa chứng minh thao tác vật lý xuyên suốt đến mở lại ứng dụng.

Ba tệp hợp lệ có ID khác nhau và checksum giống nhau đi qua kiểm tra kỹ thuật để Admin duyệt. Không tìm thấy AI ra quyết định ở bước này. Không dùng giấy tờ thật để kiểm thử.

Kiểm tra thủ công còn cần thực hiện trên Web 360/390/430, 360×540/400 và Expo Go. Dùng hai tài khoản thử riêng để đối chiếu đổi lịch, hủy lịch, refetch, bàn phím, avatar, giới hạn chia sẻ và quyền bị thu hồi. Dữ liệu giả trong Testcontainers không chứng minh camera, storage hoặc UI thiết bị thật.

## Kết quả HTTP riêng trên bản sao QA

Với tài khoản synthetic, kích hoạt StudentProfile từ HLV giữ nguyên canCoach. Tắt nhận mới vẫn đủ điều kiện huấn luyện, bật lại thành công. Ghi từng giá trị cân nặng ở trên, kiểm tra đúng chủ thể trong phản hồi, đọc numeric_value theo ID trong PostgreSQL và lấy lại đúng bản ghi qua API. Chưa kiểm tra kéo tay trên máy thật.

HLV gửi đề xuất 15 giờ Việt Nam ngày 31/12/2026. Retry giữ cùng yêu cầu. Server từ chối người đề xuất tự xác nhận. Học viên xác nhận, từ chối đổi lịch rồi chấp nhận đổi sang ngày 01/01/2027. Sau khi hủy, cả hai danh sách API đều trả trạng thái đã hủy. Chưa kiểm chứng hiển thị trên thiết bị.

Không có API lịch sử workout-executions theo học viên trong WorkoutExecutionController ở baseline. Không dùng API lịch sử cá nhân để giả lập lịch sử của người khác. Quyền xem dữ liệu chi tiết của học viên vẫn cần kiểm thử từng scope.
