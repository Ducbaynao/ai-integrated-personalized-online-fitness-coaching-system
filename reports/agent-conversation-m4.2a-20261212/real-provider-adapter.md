# Adapter phân loại

POST /internal/v1/workflows/intent/classify vẫn yêu cầu X-Internal-Service-Key. Đường OpenAI dùng HTTPX async, TLS mặc định, không proxy môi trường, không redirect, không tool, store=false, không retry. Chỉ cho phép https://api.openai.com/v1/chat/completions với model chính xác gpt-4o-mini-2024-07-18. Thời gian HTTP tối đa bằng remainingMs trừ 50 ms, Spring giới hạn 2.500 ms.

Cần đồng thời bật cờ Spring, ENVIRONMENT=qa, SEMANTIC_CLASSIFIER_PROVIDER=openai, SEMANTIC_QA_APPROVED=true, SEMANTIC_QA_MODEL đúng OPENAI_MODEL, khóa nội bộ riêng, khóa provider hợp lệ và quota. Mặc định disabled. simulated không đi ra ngoài. Chưa bật trên runtime. Không có xác nhận provider thật chấp nhận schema, thời gian phản hồi hay độ chính xác. Xem quota-guard.md.
