# Cập nhật dev 12/12/2026

Thay thế trạng thái chờ ở handoff.md. Đã duyệt cập nhật. Cổng 8080 từ PID 47944 sang 26652. SHA256 6e720012ade291c2f499bf7dbe548efc183a6026469d310cf29f9b818f781f50. Health local và LAN UP. Flyway tắt, digital_fitness / fitness V93. Giữ JAR cũ và backup trước đó. Bản sao bổ sung services/backend/target/save-probe/digital_fitness-cutover-20261212-173818.dump đã kiểm pg_restore -l.

Tài khoản fixture tự tập đuôi 39f382cf. Tạo giáo án QA mới đuôi 4aa6acf6, PUT 200 version 1, GET 200 đối chiếu DB. Đổi tên, thay món, sửa lượng, đổi giờ 07:00 sang 08:15 và thêm bài tập. PUT 200 version 2, retry cùng command trả cùng response. GET /planner/templates?includeDated=true 200 chỉ một bản cùng ID. PostgreSQL đối chiếu đủ ba món, giờ và bài tập. Digest lịch tháng, selection, mục tiêu dinh dưỡng, food log và planned_workouts không đổi. Không Apply. Không sửa thực đơn có sẵn trên dev. Chuyển thực đơn V93 đã kiểm trên DB cô lập. Device UAT NOT RUN.
