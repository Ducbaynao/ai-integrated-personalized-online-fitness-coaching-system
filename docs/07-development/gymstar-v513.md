# GymStar v5.13 · PR 230

## Lịch và phản hồi

F01–02 dùng SessionOverview cho thời gian và trạng thái. Chi tiết dùng phiên bản bài đã gắn với buổi. Danh sách tách thao tác nhanh khỏi vùng mở card.
F03–04 dùng bộ chọn ngày giờ chung và sheet phản hồi. Kiểm tra lại điều kiện lý do lúc gửi.
F05–07 trước đây giao diện chỉ đọc WITHDRAWN nên không phân biệt được chỉnh sửa. Truy vấn theo chuỗi sự kiện rút và biên nhận PROPOSE cùng thao tác, giới hạn theo hai vai trò và kỳ huấn luyện. Không suy đoán từ tiêu đề hay thứ tự thời gian. Bỏ heading rỗng và đánh số buổi khi trùng tên.
F08 chỉ đưa buổi vào lịch sử khi máy chủ trả trạng thái kết thúc. Khử trùng theo buổi giữa các trang đã nạp. Đề xuất đã chấp nhận vẫn giữ quyết định gốc. Chưa kiểm đủ chuỗi thay đổi liên tiếp trên dữ liệu phân trang thật.
F09 giữ cơ chế refresh khi có focus và mạng. Cần đo ba chu kỳ hủy trên hai phiên độc lập trước khi kết luận độ trễ.

## API v1

Bổ sung supersededByProposalId, latestProposalStatus và endedSessions. Không đổi schema DB.
Gỡ POST /students/{studentId}/appointment-requests, /appointment-requests/{requestId}/decisions, /appointments/{appointmentId}/reschedule-requests và /appointment-reschedule-requests/{requestId}/decisions. Client cũ từ chối cục bộ.
Giữ GET /appointments/me cho buổi có giám sát, /appointments/{appointmentId}, /appointments/{appointmentId}/history, /appointment-requests/me và /appointment-requests/{requestId} cho tra cứu lịch sử và liên kết cũ. POST /appointments/{appointmentId}/cancel giải phóng lịch đã xác nhận theo quyền và phiên bản.

## Kiểm tra

PostgreSQL thử nghiệm tách biệt kiểm tra A → B → C, rút bản cuối, chấp nhận đồng thời với chỉnh sửa và các route đã gỡ. QA chỉ đọc nghiệp vụ, đối chiếu 8 đề xuất và 8 yêu cầu thay đổi giữa hai vai trò. Trước và sau có 11 đề xuất, 28 buổi, 22 sự kiện.
Jest kiểm tra ngày nghỉ, giáo án 1/7/30/60/90 ngày và qua nửa đêm. Cần nghiệm thu trực quan lịch, hồ sơ, ảnh, chat, logo, điều hướng và đồng bộ hai phiên trên 360×780, 390×844, 430×932, 360×540, 360×400, 1366×768 và thiết bị thật.
