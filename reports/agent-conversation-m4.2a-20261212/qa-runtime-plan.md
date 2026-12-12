# QA cô lập · chưa khởi động cho thiết bị

Dự kiến Backend 18082, AI Service 18083 trên loopback, PostgreSQL 18 pgvector DB chatgihihi_qa42 trên 15442, Metro 18084. Đây là địa chỉ đề xuất, chưa xác nhận port trống. Ưu tiên Android USB reverse từng cổng QA. Metro exp://127.0.0.1:18084 và EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:18082/api/v1 chỉ khả dụng khi đã reverse đúng và client tương thích. Nếu iOS dùng LAN QA riêng sau khi xác nhận IP, tường lửa và TLS. Không thay Expo đang dùng.

Sau duyệt, tạo DB thử rỗng, tài khoản tổng hợp, catalog Row và lịch giả lập. Khởi động AI Service với F01_PROVIDER, F02_PROVIDER, PLAN_RANGE_PROVIDER, NUTRITION_MEAL_PLAN_PROVIDER đều simulated, không có key thật. Spring AI_SERVICE_BASE_URL=http://127.0.0.1:18083, bật AI_WORKFLOW_PLAN_RANGE_GENERATE_ENABLED, AI_WORKFLOW_NUTRITION_MEAL_PLAN_ENABLED, AI_WORKFLOW_NUTRITION_MEAL_PLAN_SAVE_ENABLED trong QA. So sánh cờ semantic tắt và bật với simulated. Xác minh hash JAR, cổng, DB, health, schema nội bộ và request trên bundle QA riêng trước thao tác.

Khi duyệt model thật cần tách khỏi Mobile và chặn các endpoint không nằm trong quota. Dừng khi sai model, quyền, quota, chi phí, usage, timeout, 429, có ghi ngoài ý định. Rollback bằng dừng riêng các tiến trình QA, tháo reverse, đóng quyền egress và giữ log đã lọc. Không restart 8080.
