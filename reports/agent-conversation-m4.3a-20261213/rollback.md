# Trở về bản thường

Nhấn QA · Thoát, thu hồi các phiên còn lại trên máy tính rồi đóng cửa sổ QR. Chờ QA stopped. Launcher gỡ hai mapping đã tạo, dừng Metro, Spring, FastAPI, fake và container QA tạm của chính nó. Mở lại bundle thường từ lệnh Expo thường của dự án. Không dùng lại URL 18091.

Nếu bị ngắt cưỡng bức, kiểm tra adb reverse --list. Chỉ gỡ mapping tcp:18080 và tcp:18091 do phiên này tạo nếu còn. Không dùng remove-all. Không cần đổi DB, JAR cũ hay Backend 8080.
