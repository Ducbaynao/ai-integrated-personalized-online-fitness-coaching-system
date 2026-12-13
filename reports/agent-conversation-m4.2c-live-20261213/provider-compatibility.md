**[Live Smoke đã hoàn tất về kỹ thuật](live-smoke-summary.md)**. Câu 1 v1, câu 2 và 3 cv13-v2. Đã khóa 10/10 request.

## Ghi nhận trước phiên v2

# M4.2C · provider compatibility

**[LIVE PARTIAL — STOPPED](live-smoke-summary.md)**. Câu 1 hợp lệ ở lần riêng. Câu 2 dừng tại analysis_incomplete. Câu 3 chưa gửi. Các phiên đã khóa.

## Lịch sử trước khi chạy


[GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) hỗ trợ Responses, Structured Outputs và reasoning.effort none. Model phải bằng gpt-6-luna. Không chấp nhận snapshot khác. [Create](https://developers.openai.com/api/reference/resources/responses/methods/create) dùng text.format json_schema strict, store false, service_tier default, max_output_tokens 1600 gồm reasoning. Chỉ nhận một assistant message completed với một output_text hợp schema. Dừng khi refusal, tool, incomplete, usage thiếu hoặc model sai.

[Quyền](https://developers.openai.com/api/docs/guides/rbac) cần project QA được phép gọi model và tạo Responses. Chưa kiểm quyền thực tế trên hai endpoint. Không probe ngoài kế hoạch. HTTP 401/403 sẽ dừng, không đổi key.
