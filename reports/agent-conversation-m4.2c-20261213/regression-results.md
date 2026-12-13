# Regression results · M4.2C

Maven offline UTC, Testcontainers, provider giả, pom-m42c.xml, package 31 lớp Agent, PlanRange, Workflow, SemanticClassifier, PlanIntent, PlanTime, ScopedPlanEdit và ShadowParserExport. target/m42c-package.log 197 test, 189 PASS, 8 SKIP, 0 lỗi. Có HTTP A–E, quyền, hủy, chống mutation, smoke và restart. Lượt wire 2 PASS và baseline 3 PASS chạy riêng theo cờ, không cộng dồn. score.py xác nhận 95 lượt, semantic 0, 47/49, X8 FAIL và X10 BLOCKED như trước.

AI Service python -m pytest 318 PASS, 1 SKIP, 2 cảnh báo Starlette/AnyIO. python -m ruff check . PASS. npm run validate:contracts PASS 14 schema, 52 fixture. GET OpenAPI PASS. git diff --check PASS. Không chạy toàn bộ Backend, GitHub Actions, Device UAT hoặc live.
