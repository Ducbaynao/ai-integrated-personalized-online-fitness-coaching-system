# Chuẩn bị runtime · NO-GO cho JAR

InteractiveHost, PreviewProcess và provision tài khoản thuộc src/test. host.py dùng thư mục báo cáo. JAR ứng dụng thông thường không mang các thành phần này. Không đóng gói candidate, không có SHA256 artifact để công bố.

Sau khi tách module QA riêng, dự kiến PostgreSQL rỗng riêng, AI fake loopback 18081, Spring QA 18080, cấm egress và kiểm profile fail closed. Provision UUID tổng hợp bằng seed QA, chỉ cấp phiên ngắn hạn. Test cổng, fingerprint, resource, class, cờ OFF, quét secret và digest trước khi cho phép dùng. Không mở cổng FastAPI ra LAN.

Mobile QA sau phê duyệt dùng base URL QA riêng qua kênh bảo vệ. Kiểm tra trace nhánh preview phía server, hỏi chọn draft, sửa 06:00 sang 06:30 và đối chiếu không có mutation. Rollback bằng ngắt kết nối QA, dừng riêng tiến trình QA và thu hồi phiên, giữ bằng chứng. Không thay 8080 hay bundle đang dùng.
