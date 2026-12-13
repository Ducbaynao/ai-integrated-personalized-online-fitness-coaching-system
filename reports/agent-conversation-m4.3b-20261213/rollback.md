# Dừng QA

Thoát trong app và thu hồi phiên trên cửa sổ M4.3B. Đóng cửa sổ này khi không còn cần dữ liệu QA tạm. Launcher dừng các tiến trình con và container của phiên. Không đóng M4.3A để giữ dữ liệu cũ. Không chạy lệnh dừng toàn bộ Java, Python hoặc Node. Để quay lại phiên trước, quét mã từ cửa sổ M4.3A. Không cần rollback DB dev hay thay JAR 8080.