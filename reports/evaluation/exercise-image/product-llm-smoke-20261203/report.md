# Smoke sản phẩm chỉ dùng LLM Vision — 03/12/2026

**Hoàn tất smoke thật trên Android Emulator Pixel_8 / Expo Go**, chạy từ chọn ảnh trong Mobile → upload Backend → kiểm tra quyền/scan → MinIO → FastAPI production → OpenAI → lưu Backend → hiển thị lại trên Mobile. Không dùng API giả lập cho ba lượt nhận diện. Không chạy benchmark mới, deploy, git add/commit/push hoặc sửa code/policy sản phẩm.

## Kết quả thực tế

| Ảnh | Đầu ra OpenAI thực tế | Kết quả Backend/UI | Input/output tokens | Usage USD | Thời gian OpenAI |
|---|---|---|---:|---:|---:|
| Forearm plank, `v4sp-plank-001` | SUPPORTED / plank | INFORMATION, SUCCEEDED; hiển thị nhãn plank và giải thích | 1092 / 59 | 0,0005312 | 3321,42 ms |
| Side plank, `p3dev-sp-001` | OUT_OF_SCOPE / side_plank | INFORMATION, SUCCEEDED; hiển thị ngoài 3 bài hỗ trợ | 1092 / 71 | 0,0005504 | 2847,71 ms |
| Tay thẳng, `c2cand-002` | ASK; chưa phân biệt high plank với đỉnh push-up | INSUFFICIENT_DATA / NO_RELEVANT_EVIDENCE, SUCCEEDED; UI hiện “Chưa đủ dữ liệu hoặc bằng chứng hợp lệ để kết luận.” | 1092 / 104 | 0,0006032 | 3617,92 ms |

Tổng **3/6 request inference**, **0 retry**, **0 lỗi HTTP/timeout**, **0 cached tokens**. Usage tính lại trực tiếp từ token: **0,0016848 / 0,01 USD**; chưa đối soát hóa đơn. Có thêm **1 GET snapshot không gửi ảnh/không tính token**, nên tổng HTTP tới OpenAI là **4**, vẫn trong 6 nếu tính cả GET.

Ba đầu ra được giữ nguyên như nhà cung cấp trả về, không thay nhãn để khớp kỳ vọng. Đây là smoke 3 ảnh, không phải phép đo accuracy hoặc chứng minh chất lượng của luồng một lượt tương đương A2 hai lượt.

## Preflight và cap

