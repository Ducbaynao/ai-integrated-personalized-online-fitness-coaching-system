# Candidate M4.2B

`services/backend/target/m42b/backend-0.0.1-SNAPSHOT.jar`

SHA256 `8e8d7ca82dd7c26d69f3c8a6ac31f56cf09228bd7bdbdcfbb6d8f242d7dcd443`. Khớp 1962 class javac. Có 0 bytecode khác so với M4.2A. Backend chỉ thay test. Spring random port chạy trên output Maven. Không khởi động JAR riêng. AI Service cần source M4.2B. M4.2A vẫn nguyên SHA256 59ddfd2437e207a1ece6326a1f4ab816817025e3ceb27f596577445f91ca5a11. Dataset CV-13 khớp SHA256 685409d4fc2b9c581634f26ce63141995818530d01ed03504af920667a8c2cfa.

Nếu cần dừng, tạo file .stop theo tài liệu quota, khóa egress, tắt cờ và dừng instance QA. Giữ ledger và log. Không đụng cổng 8080, DB dev, Metro đang dùng hoặc lịch sử Flyway. Không bật lại snapshot đã hết hỗ trợ.
