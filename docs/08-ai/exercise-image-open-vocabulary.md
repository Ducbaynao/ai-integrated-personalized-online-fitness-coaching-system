# Nhận diện ảnh bài tập với danh sách mở

Ngày 03/12/2026, chủ dự án yêu cầu bỏ giới hạn pilot plank/push-up/squat của đường chạy LLM Vision. Thay đổi này thuộc nhận diện ảnh trong conversation Student (INFORMATION), không thay đổi quyền Student-own upload, danh mục bài tập, giáo án hay lịch sử tập luyện.

## Hành vi hiện tại

- LLM có thể trả tên bài và biến thể ngoài ba bài pilot, gồm bài sức mạnh, bodyweight, cardio và tư thế yoga. Các ví dụ trong prompt không phải danh sách cho phép cố định.
- `SUPPORTED` nghĩa là đủ dấu hiệu nhận diện trong ảnh, không có nghĩa đã khớp bài tập trong danh mục hay xác nhận tập đúng. `predicted_label` là tên ngắn, tối đa 120 ký tự; ưu tiên tiếng Việt hoặc tên tiếng Anh thông dụng.
- `ASK` khi ảnh không đủ bằng chứng, bị che/cắt/mờ hoặc khó phân biệt động tác, ví dụ high plank với đỉnh push-up. Agent trả câu hỏi bổ sung bằng hợp đồng clarification hiện có.
- `OUT_OF_SCOPE` dành cho ảnh không thể hiện hoạt động tập luyện, ví dụ đồ ăn, tài liệu hoặc dụng cụ đứng riêng; không dùng để loại một bài chỉ vì không thuộc ba bài cũ hoặc không có trong danh mục.
- Không tự gán `exerciseId`, đếm rep, kết luận kỹ thuật/chấn thương, liều lượng hay hoàn thành buổi tập. Kết quả không có quyền áp dụng thay đổi nghiệp vụ.

Provider schema v2 chấp nhận chuỗi tên thay cho enum ba bài. Validator giới hạn tên, loại trường không hợp lệ và giữ null cho ASK/OUT_OF_SCOPE. Tool nhận diện công bố `recognitionScope=OPEN_VOCABULARY`, `catalogMapped=false`, taxonomy `open-exercise-llm-vision-v2`; agent prompt `agent-v1.0.8`. Model, detail, retry và timeout giữ nguyên cấu hình hiện có. Backend và hợp đồng response công khai không cần đổi vì vẫn nhận câu trả lời INFORMATION/clarification như trước.

## Kiểm chứng và giới hạn

Kiểm thử offline dùng HTTP transport mô phỏng kiểm tra tên mới qua provider/tool/agent, tên tiếng Việt, payload sai, ảnh không phải bài tập, ASK và lỗi vận hành/concurrency. Replay phản hồi smoke cũ giữ nguyên để kiểm tra xử lý dữ liệu lịch sử; không chứng minh khả năng phân loại của prompt mới. Không chạy benchmark, mở valid/test hay gửi API trả phí trong thay đổi này.

Các số liệu pilot/holdout ba bài trước đây chỉ áp dụng phạm vi và prompt cũ; không đại diện độ chính xác trên danh sách mở. Khả năng trả tên nhiều bài không bảo đảm nhận đúng mọi bài từ một ảnh tĩnh.

Kiểm tra đã chạy: pytest 71 passed (tool ảnh, concurrency limiter, agent loop); Jest conversation 18 passed; Ruff các file Python thay đổi và ESLint screen/test Mobile đều đạt. Pytest có hai cảnh báo deprecation của Starlette/httpx/anyio sẵn có. Không có paid API call; chưa kiểm chứng độ chính xác nhận diện mở trên ảnh thật hoặc xác nhận giao diện vật lý sau thay đổi.
