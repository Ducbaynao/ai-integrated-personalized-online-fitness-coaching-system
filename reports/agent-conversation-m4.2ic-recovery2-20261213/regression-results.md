# Hồi quy offline

|Phạm vi|Kết quả|
|---|---|
|AI Service, python -m ruff check .|PASS|
|pytest tests/test_r2.py|55 passed|
|pytest test_r2, test_recovery_ib01, test_ic_dispatch, test_ic, test_ib_ledger|128 passed, bao gồm 41 Recovery trước|
|pytest -q -p no:cacheprovider toàn AI Service với provider mô phỏng|614 passed, 1 skipped, 2 warnings|
|npm run validate:contracts, test:contracts, validate:openapi|exit 0 cả ba, 22 test đạt|
|Backend Maven offline UTC, nhóm baseline router/time/plan/hybrid|124 gồm 16 skipped, không lỗi|
|ContextBoundaryTest + conversationalContext|4 đạt|
|SemanticRoutingTest, SemanticEditsTest + previewApi, previewPermissions, restartPreview|7 đạt|
|Standalone A–H và A–V|exit 0 cả hai|
|Preflight manifest và qa_r2_candidate.py|PASS, đúng hai digest, không Authorization, replay ổn định|
|git diff --check|exit 0, cảnh báo LF/CRLF|

Các nhóm có test trùng nhau, không cộng dồn. Log tại services/backend/target/r2-{build,m0,g,h,chains,verified,verified-unit,verified-ai}.log. Dùng Docker loopback cho integration. Không bật export holdout. Không chạy IB02–20 hoặc live, không kết luận CI hay Device UAT.
