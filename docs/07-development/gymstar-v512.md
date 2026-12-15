# GymStar v5.12

## Lịch và điều hướng

- P01. Gỡ hai trang danh sách học viên /workout-change-proposals và /planned-workout-series cùng các shortcut. Giữ đường dẫn theo mã. URL danh sách cũ đi qua xử lý không tìm thấy của ứng dụng.
- P02, P05, P06. ProposalSummary và ProposalSessions dùng chung hai vai trò. Mở thẻ bằng cả hàng. Chỉ đọc bài tập từ phiên bản nguồn của đề xuất. Hiển thị giới hạn giám sát khi lịch có liên kết.
- P03, P07, P08. LibraryProposal nhận mã đề xuất để sửa, kiểm tra chủ thể và phiên bản, giữ mã buổi, tính thứ Hai từ tuần nguồn. Kiểm tra trùng giờ, giới hạn 90 ngày, tuần và giờ địa phương. Xem trước trước khi gửi. Gọi revisions với expectedVersion, thay màn chi tiết cũ và màn soạn trong ngăn xếp. Không gán nhãn đã thay thế khi API chỉ cho biết đã rút.
- P04. Chờ phản hồi đọc yêu cầu PENDING. Đã xác nhận đọc các buổi SCHEDULED tương lai theo tháng. Lịch sử gồm đề xuất mới bị rút hoặc từ chối và giao dịch đổi, hủy đã kết thúc. Chưa tổng hợp các buổi hết hạn ngoài luồng đề xuất.
- P09. Nhắn tin dùng nút chính giữa, cao tối thiểu 48.
- P10. HIP_CIRCUMFERENCE đọc CM từ danh mục. Không sửa số đo demo hoặc SVG.

## Nhận diện P11–P17

Giữ ảnh gốc GymStar-Mark.png dưới tên apps/mobile/assets/brand/gymstar-mark.png. Dùng GymStarLogo trên xác thực và trang chủ. Ảnh trắng giữ alpha. Icon iOS nền đặc, Android foreground và mono có lề, splash rộng 128. Admin dùng ảnh 128 và favicon 48. Cần build native để kiểm launcher thực tế.

## Kiểm kê P18

Không xóa endpoint trong vòng này. Đã gỡ nhánh meetings không có nơi truyền dữ liệu trong HomeScheduleTimeline.

| Phạm vi | Quyết định |
| --- | --- |
| GET /appointments/me | Giữ vì StudentConfirmBatchScreen đọc các khoảng để giám sát. |
| GET /appointments/{id}, /appointments/{id}/history | Giữ khả năng tra cứu liên kết và lịch sử. |
| GET /appointment-requests/me và /appointment-requests/{id} | Client accountAgenda và AppointmentScreens còn đọc trong mã cũ, không có menu độc lập. |
| POST /students/{studentId}/appointment-requests, /appointment-requests/{id}/decisions | Chưa loại bỏ hợp đồng HTTP. Còn client và AppointmentHttpIntegrationTest. Không mở lại điều hướng. |
| POST /appointments/{id}/cancel, /appointments/{id}/reschedule-requests, /appointment-reschedule-requests/{id}/decisions | Giữ xử lý liên kết cũ. Cần tách client cũ và kiểm tra tương thích trước khi thu hồi. |
| Nhắc lịch và chat | TimedReminderService, JdbcAppointmentReminderQuery, ChatService và AppointmentChatResourceQuery còn dùng dữ liệu. Giữ push và quyền xem tài nguyên. |
| Workout, audit, báo cáo | Giữ kiểm tra xung đột, khóa, snapshot, lịch sử và quyền. Không sửa migration, bảng hay dữ liệu. Không thấy Admin Web gọi trực tiếp các đường dẫn này. |

## Kiểm tra P19–P20

Đã cập nhật skill, checklist, tài liệu điều hướng và thiết kế. Chạy TypeScript, Jest trọng tâm, ESLint và build Admin. Phân biệt kiểm tra bundle với nghiệm thu trực quan. Cần kiểm tra Browser ở 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768, cả hai vai trò, chuyển tài khoản, liên kết cũ và vòng đời đề xuất. Chỉ ghi trên tài khoản QA cô lập.
