# Bản chạy độc lập

[JAR I-B](../../services/backend/target/chat-qa-12567178ef6d.jar) SHA256 `12567178ef6d86d2c39e87086b2eb9c783fb29324c54e6982625fedaf33822b2`. I-A đối chiếu trước và sau `cbaaca2a56d095a691312e5d298fbf68effba00fdc4f95f32da2780c91a4f6f5`. Không thay JAR cũ. Script build kiểm entry point, class cần thiết, không JUnit, reports, application-dev hay mẫu khóa sk-proj- trong class/resource. Không thay thế audit bảo mật.

Từ root chạy PowerShell với Java 21, Docker cache pgvector:pg18, Python và venv AI đã cài.
```powershell
.\services\backend\qa\start.ps1
.\services\backend\qa\start.ps1 -Smoke
python services/backend/qa/runtime.py services/backend/target/chat-qa-12567178ef6d.jar --integration
```
Chạy từng lệnh riêng. Trong phiên đầu NEW mở cuộc mới, STOP dừng. Môi trường tạo DB tạm, marker và seed tổng hợp. Không truyền secret qua tham số. Worker dùng mã Python từ app/qa, không phụ thuộc src/test hoặc báo cáo. JAR không tự chứa FastAPI. Dừng bằng STOP hoặc stop.ps1 -Run kèm tên phiên tương tác. Không dừng theo cổng.

Smoke trên 127.0.0.1 dùng 18080/18081, replica 18082, giả lập 18083, worker 18084. Đối chứng dùng 18180/18181 và 18183. Hai phiên đã dừng. PID Spring 17932 → 12544, FastAPI 17536 → 2544. Lặp operation key sau restart giữ turnId. Không restart 8080.
