# Regression offline 13/12/2026

- AI_TEST_MODE=true, F01/F02 simulated, venv AI. python -m pytest -q tại services/ai-service đạt 377, bỏ qua 1. Hai cảnh báo deprecation và một cảnh báo cache. Lần đầu 98 lỗi quyền thư mục temp, chạy lại với TEMP/TMP mới trong backend/target. Ruff AI đạt.
- pytest test_v4.py -p no:cacheprovider đạt 74. Ruff V4 đạt. Fake từ count tới output, validation, hai bảng điểm, quota 15/20, dừng giữa cặp, lỗi liên tiếp và không retry. Các validator v2/v3, diagnostics, quota và stop nằm trong AI và Recovery.
- test_recovery.py đạt 52 khi loại pilot khỏi lệnh chính, pilot chạy riêng đạt với biến LIVE trỏ thư mục giả không tồn tại. Lần đầu test_pilot đã mở SQLite Recovery bằng mode=ro vì mặc định trỏ ledger thật. Assertion mong chưa có kết quả đã thất bại. Không chạy lại live hay sửa assertion. Hai SHA256 không đổi, hai marker stop vẫn có. Probe Java in AccessDeniedException trên JAR cache dù trả thành công. Không dùng pilot này làm bằng chứng live.
- Maven offline với repo local chỉ định và compiler.fork=true báo BUILD SUCCESS cho PlanIntentTest, PlanTimeTest, HybridPlanTest, AgentDateResolverTest, PlanRangeDomainValidatorTest. 27 chạy gồm 1 skip HybridPlanTest, không failure/error. Có AccessDeniedException javac khi xử lý cache, không đảm bảo clean build. Hai lần đầu lỗi resolve parent và quyền JAR. Log services/backend/target/v4-java3.log.
- npm run validate:contracts đạt OpenAPI, 14 schemas và 52 fixtures. npm run test:contracts đạt 22/22. git diff --check đạt.
- Live, provider schema acceptance, count thật, thiết bị, benchmark mở rộng đều NOT RUN.
