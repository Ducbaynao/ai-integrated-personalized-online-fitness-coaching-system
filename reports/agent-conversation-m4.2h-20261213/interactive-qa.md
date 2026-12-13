# Interactive Backend QA · CONDITIONAL GO

Chỉ chạy trên test classpath với profile test, loại prod và production, thuộc tính qa.preview.test=true, actor và subject tổng hợp do host cấp. Không có header bật QA. Worker fake cùng máy, khóa nội bộ tạm thời, audit hook chặn mạng ngoài. Không chấp nhận credential của người dùng. Không có executor.

Từ services/backend với Docker, Java 21, Maven cache và venv AI sẵn sàng chạy

```powershell
.\mvnw.cmd -o -B "-Duser.timezone=UTC" "-Dqa.preview.test=true" "-Dqa.restart.test=true" "-Dtest=AiPlanRangeAcceptIntegrationTest#previewApi+previewPermissions+restartPreview,SemanticRoutingTest,SemanticEditsTest" test
```

Đây là phiên tự động có vòng đời test. Không có server thường trực cho điện thoại.