- Snapshot `gpt-4.1-mini-2025-04-14` GET trả HTTP 200, cả ba phản hồi cũng đúng snapshot. `detail=high`, max completion 300, temperature 0, store false.
- Giá đã đối chiếu [trang model chính thức](https://developers.openai.com/api/docs/models/gpt-4.1-mini): input 0,40 / cached input 0,10 / output 1,60 USD mỗi triệu token. Trang đang đánh dấu Deprecated, không tự đổi model.
- [Công thức ảnh](https://developers.openai.com/api/docs/guides/images-vision): ảnh 640×640 → 400 patch 32px × 1,62 → 648 token ảnh.
- Dự toán bảo thủ trước gửi ảnh cho 3 lượt: **0,005334 USD**, nằm trong cap. Dùng số byte UTF-8 văn bản/schema cộng framing margin làm upper bound, không lấy số token ảnh làm toàn bộ prompt.
- Proxy cục bộ fail-closed chỉ nhận đúng model, prompt, schema và ba hash ảnh được duyệt. Ghi số request và dự phòng bền vững **trước** khi gọi OpenAI; chặn trước mỗi lượt khi chạm request hoặc USD cap. Chi phí lỗi không biết được giữ dự phòng. API key thật chỉ ở server proxy, không đưa lên Mobile hoặc log.
- Chốt prompt/schema/ảnh bằng hash tại [preflight](preflight.json). Không reset ledger để chạy thêm vòng.

## Phân quyền và hạ tầng thật

- Hai tài khoản học viên synthetic trong database mới, không dùng dữ liệu học viên thật.
- Upload có token: **201**, sha256 khớp; bytes thực tế đến OpenAI khớp từng ảnh đã duyệt.
- Upload không đăng nhập: **401**.
- Học viên khác gửi vào hội thoại không thuộc sở hữu: **403**.
- Học viên khác gắn media không thuộc sở hữu vào hội thoại của chính mình: **403**.
- Các ca kiểm tra âm không tạo thêm request OpenAI. [Bằng chứng HTTP](auth-upload-checks.json).
- Stack cô lập: PostgreSQL `llm-smoke-20261203-pg :15440`, MinIO `llm-smoke-20261203-s3 :19000`, ClamAV cục bộ `:3310`, Backend `:18180`, FastAPI `:18100`, budget proxy `:18102`, Metro `:18081`. Backend chạy JAR build sạch từ working tree hiện tại, profile dev; proposal false và embedding simulated để không phát sinh API ngoài ba ảnh.
- Các lớp nhận diện/routing/Reconcile của IMAGE-001 không được dùng: startup tạo LlmExerciseImageRecognizer, route ảnh dùng OpenAiAgentModelAdapter production, mỗi ảnh đúng một POST Vision.

## Quan sát UX còn lại

1. OpenAI trả `ask_reason` có nội dung, nhưng Backend lưu `assistantMessage` trống và `clarificationQuestion=null`; Mobile hiện thông báo thiếu dữ liệu chung, chưa nêu lý do cụ thể/hướng dẫn chụp lại. Smoke xác nhận fail-closed không đoán nhãn, **chưa xác nhận trải nghiệm hỏi lại hoàn chỉnh**. Không tự sửa trong công việc smoke này.
2. Giải thích SUPPORTED chứa tiếng Anh từ `reasoning_brief`, trong khi phần giao diện còn lại tiếng Việt. Đã ghi nguyên văn, chưa sửa prompt/đầu ra.
3. Có cảnh báo Expo Go về quyền media-library của chức năng QR có sẵn; đã dismiss cảnh báo phát triển để thao tác. Android photo picker vẫn chọn/upload được cả 3 ảnh; không coi đây là kiểm chứng thiết bị vật lý.

## Kiểm tra và dọn môi trường

- Build backend `mvnw clean package -DskipTests` đạt. Lượt package incremental ban đầu đóng gói class cũ lỗi `JdbcTemplate.query` ở Nutrition; build sạch giải quyết, không sửa mã Nutrition. Khởi động không profile cũng thiếu mail adapter; profile dev cung cấp adapter để stack test lên được.
- Test liên quan sản phẩm: `test_exercise_image_tool.py` + `test_exercise_image_limiter.py`: **14 passed**.
- Hai test budget proxy chạm request cap/USD cap xác nhận chặn trước paid upstream: **2 passed**. Ruff ba file smoke đạt.
- Sau hoàn tất đã dừng proxy, FastAPI, Backend, Metro, emulator và các container đã khởi động cho smoke (không xóa dữ liệu/container). Đã trả scanner local về trạng thái dừng như trước. Các tiến trình/dịch vụ có sẵn khác không bị dừng.
- Không sửa `.env`, không deploy hoặc thao tác ghi Git. Mọi thay đổi sản phẩm có sẵn của workspace giữ nguyên; phiên này thêm công cụ/bằng chứng smoke và cập nhật tracker.

## Bằng chứng

[Summary](summary.json) · [Budget](budget-state.json) · [Mọi request](attempts.jsonl) · [Lịch sử Backend](conversation-detail.json).

[SUPPORTED trên Mobile](screenshots/03-supported-result.png) · [OUT_OF_SCOPE trên Mobile](screenshots/04-out-of-scope-result.png) · [ASK trên Mobile](screenshots/05-ask-result.png).
