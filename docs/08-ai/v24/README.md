# V24 — Kiểm tra giờ tập và tiếp tục bản nháp

Ngày 24/12/2026. Thử nghiệm cục bộ, bật bằng AI_AGENT_V24_ENABLED=true cùng các cờ V23. Không thay thư viện LangGraph. Không sửa bản nháp người dùng.

[Kiểm thử toàn trình bổ sung và kết quả Android](e2e/README.md) được lưu riêng. Các số liệu dưới đây thuộc đợt đánh giá Planner trước đó.

## Chẩn đoán và thay đổi

Java trước đây chỉ kiểm ngày trùng. V24 lấy giờ bắt đầu sớm nhất trong ngày theo múi giờ lịch. Chỉ loại cảnh báo nếu giờ bài tập hợp lệ, có thứ tự và buổi mới kết thúc theo ước tính trước hoặc đúng giờ buổi cũ. Chưa xác minh được chiều ngược lại khi thiếu giờ kết thúc buổi cũ. Không bảo đảm thời lượng thực tế hoặc bảo toàn buổi cũ khi người dùng xác nhận thay thế lịch.

Planner nhận trạng thái CHECK_WORKOUT_TIMES, danh sách ngày và tên trường đã biết, bỏ câu hỏi cũ và giá trị dễ bị sao chép. Khi chờ kiểm tra và không đổi kỳ hoặc thông số, yêu cầu tiếp tục hoặc bổ sung phần ăn đã yêu cầu được chuyển thành RETRY. Java dùng REVALIDATE_PLAN_RANGE trên revision hiện tại. CREATE cùng phạm vi có thể bị hiểu là tiếp tục nếu người dùng muốn tạo mới cùng kỳ. Cần thêm kiểm thử ý định này.

## Phát lại bản nháp 8 ngày

Ngày 25, 27, 29/12 bắt đầu 06:00, kết thúc ước tính 06:50, 06:50, 06:51, trước buổi cũ 07:00. Kiểm thử Java dùng giờ từng bài của ba ngày. Model thật trên context dựng lại riêng từng lượt 6–8 trả CREATE, ADD, CONTINUE, cả ba được điều phối thành RETRY. Chưa chạy chuỗi ghi revision trên chính bản nháp này. Trace cục bộ trong scratch/v24/release-replay-53689a78.

## So sánh Planner

Dùng gpt-4o-mini-2024-07-18. Bộ 120 ca gồm 12 mẫu với ngày và trạng thái khác nhau, không phải 120 hội thoại độc lập từ chat tới áp lịch. Đánh giá hành động, loại thao tác, ngày và giờ theo tools/v24_replay.py. Lấy 100 ID đầu theo thứ tự tăng dần trong 101 ca cả hai phiên bản có gọi model và ghi nhận tên model, không lọc theo điểm. Đây là tập con chọn sau khi chạy. Điểm trước sửa cuối.

| Tập | V23 | V24 |
|---|---:|---:|
| 100 ca gọi model cả hai bên | 53/100 | 93/100 |
| Trung bình mỗi ca trên tập này | 3,20 giây | 2,91 giây |
| 100 ca ban đầu gồm cả xử lý cục bộ | 52/100 | 91/100 |
| 40 ca cần kiểm tra lại | 0/40 | 40/40 |
| Toàn bộ 120 | 64/120 | 103/120 |

Trong 120 ca, 9 câu ngày thứ N được hỏi lại, 8 câu buổi tập thứ N bị sửa sai ngày theo đáp án. Sau khi thêm bước hỏi rõ cho đổi giờ mơ hồ, chạy lại riêng ID 110–119 cho 9 ASK và 1 EDIT đúng, không còn sửa sai ngày trong nhóm này. Giữ nguyên đáp án, không cộng điểm hỏi lại. Chưa chạy lại toàn bộ sau bản sửa cuối. Các lượt thử trước lưu tại scratch/v24. Xem results.json, trường live100 và retest.

## Expo Go Android

Một ca trên emulator-5580, DB gymstar_e2e_24. Dùng entry QA với API ứng dụng, chat và gửi thông số qua API clarify, tạo workout và meal, nghỉ thứ Hai, lưu, áp dụng và đọc lại 06–12/04/2029. Còn 3 buổi và 21 bữa. Xem android.json. Không kiểm tra thao tác tay trên UI hoặc lịch có sẵn của người dùng. Chạy trước thay đổi cuối của Planner. Kiểm thử tự động đạt 88 Python và 7 Java thuộc các bộ đã chọn.
