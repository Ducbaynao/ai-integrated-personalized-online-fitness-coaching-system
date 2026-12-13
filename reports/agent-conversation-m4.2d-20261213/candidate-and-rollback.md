# Candidate M4.2D

- Đường dẫn tại repo `services/backend/target/m42d-final/backend-0.0.1-SNAPSHOT.jar`
- SHA256 `a1f999e625276eae632a7a75898f2f77131556ab847392565809d095b944740a`
- Maven offline package với output riêng. JVM UTC, Spring test, Testcontainers PostgreSQL và provider giả. 13 lớp trong lượt đóng gói, 137 test gồm 126 đạt và 11 bỏ qua theo điều kiện. Các lượt có bật cờ được ghi riêng ở regression-results.md.
- Chưa chạy JAR thành dịch vụ. Không ghi đè candidate trước. Không chỉnh Backend 8080, Metro, DB dev, schema, cấu hình production hay ledger.
- Bản thử cần AI Service từ cùng working tree, QA chỉ loopback và fixture tổng hợp. Không bật trên hệ thống có dữ liệu thật. Tắt bằng ai.workflow.hybrid-mode=OFF và bỏ profile semantic-qa trong lần khởi động QA kế tiếp. Nếu cần quay lại, dùng đúng artifact cùng cấu hình trước trên QA. Không cần rollback dữ liệu hay Flyway.
