# Chạy offline · 13/12/2026

Các log dưới services/backend/target. Không suy ra CI hoặc độ chính xác từ số test.

|Nhóm|Kết quả|Bằng chứng|
|---|---|---|
|AI Service, python -m pytest -q -p no:cacheprovider|433 đạt, 1 skip vision, 2 cảnh báo deprecation|m42g-complete.log|
|M4.2F và test context mới|56 đạt gồm 36 F và 20 G|pytest riêng hai file, cũng nằm trong 433|
|Ruff|python -m ruff check . đạt|AI Service|
|Recovery, V4, V4 live giả lập|151 đạt|m42g-old.log|
|Field validation và V4.1 offline|43 và 31 đạt|m42g-fields.log, m42g-41.log|
|npm run validate:contracts|14 schema, 52 fixture|m42g-contract.log|
|npm run test:contracts|22 đạt|m42g-test.log|
|npm run validate:openapi|hợp lệ|m42g-api.log|
|Backend offline UTC, PostgreSQL Testcontainers và test đơn vị|121 tổng, 108 đạt, 13 skip, không lỗi|m42g-post-m0.log|
|OFF với bean QA|1 đạt|g-off-post.log|
|M4.2D SHADOW cũ với latch|1 đạt|g-legacy.log|

Lệnh Backend dùng mvnw.cmd -o -B test với maven.compiler.fork=true, user.timezone=UTC, conversation.baseline=true, conversation.output=target/m42g-post-m0.json. Chọn AiPlanRangeAcceptIntegrationTest, AgentWorkflowRouterTest, AgentTimeContextTest, PlanIntentTest, PlanTimeTest, HybridPlanTest, AgentDateResolverTest, PlanRangeDomainValidatorTest. Skip gồm các cờ chạy chuyên biệt và export. Chạy riêng OFF và SHADOW, không bật ASSIST. M1–M4.1 kiểm tra qua các lớp này và so kết quả M0, không chạy lại toàn bộ chiến dịch hay dữ liệu giữ kín.

[Chấm nghiệp vụ M0](baseline-comparison.md). Từ root chạy python reports/agent-conversation-m4.2g-20261213/baseline.py. Đã chạy lại với dữ liệu mới sau tích hợp. Không thay file nguồn lịch sử. Không truy cập holdout.

Trong quá trình kiểm thử đã sửa tách chuỗi CRLF, import HttpTimeoutException và ngữ cảnh khẩu phần. Bản compile trong sandbox bị hạn chế quyền đọc Maven cache. Các lượt Maven/Testcontainers sau chạy ngoài sandbox. Nhật ký từng lần giữ riêng. Chưa thử ứng dụng điện thoại.

Lượt cuối g-last.log có 4/4 test đạt gồm conversationalContext và 3 test ContextBoundaryTest. Tổng hợp bằng python reports/agent-conversation-m4.2g-20261213/summarize.py từ thư mục gốc. Các lượt M0 và OFF thực hiện trước tinh chỉnh câu hỏi cuối trong adapter test SHADOW. Không cộng dồn số PASS của các lần chạy lại. git diff --check đạt.
