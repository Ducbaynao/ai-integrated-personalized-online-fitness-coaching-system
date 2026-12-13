# Regression · 13/12/2026

Các log h-*.log ở services/backend/target. [Trích kết quả](checks.txt).

|Nhóm|Kết quả|
|---|---|
|python -m ruff check .|PASS|
|python -m pytest -q -p no:cacheprovider, simulated|451 pass, 1 skip, 2 cảnh báo deprecation, h-polarity|
|M4.2E offline|151 + 43 + 31 pass, h-old, h-fields, h-41|
|npm validate:contracts, test:contracts, validate:openapi|14 schema, 52 fixture, 22 test, OpenAPI hợp lệ|
|Spring UTC, nhóm baseline, router, HybridPlan|122 tổng, 13 skip, 109 pass, h-m0|
|G, OFF, SHADOW cũ|h-g0, g1, g2 thành công|
|H API, quyền, restart, edits, routing|7/7, h-eight|
|[M0](baseline-comparison.md)|47 PASS, X8 FAIL, X10 BLOCKED, không đổi so với rubric M4.1|
|Đối chứng mới|X8 và X10 PASS trong previewApi|

Không cộng các nhóm chồng lặp. M0 và nhóm cũ chạy trước các chỉnh sửa cuối cho preview, không phải full CI. Không chạy holdout, live hay thiết bị.

git diff --check đạt. Lượt h-gfinal phát hiện lỗi khi evidence phủ định bao cả câu nhiều mệnh đề. Đã neo theo giá trị tương ứng từng mệnh đề và bổ sung test cho dây kháng lực và đính chính 4 → 3. Nhóm h-eight chạy trước thay đổi cuối này. Chạy lại h-gfix thành công 4/4, 24 chuỗi không còn lỗi.
