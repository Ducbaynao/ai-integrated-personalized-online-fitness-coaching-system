# Offline preflight · M4.2C

Spring Boot random port + PostgreSQL Testcontainers → JUnit HTTP client trong context Spring → FastAPI → shadow adapter → MockTransport → validate → [evaluator offline](offline-comparison.json). Không có endpoint production chuyển tiếp shadow. Ba POST hợp lệ 200, thiếu key 401, lượt thứ tư 503. Worker thường PID 7636. Ledger 3 sent, 7317 micro-USD dự phòng mô phỏng, locked 0 và marker stop sau lượt vượt. Không có thay đổi fingerprint sau từng câu trên drafts, monthly_planner, workout, nutrition, food_log_items, fitness_goals, student_profiles và meals.

Lượt wire riêng health Spring 54524, FastAPI 54503 và openapi.json đều 200. Shadow 200, anonymous 401, PostgreSQL unchanged. Các cổng tạm đã đóng. [Stop](global-stop-verification.md) và [outbound](outbound-isolation.md).
