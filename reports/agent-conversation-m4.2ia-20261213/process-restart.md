# Restart

[Smoke](smoke.txt) ghi Spring PID 13292 → 18960 và FastAPI 3044 → 30504. Đóng stdin JVM do script tạo, khởi động lại trên cùng DB tạm. B0 replay sau restart Spring giữ turnId. B1 vẫn dùng giờ 06:00. Replay B1 sau restart AI giữ turnId. B2 sửa sang 06:30. Đối chiếu ID s24 và fingerprint không đổi. Replica bổ sung 24868 chạy đồng thời để kiểm request trùng. Không có thao tác trên Backend 8080.
