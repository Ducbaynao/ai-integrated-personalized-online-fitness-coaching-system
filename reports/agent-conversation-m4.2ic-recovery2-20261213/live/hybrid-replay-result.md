# Replay Spring offline

Đọc Result2 từ ledger SEALED theo mode ro immutable, kiểm hash, không đưa raw response vào replay. Chạy JAR chat-qa-eacbfc93b1b4.jar, FastAPI loopback chỉ trả Result2 đã kiểm, chat tổng hợp mới, PostgreSQL container riêng. Không gọi model. Log services/backend/target/r2-live-replay.log, REPLAY PASS, QA stopped. Đây là kiểm tra tái hiện PARTIAL.

Spring giữ goal GAIN, location HOME, frequency 3. Không có days. Không target hoặc proposal thực thi. Fingerprint bảng nghiệp vụ trước và sau không đổi. Renderer QA trả lời

> Bạn xác nhận lại phần thông tin chưa rõ nhé?

PlanIntent.parse nhận UPDATE PLAN WORKOUT, days=35 và durationQuestion=false. QaPreview.reply chỉ bù days khi fresh đúng. Mở đầu “Lên khung tập” không khớp mẫu tạo/lập giáo án. Bridge stage_r2.py bật memory.creating khi nhận CREATE nhưng không đổi fresh. Nhánh PARTIAL chuyển CONFLICT, window không có câu hỏi chuyên biệt. Đề nghị sau khi xác nhận đúng phạm vi tạo mới và bảo toàn 35 ngày, hỏi “Bạn muốn bắt đầu lịch tập 5 tuần từ ngày nào?”. Đây là đề xuất, không phải output Luna.
