# M4.2F · CV-13 IN_REVIEW · 13/12/2026

[Phân tích](root-cause-analysis.md) · [Replay](offline-replay-results.md) · [Chuỗi](multi-turn-results.md) · [Regression](regression-results.md) · [Handoff](next-implementation-handoff.md)

Trong services/ai-service, app/evaluation/conversation.py triển khai extract → Shadow.turn → validate → merge → câu hỏi. Frame chỉ giữ cách hiểu. Context do host tin cậy cung cấp. Khởi tạo Shadow yêu cầu AI_TEST_MODE=true. Không đăng ký route mới, không đổi dependency production.

interpretation_adapter nối transport tiêm từ ngoài vào Interpretation và checked của internal_interpretation. TestClient thực sự POST /internal/v1/workflows/intent/interpret với synthetic_interpreter. Phần mở rộng availability, explicitAction và planWeekOrdinal được kiểm tại biên nhưng chưa nhập vào state. Sau validate của internal_shadow, chỉ bổ sung số phút tập có evidence duy nhất, tương thích phạm vi và đủ confidence. Các trường whitelist khác chỉ tăng bằng chứng khi khớp. Không nhận ID. safe_diagnostics.py cung cấp metadata cho runner tương lai.

tests/test_conversation_qa.py chạy chains.txt và kiểm âm tính. audit.py dùng runner41.rows/canonical thuần offline và sealed. Tại thư mục này dùng Python venv AI, PYTHONPATH trỏ services/ai-service, AI_TEST_MODE=true, chạy python audit.py. Không dùng start, preflight live hay SQLite.
