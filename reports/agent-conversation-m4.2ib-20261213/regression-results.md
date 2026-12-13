# Kiểm chứng

- AI pytest simulated 509 đạt, 1 bỏ qua, 2 cảnh báo. Lần trước 507 đạt, 1 lỗi deadline InBody khi chạy đồng thời build. Chạy lại nguyên test không sửa timeout. Ruff đạt. Nhóm context, ledger và evaluator nằm trong tổng.
- Maven offline UTC PostgreSQL Testcontainers nhóm M0 124 tổng, 108 đạt, 16 skip. [Rubric](baseline-comparison.md) 47 PASS, X8 FAIL, X10 BLOCKED lịch sử. G 4/4 với 24 chuỗi, H 7/7 với X8 và X10 đối chứng, routing, race, restart. Không phải full CI.
- npm validate:contracts 14 schema và 52 fixture, test:contracts 22/22, Redocly OpenAPI và FastAPI schema context hợp lệ.
- Verify JAR 17 kiểm tra. [Smoke A–H](final.txt) 35 tin và hai lượt chọn bổ sung. [Đối chứng](integration.txt) kiểm phản hồi, state và seal. git diff --check đạt. Chưa chạy benchmark bốn arm, live hoặc thiết bị.
- Log cục bộ services/backend/target/ib-complete.log, ib-m0.log, ib-g.log, ib-h.log, ib-final.log, ib-integration.log. Log contract ia-contract.log, ia-contract-tests.log, ia-openapi.log.
