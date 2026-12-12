# Cập nhật Backend và kiểm tra giờ ăn · 12/12/2026

Kết quả này thay thế trạng thái chờ cập nhật trong handoff.md. Chủ dự án đã duyệt thay JAR cổng 8080 và yêu cầu bảo toàn lịch thật.

## Runtime dev

- PASS. PID 51320 đã được thay bằng 47944. Chỉ tiến trình mới lắng nghe 8080. Hash JAR đang chạy trùng bản được duyệt.
- services/backend/target/planner-suggestions-20261212/backend-planner-suggestions.jar SHA256 b19d339adaa1c72bad5cd41ec0f1132640d698aacef17c82aa3f2e6e6e25169e.
- Health và DB UP tại 127.0.0.1 và 192.168.1.9 trên 8080. digital_fitness / fitness giữ V93. Tiến trình trước bật Flyway với target 93. Bản mới dùng --spring.flyway.enabled=false. Không chạy migration dev.
- Trước khi chuyển đã chạy pg_dump và kiểm tra danh mục qua pg_restore -l. Giữ services/backend/target/planner-suggestions-20261212/digital_fitness-cutover-20261212-143737.dump SHA256 1ea26723f0388cd7ac9437b433d18ae707806f72e69506dd0ed34317cf36f84d. Chưa thử khôi phục dump.
- Giữ services/backend/target/meal-time-update-20261212/backend-planner-meal-times-20261212.jar và hai dump cũ. Nếu cần quay lại, dùng JAR cũ với cấu hình tương ứng và Flyway tắt.
- Không PATCH hay Apply trên DB dev. Kiểm tra chỉ đọc không có tài khoản QA vừa tạo trong DB dev. Không Git write, không restart Metro hay AI.

## HTTP trên cùng JAR với PostgreSQL 18 riêng

PASS. Chạy bản sao cùng SHA256 ở 127.0.0.1:50766, DB planner_qa tạm, schema V93, tài khoản Student tổng hợp đăng nhập bằng API. Lần khởi động QA đầu thiếu cấu hình email. Lần sau dùng profile dev và Mailpit. Dùng thực đơn mẫu đã lưu thiếu giờ, không gọi AI. Đã dừng riêng dịch vụ và container QA sau test.

1. GET nguồn HTTP 200 trả 15 giờ SUGGESTED, chưa có time chính thức. Mỗi ngày có hai bữa phụ khác giờ.
2. PATCH bốn giờ và retry cùng commandKey đều 200. GET nguồn version 2, bốn bữa EDITED.
3. GET tháng 01 và 02/2027 rỗng. POST Apply chưa đồng ý giờ gợi ý trả 400. GET hai tháng không thay đổi.
4. POST Apply từ 31/01/2027 có useSuggestedTimes=true trả 200. Retry trả cùng selectionId. Đăng nhập lại, GET hai tháng trả 200, version mỗi tháng bằng 1. Đối chiếu 15/15 theo mealId và itemId, bốn EDITED và 11 CONFIRMED. Dữ liệu món và khẩu phần khớp nguồn. GET nguồn sau Apply không thay đổi.

| Ngày | Sáng | Trưa | Phụ 1 | Phụ 2 | Tối |
|---|---|---|---|---|---|
| 31/01/2027 | 08:15 | 12:45 | 15:30 | 16:00 | 19:30 |
| 01/02/2027 | 07:00 | 12:00 | 15:30 | 16:10 | 19:30 |
| 02/02/2027 | 07:00 | 12:00 | 15:30 | 16:00 | 20:20 |

Không phát sinh food_log_items, daily_nutrition_targets hoặc planned_workouts trên DB QA. Ghi và đọc lại lịch thật trên 8080, thao tác điện thoại và Device UAT đều NOT RUN.
