# Kiểm chứng local

|Lệnh hoặc phạm vi|Kết quả|
|---|---|
|python -m ruff check . tại services/ai-service|PASS|
|python -m pytest -q -p no:cacheprovider, AI_TEST_MODE=true, F01/F02 simulated|559 đạt, 1 skip, 2 cảnh báo deprecation|
|pytest test_recovery_ib01, test_ic_dispatch, test_ic, test_ib_ledger|73 đạt, gồm 41 Recovery. Không cộng với full suite.|
|qa_recovery_candidate.py|2 POST loopback, không header xác thực, sealed replay thành công|
|Maven offline UTC HybridPlanTest, ContextBoundaryTest, SemanticRoutingTest với qa.context.test=true|11 test, 10 đạt, 1 skip. Không bật hybrid.export để tránh chạy lại export lịch sử.|
|npm run validate:contracts, test:contracts, validate:openapi|14 schema, 52 fixture, 22 test và OpenAPI đạt|
|git diff --check|Exit 0, cảnh báo chuyển LF/CRLF có sẵn|

Log cục bộ services/backend/target/recovery-unit-final.log, recovery-results.xml, recovery-ai-final.log, recovery-context.log, recovery-validate-contracts.log, recovery-test-contracts.log và recovery-validate-openapi.log. Test mới [test_recovery_ib01.py](../../services/ai-service/tests/test_recovery_ib01.py) và [kiểm JAR, loopback](../../services/ai-service/qa_recovery_candidate.py). Không chạy lại 19 ca live, không thử provider thật. Không phải CI GitHub.

git status --short từ 88 lên 91 dòng do thư mục app/qa đã có thay đổi từ trước. Ba module mới trong thư mục đó, hai file kiểm thử, thư mục báo cáo và cập nhật ba tài liệu project. Không stage hoặc commit.
