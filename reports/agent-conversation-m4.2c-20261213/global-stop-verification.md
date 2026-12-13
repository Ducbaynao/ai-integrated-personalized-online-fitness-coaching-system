# Global stop verification · M4.2C

Test controlledSmoke trên Windows, thư mục target/cv13-16944961291188205764. A PID 17312 đã vào mock và chờ release. B PID 41520 đã sẵn sàng. Spring test chuyển actor tổng hợp sang SUSPENDED, đọc lại quyền và fingerprint, ghi session.db.stop dưới FileChannel lock cùng vùng byte với Python. B nhận 503. A được thả, không settle, 503. Worker mới PID 38216 gắn lại cùng root nhận 503. Fingerprint giữ nguyên sau thu hồi. SQLite race chỉ 1 sent, calls 1, spent 2439, locked 1. Không cam kết thu hồi request đã gửi.

Thư mục phiên tạo độc quyền, worker kiểm path và file identity, ledger mode rw, signature, thứ tự, digest, BEGIN IMMEDIATE. Khi dừng không cấp thêm reservation. Test hai process tranh quyền chỉ một được cấp. Timeout, cancellation, 429/503, redirect, model sai, thiếu usage, schema lỗi đều giữ reservation. Lượt thứ tư bị chặn.

Giới hạn bằng chứng là supervisor JUnit kiểm tại checkpoint, không phải listener liên tục cho mọi thay đổi production. Chưa chống người có quyền thay cả thư mục supervisor hoặc khởi tạo supervisor mới. Trước live cần cố định session ngoài quyền worker và giám sát trong lúc đang chờ.
