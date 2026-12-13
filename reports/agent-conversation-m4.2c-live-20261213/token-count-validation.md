**[Live Smoke đã hoàn tất về kỹ thuật](live-smoke-summary.md)**. Câu 1 v1, câu 2 và 3 cv13-v2. Đã khóa 10/10 request.

## Ghi nhận trước phiên v2

# M4.2C · token count validation

**[LIVE PARTIAL — STOPPED](live-smoke-summary.md)**. Câu 1 hợp lệ ở lần riêng. Câu 2 dừng tại analysis_incomplete. Câu 3 chưa gửi. Các phiên đã khóa.

## Lịch sử trước khi chạy


[POST /v1/responses/input_tokens](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count) nhận model, instructions, input, reasoning và text.format gồm schema. Hai chuỗi byte JSON được tạo trước khi đếm. Phần chung giống nhau. Chỉ generation thêm giới hạn output, tắt lưu và chọn giá tiêu chuẩn. Không áp dụng cho Chat. SHA256 cả hai body được ghi riêng trong calls.hash. Policy SHA256 7e0e2f2d44a92b0ce7111c3fbc0851594de43383798fcc209b39239793865457.

Chỉ chấp nhận response.input_tokens nguyên 1–16384. Kiểm lại policy, bytes và quyền trước sinh. Sau sinh bắt buộc usage.input_tokens bằng số đã đếm, output 1–1600 và tổng khớp. Đây là kiểm chứng offline. Chưa có số token thật.
