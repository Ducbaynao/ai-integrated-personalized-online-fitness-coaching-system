# GymStar v5.11 · Draft PR 230

## GymStar v5.11 · Phạm vi huấn luyện

Quyết định của owner thay thế hướng dẫn cũ về điều hướng. Chi tiết học viên chỉ gồm Nhắn tin, Lịch tập, Đề xuất lịch tập, Tiến độ và số đo cùng thao tác vòng đời quan hệ. Giữ xác nhận khi tạm dừng hoặc kết thúc. Hai vai trò giữ lịch, nhật ký và Kho giáo án cá nhân.

HLV xây dựng bài tập trong Cá nhân hóa và Kho giáo án. Dùng Đề xuất lịch tập để tạo, chỉnh sửa và gửi lịch. Không mở lại Chương trình tập luyện riêng, lịch hẹn, đề xuất lặp mới, trang thay đổi riêng, lịch sử quan hệ, đánh giá, kiến thức AI, tóm tắt AI hay chức năng quản lý nhật ký và mục tiêu của học viên. Giữ chatbot, dữ liệu lịch sử, quyền truy cập và yêu cầu giám sát. Kiểm tra liên kết cũ, thông báo, lịch qua ngày, trang thấp và trạng thái chờ khi rà giao diện.

## Tiến độ triển khai

- Đã thu gọn chi tiết học viên và gỡ các route lịch hẹn, lịch sử tập của học viên, mục tiêu và chương trình riêng. URL không còn route quay về gốc. Thông báo tín hiệu cũ chỉ cho đánh dấu đã đọc.
- Danh sách HLV hiển thị điều chỉnh cùng đề xuất mới. Tab Đã xác nhận mở bộ chọn buổi để đổi hoặc hủy.
- Đề xuất chờ phản hồi dùng POST /api/v1/students/{studentId}/planned-workout-schedule-proposals/{proposalId}/revisions?expectedVersion=N. Khóa học viên và kiểm quyền hiện tại trước khi khóa đề xuất. Kiểm tra phiên huấn luyện, phiên bản và trạng thái. Rút bản cũ, tạo bản mới, ghi audit và biên nhận trong cùng giao dịch. Gửi lại cùng khóa và nội dung nhận kết quả đã ghi.
- Buổi bắt buộc giám sát giữ COACH_REQUIRED. Khi học viên nhận đề xuất, hệ thống khóa lịch hai bên và ghi khoảng giám sát nội bộ trong giao dịch xác nhận. Giữ kiểm tra liên kết đã lưu của đề xuất lịch sử. Không thay migration cũ.
- Mỗi BodyFigure có mã gradient riêng. Cần tái hiện lỗi HLV trong Browser trước khi kết luận nguyên nhân.

## Phụ thuộc cần kiểm tiếp

| Phạm vi | Phụ thuộc còn lại |
| --- | --- |
| Mobile HLV và học viên | Form vẫn cần phiên bản kế hoạch đang hiệu lực. Nút Kho mới mở thư viện. Cần nối ảnh chụp giáo án vào luồng đề xuất và kiểm tra lại điều chỉnh lịch đã nhận. |
| Lịch và workout | Lịch sử, xung đột, buổi giám sát và đổi giờ còn dùng bản ghi appointments. |
| Chat, thông báo và tác vụ nền | Giữ giải mã tin cũ. Cần kiểm tra các tác vụ nhắc lịch, push và truy vấn lịch còn lại. |
| Admin, chatbot, audit, báo cáo và tích hợp | Chưa xác minh hết consumer. Chưa xóa controller, endpoint hoặc bảng. |

## Nghiệm thu

Dùng database QA cô lập. Chạy kiểm thử giao dịch, kiểm tra trạng thái đăng nhập và đối chiếu hai tài khoản. Kiểm tra trực tiếp Browser ở 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768. Ghi riêng kết quả Expo Go trên thiết bị thật.
