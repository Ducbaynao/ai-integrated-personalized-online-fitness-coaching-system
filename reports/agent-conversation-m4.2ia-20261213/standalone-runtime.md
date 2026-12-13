# Khởi động trên Windows

Cần Docker có pgvector/pgvector:pg18 trong cache, Java 21, Python 3 và venv services/ai-service với dependency dự án. Từ gốc repo dùng PowerShell.

```powershell
.\services\backend\qa\start.ps1
```

Nhập câu tiếng Việt sau khi thấy Synthetic session ready. NEW mở conversation khác và tạo bộ draft tổng hợp. STOP dừng phiên. Dùng start.ps1 -Smoke để chạy A–H và race. Có thể chạy python services/backend/qa/runtime.py services/backend/target/chat-qa-cbaaca2a56d0.jar --races để chỉ chạy race.

Muốn build lại, chạy python services/backend/qa/build.py với Maven offline cache. Truyền tên JAR mới qua -Jar. build.py tạo thư mục stage riêng gồm src/main và src/qa/java, loại application-dev.yml, đặt QaMain làm Start-Class. Không sửa pom chính. Khởi động JAR trực tiếp không có marker và cấu hình private sẽ thất bại.

Runtime copy app Python trừ evaluation, .env và cache vào thư mục mới. Entry point python -s -m app.standalone_qa 18081. Cấu hình và khóa nội bộ ngẫu nhiên chỉ truyền qua stdin do runtime.py quản lý. Cổng Spring 18080, worker 18081, replica 18082, PostgreSQL ngẫu nhiên, chỉ loopback. Không mở cổng 8080.
