# Xác minh artifact

[chat-qa-cbaaca2a56d0.jar](../../services/backend/target/chat-qa-cbaaca2a56d0.jar)

SHA256 `cbaaca2a56d095a691312e5d298fbf68effba00fdc4f95f32da2780c91a4f6f5`

Build Maven offline từ stage riêng. Kiểm Start-Class, QaMain, QaPreview, QaTargets, ContextInterpreter, SemanticEdits, không có JUnit, InteractiveHost, application-dev.yml hay thư mục reports. Quét mẫu sk-proj- trong BOOT-INF/classes, không phải kiểm toán bí mật toàn diện. Không cấp API key. verify.py giải nén class và thư viện của JAR vào thư mục tạm, biên dịch CheckTargets bằng javac và chạy java -ea. 17 kiểm tra đạt.

Thư mục chạy sạch ia-run-d7a7b84032. Health Spring UP, AI synthetic, PostgreSQL riêng, tạo và gửi turn bằng HTTP. Xem [bằng chứng](smoke.txt). JAR là đầu ra local trong target, không được bảo toàn nếu sau này clean Maven.
