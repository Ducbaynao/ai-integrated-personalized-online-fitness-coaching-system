# Khởi động lại

PreviewProcess khởi động hai JVM Spring Boot riêng, hai PID, cổng loopback ngẫu nhiên cùng PostgreSQL test. restartPreview tạo conversation, ba lượt, dừng tiến trình con, khởi động lại, replay cùng operation key vẫn bước 3, lượt mới bước 4. Kiểm dữ kiện sau restart. Đây là step của pending QA, không phải sửa revision nghiệp vụ. previewApi thay tiến trình FastAPI sau 06:00, vẫn hiểu 06:30 cho buổi 2. Không restart 8080. Không có trạng thái hội thoại phụ thuộc RAM Python.
