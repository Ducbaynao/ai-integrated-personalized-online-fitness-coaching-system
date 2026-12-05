# Hoàn thiện trải nghiệm nhận diện ảnh LLM Vision — 03/12/2026

Đã sửa luồng ASK, Việt hóa câu trả lời và kiểm tra lưu/đọc lịch sử. Chỉ dùng phản hồi smoke đã lưu: **0 API LLM trả phí, 0 USD**. Giữ nguyên snapshot, prompt, taxonomy và đường chạy LLM Vision một lượt cho plank / push-up / squat.

## Thay đổi

- ASK hợp lệ trả `SUCCEEDED / CLARIFICATION_REQUIRED`, cùng `clarificationQuestion` tiếng Việt nêu ảnh chưa đủ dấu hiệu và đề nghị ảnh khác rõ toàn thân, tay/chân ở góc ngang. Không gán bài tập khi chưa đủ bằng chứng. Câu hỏi sử dụng contract hiện có, được Backend lưu PostgreSQL và Mobile hiển thị khi mở lại hội thoại; không cần migration.
- SUPPORTED trả câu ngắn bằng tiếng Việt, ví dụ “Ảnh cho thấy bài plank.” OUT_OF_SCOPE giải thích giới hạn ba bài bằng tiếng Việt. Không đưa snapshot, mã nhánh, `reasoning_brief` hoặc `ask_reason` thô vào câu trả lời. Dữ liệu chẩn đoán gốc vẫn nằm trong tool observation.
- Timeout, quá tải và quota vẫn là lỗi vận hành `FAILED / INSUFFICIENT_DATA` với `TIMEOUT` hoặc `PROVIDER_ERROR`; không chuyển thành ASK, không đổ lỗi chất lượng ảnh. Thông báo an toàn bằng tiếng Việt được lưu trong `assistantMessage`; Mobile dùng thông báo đó cho lượt ảnh, có fallback cho lịch sử cũ.
- Mobile thay phần giới hạn kỹ thuật bằng lời giải thích người dùng hiểu được; vẫn không đánh giá kỹ thuật, đếm số lần tập hay tự ghi buổi tập từ ảnh.

## Kiểm chứng

| Kiểm tra | Kết quả |
|---|---|
| AI: agent loop, OpenAI adapter, image tool, limiter | 94 passed |
| Mobile: conversation + API | 20 passed |
| Backend–FastAPI–PostgreSQL, HTTP thực, Vision replay | 1 passed, 0 skipped |
| Ruff file Python đã sửa; ESLint file Mobile đã sửa | PASS |
| Mobile TypeScript; Git diff whitespace | PASS |
| Android Pixel_8 / Expo Go, 1080×2400 | SUPPORTED, OUT_OF_SCOPE, ASK hiển thị bằng tiếng Việt |
| Mở ASK từ nút Lịch sử | Câu hỏi được giữ nguyên |
| ASK với font scale 1.3 | Nội dung câu hỏi đầy đủ, không bị cắt; đã trả font scale về 1.0 |

Fixture [exercise_image_smoke_responses.json](../../../../services/ai-service/tests/fixtures/exercise_image_smoke_responses.json) sao chép nguyên ba response body từ [attempts.jsonl của smoke gốc](../product-llm-smoke-20261203/attempts.jsonl). Không thay bằng đáp án kỳ vọng. Test đi qua recognizer, tool, bounded runner và response contract bằng MockTransport. Test lỗi vận hành có timeout, rate limit và quota; không dùng khóa thật.

Test Backend chạy PostgreSQL Testcontainers và FastAPI production routes, chỉ endpoint Vision được thay bằng HTTP replay cục bộ. Kiểm tra câu trả lời SUPPORTED, OOC, câu hỏi ASK qua POST turn và GET history; giữ hồi quy thu hồi quyền ảnh giữa lượt (kết quả bị chặn, không lộ câu trả lời). Không còn yêu cầu bundle IMAGE-001 hoặc ảnh cá nhân để chạy test này.

Đối chiếu runtime Android: dùng stack smoke cô lập và **ba media đã upload trong smoke cũ**, tạo ba hội thoại replay mới. Backend vẫn kiểm quyền và FastAPI vẫn lấy bytes qua endpoint nội bộ. Vision trỏ `127.0.0.1:18100/test/model` với khóa giả; ba POST Vision đều là replay local. Không upload lại hoặc gọi OpenAI. [Tổng hợp](offline-replay.json), [ASK mới](ask-turn.json), [ASK đọc lại](ask-history.json), [SUPPORTED](supported-history.json), [OOC](out-of-scope-history.json).

Ảnh kiểm chứng: [ASK mở từ lịch sử](screenshots/02-ask-reopened-history.png), [ASK chữ lớn](screenshots/03-ask-large-text.png), [OUT_OF_SCOPE](screenshots/04-out-of-scope.png), [SUPPORTED](screenshots/05-supported.png). Nội dung trả lời không chứa tên model, tiếng Anh thô hoặc mã nhánh. Không thêm layout/token/navigation mới; dùng màn hình Student AI conversation hiện có. Không có Figma frame riêng cho trạng thái nhận diện ảnh được kiểm chứng trong phiên này. Header có sẵn vẫn có dòng phụ dài ở font lớn; không coi ảnh chữ lớn này là nghiệm thu toàn bộ accessibility của màn hình.

Lệnh hồi quy:

```text
services/ai-service: .venv/Scripts/python.exe -m pytest tests/test_agent_loop.py tests/test_openai_provider.py tests/test_exercise_image_tool.py tests/test_exercise_image_limiter.py -q -p no:cacheprovider
apps/mobile: npm test -- --runInBand src/__tests__/aiAgentConversation.test.tsx src/__tests__/aiAgentApi.test.ts --silent
services/backend: .\mvnw.cmd -q -Dtest=AiExerciseImageCrossLayerE2EIntegrationTest test
```

## Giới hạn và trạng thái

Đây là kiểm chứng tích hợp/hiển thị bằng dữ liệu đã lưu, không đo accuracy mới, không phải smoke OpenAI mới hoặc benchmark. Câu hỏi ASK dùng lời giải thích trung tính về thiếu dấu hiệu; không tự dịch/suy diễn lý do chi tiết của provider. Hội thoại ASK cũ đã thiếu câu hỏi không được backfill. Có hai cảnh báo deprecation của thư viện test AI; không có test thất bại. Expo Go có cảnh báo media library phát triển có sẵn; đã đóng khi kiểm tra giao diện.

Không sửa bằng chứng smoke gốc, policy sản phẩm, model/prompt hoặc valid/test; không deploy, git add/commit/push. Gate release giữ OPEN. Đã dừng các tiến trình/container khởi động riêng cho replay và giữ nguyên dữ liệu hội thoại kiểm chứng.
