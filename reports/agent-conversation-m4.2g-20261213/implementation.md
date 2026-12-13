# M4.2G · CV-13 IN_REVIEW

- [Kiến trúc trước khi sửa](architecture-integration.md) và [contract QA](semantic-contract.md).
- [Context](pending-context-integration.md), [routing](routing-and-merge.md), [an toàn](safety-and-concurrency.md).
- [E2E](end-to-end-results.md), [hội thoại](multi-turn-results.md), [latency](performance-results.md), [regression](regression-results.md), [49 ca](baseline-comparison.md).
- [Runtime](runtime-qa-preparation.md), [Device UAT](device-uat-plan.md), [bàn giao](next-implementation-handoff.md).

AI Service chuyển Frame và extract từ app/evaluation/conversation.py sang app/rules/conversation.py. Python Shadow chỉ còn dùng cho kiểm thử cũ. app/api/routes/context_qa.py được gắn riêng trong host.py. tests/test_context_qa.py kiểm hợp đồng, danh sách, lỗi và xác thực.

Spring thêm ContextShadow, ContextInterpreter và hook tùy chọn trong AiAgentConversationService. AiPlanRangeAcceptIntegrationTest nạp ContextHost qua cấu hình test. ContextBoundaryTest kiểm biên HTTP và đồng thời. ContextCheckpoint chạy với database container. Không tạo migration. Không đổi lệnh workflow hoặc API Mobile. Không có LLM trong phép đo.
