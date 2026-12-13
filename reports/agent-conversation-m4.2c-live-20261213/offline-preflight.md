# M4.2C · offline preflight

python -m pytest toàn AI Service 337 PASS, 1 SKIP, 2 cảnh báo phụ thuộc. Ruff PASS. npm run validate:contracts PASS OpenAPI, 14 schema và 52 fixture. git diff --check PASS, có cảnh báo CRLF kế thừa.

19 test runner. Ba cặp POST tuần tự qua MockTransport. Đối chiếu payload, digest, evaluator, giới hạn và stop. Thử count quá lớn hoặc sai kiểu, payload đổi, model sai, truncated, usage mất hoặc lệch, output vượt cap, schema, 429, 503, timeout, redirect, thu hồi lúc chờ, hủy, thiếu ngân sách, stop trước gửi, restart, vượt số lượng và chi phí sát trần. Không dùng mạng thật. Không kiểm lại Spring hoặc thiết bị trong lượt này.
