# Regression M4.2E · LIVE NOT RUN

- AI Service pytest 377 đạt, 1 skipped, 2 cảnh báo. Bao gồm v3, shadow, Responses, quota. Ruff toàn AI Service và thư mục benchmark đạt.
- pytest test_preflight.py 14 đạt. runner.py --check qua python -I đạt.
- Maven offline JVM UTC, Spring PostgreSQL Testcontainers và HTTP mock. HybridPlanTest, hybridRace và semanticRevocation có 10 đạt, 1 bỏ qua export cũ. HTTP A–E, chat/form, stale revision và recoverClarify 20 đạt. Không cộng lại các lượt M4.2D. Không chạy toàn Backend vì chỉ thêm bộ đánh giá độc lập.
- npm run validate:contracts đạt OpenAPI, 14 schema và 52 fixtures. git diff --check đạt.
- Log tại services/backend/target/m42e-*.log. Không thay runtime, Mobile, Git hay database dev. Live provider, Device UAT và Actions NOT RUN.
