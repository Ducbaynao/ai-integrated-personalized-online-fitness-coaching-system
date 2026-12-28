# Kiểm thử tạo lịch tập kèm thực đơn 19 ngày sau khi xác nhận lưu ý

## Phạm vi

Chạy API thật với tài khoản thử nghiệm trên PostgreSQL riêng. Gọi cùng endpoint và gửi cùng lựa chọn với Expo Go, chưa kiểm tra trực tiếp hiển thị trên thiết bị. Không lưu vào thư viện hay áp dụng vào lịch cá nhân.

Bản thử cuối dùng dữ liệu mô phỏng một buổi đã xếp lịch trong khoảng yêu cầu và các bài có nhóm cơ chính trùng nhau. Đây là dữ liệu tạo tình huống kiểm thử, không phải đánh giá an toàn của lịch tập. Mục tiêu tăng cơ và câu trả lời không dị ứng là giả định cho tài khoản thử.

## Cách tái hiện

1. Gửi “Này”, sau đó “Tạo lịch tập và thực đơn trong 19 ngày tiếp theo cho tôi”.
2. Gọi POST /api/v1/ai/workflows/drafts/{draftId}/clarify với phiên bản mới nhất sau mỗi bước. Chọn 7 buổi/tuần, 75 phút/buổi, tạ đơn, tạ đòn, ghế tập, máy cáp và dây kháng lực. Cho phép bài tập tay không. Xác nhận không có hạn chế.
3. Xác minh hai mã WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN và WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW. Xác nhận “Tôi đã xem các lưu ý” với đúng mã và dấu kiểm tra của bản nháp. Không tự bỏ qua cảnh báo.
4. Gửi các câu ở bảng dưới trong cùng hội thoại. Kiểm tra bản nháp sau từng bước.

| Lượt | Phản hồi ở bản mới | Thời gian |
|---|---|---:|
| Tôi đã xem các lưu ý | WF_MISSING_NUTRITION_TARGET thay cho trạng thái chờ không có lý do | Không đo riêng |
| Tôi bảo lên cả thực đơn cơ mà | Hỏi mục tiêu dinh dưỡng | 327 ms |
| Vào bản hiện tại | Giữ bản đang mở, hỏi mục tiêu, không chuyển sang hỏi đáp kiến thức | 478 ms |
| Tăng cơ | Hỏi về dị ứng | 416 ms |
| Không có | Ghép 19 ngày thực đơn vào bản nháp | 8.258 giây |

## Đối chiếu kết quả

- Một bản nháp, từ 21/12/2026 đến hết 08/01/2027. Phiên bản 5 chờ xác nhận, phiên bản 6 có thông tin xác nhận, phiên bản 7 đã có mục tiêu, phiên bản 8 có thực đơn.
- Cả hai câu nhắc lại đều giữ nguyên phiên bản 6. Nội dung tập của phiên bản 5–8 giống nhau. Thông tin xác nhận hai cảnh báo vẫn còn ở bản 8.
- Đủ 19 ngày tập và 19 ngày ăn trùng ngày, 3 bữa mỗi ngày. Tất cả 57 bữa đều có món. Trạng thái UNVERIFIED không xác nhận calo hoặc macro.
- Khi đủ thông tin từ trước, kiểm thử tích hợp dùng bộ mô phỏng tạo thực đơn ngay sau xác nhận và kiểm tra gửi lại cùng thao tác chỉ gọi bộ tạo món một lần.
- Ca chạy API không có cảnh báo cũng tạo 57 bữa. Một lần chạy khác thiếu bộ nhớ khi khởi động và một lần bị gián đoạn trước bước xác nhận. Lần kiểm thử đầy đủ cuối cùng có chi phí API đo được khoảng 0,00196 USD, gồm nạp tài liệu thử.
‐ Bộ kiểm thử backend cuối cùng gồm 27 ca đạt, không có lỗi hoặc ca bỏ qua.
