# Chạy offline

|Bộ|Kết quả|
|---|---|
|AI Service pytest simulated|462 pass, 1 skip, 2 cảnh báo deprecation|
|Ruff check .|PASS|
|Contract, OpenAPI|14 schema, 52 fixture, 22 test, Redocly hợp lệ, FastAPI dựng được OpenAPI route context|
|M4.2E offline|74 V4, 43 fields, 53 recovery, 24 mock live, 31 V4.1 đạt|
|Backend UTC nhóm M0 và unit|124 tổng, 16 skip, 108 đạt|
|[Business baseline](baseline-comparison.md)|47 đạt, X8 fail, X10 blocked, không thay rubric|
|G/F|4 test đạt, 24 chuỗi|
|H|7 đạt gồm routing, nhiều thao tác, X8/X10 đối chứng, race, restart|
|Standalone|JAR 17 kiểm tra target, 8 chuỗi, hai lần restart, kiểm quyền và barrier|
|git diff --check|PASS|

Log local services/backend/target/ia-*.log. Không tính các nhóm trùng thành tổng độc lập. Pytest toàn bộ chạy trước điều chỉnh latch chỉ giữ request đầu tiên. Latch mới được chạy qua JAR. Không phải CI hoặc UAT.
