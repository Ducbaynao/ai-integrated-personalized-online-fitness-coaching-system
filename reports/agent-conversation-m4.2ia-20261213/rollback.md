# Dừng và khôi phục

Gõ STOP trong phiên tương tác hoặc dùng .\services\backend\qa\stop.ps1 -Run ia-run-xxxxxxxxxx với đúng tên run đã in. Script tạo tín hiệu cho tiến trình chủ. Chủ đóng stdin JVM, kết thúc worker và dừng chính container đã tạo theo ID, Docker tự thu hồi DB tạm. Smoke dùng finally tự dừng. Không kill theo cổng hoặc tên process. Giữ log, JAR và script. Không có migration DB dev hay thay runtime để rollback.
