# V24 — Kiểm thử toàn trình ngày 24/12/2026

## Phạm vi

Dùng 100 đầu vào có sẵn từ bộ langgraph_v21_bench.jobs, 7 ngày mỗi ca, mục tiêu tăng cơ hoặc giảm cân, 2–7 buổi/tuần, 30–45 phút, có hoặc không có thiết bị. Đây là kiểm thử hồi quy theo tham số, không phải 100 cách diễn đạt khác nhau. Model OpenAI thật được bật trong AI service. Tệp *-model.json đối chiếu ID lượt chat với modelCalls trong log Java. Các số này không bao gồm toàn bộ lệnh gọi của Worker.

Cả hai lượt dùng API với 5 tác vụ song song, mỗi lượt một cơ sở dữ liệu riêng. Mỗi ca khởi tạo hội thoại, yêu cầu cả tập và ăn, trả lời mục tiêu, nhập tần suất, thời lượng, thiết bị và giới hạn bằng API clarify như biểu mẫu ứng dụng, trả lời dị ứng, tạo mẫu và áp dụng lịch. Khâu ghi lịch được tuần tự hóa trong một tiến trình. Tài khoản thử nghiệm dùng chung, đối chiếu ngay sau mỗi lần áp dụng. Kết quả không chứng minh 100 lịch cùng tồn tại sau thử nghiệm.

Chỉ tính verified nếu đúng mục tiêu, số buổi, thời lượng 80–100%, lưu thành công, đúng mẫu đang áp dụng, đúng ngày bắt đầu, đọc lại khớp mã biến thể, giờ, số hiệp, số lần, nghỉ, tên và giờ 3 bữa mỗi ngày. ASK_WORKOUT không đạt. Không chấm độ chính xác dinh dưỡng.

| Lượt | Đạt | Dừng ở Worker | Lệch khi đọc lại | Trung vị | P95 |
|---|---:|---:|---:|---:|---:|
| first | 43/100 | 2 | 55 | 26,29 s | 37,64 s |
| fixed | 98/100 | 2 | 0 | 25,85 s | 35,61 s |
| release, kiểm thử lại riêng | 4/4 | 0 | 0 | 28,70 s | 32,98 s |

- Lượt đầu có bữa sáng gợi ý 07:00 trùng giờ tập. Planner lịch dời sang 07:30 khi áp dụng. V24 dành toàn bộ khoảng tập ước tính trước khi xếp giờ gợi ý lúc ghép thực đơn, giữ giờ người dùng xác nhận. Không nới điều kiện so khớp.
- Ca 59 và 60 bị chặn lúc đầu. Ở lượt fixed, ca 9 không đạt tải phục hồi và ca 83 không đạt điều kiện chọn bài. Lần sửa tiếp theo giới hạn lựa chọn trong schema khi sửa ngày phục hồi, tách schema từng ngày, lọc biến thể trùng tên. Checker vẫn kiểm tra lại. Chạy lại riêng bốn ID 9, 59, 60, 83 thành công, không gộp vào tỷ lệ 98/100.
- Dữ liệu tổng hợp trong summary.json, chi tiết trong inputs.json, first.jsonl, fixed.jsonl và release.jsonl. Điểm Planner cũ không đo cùng tiêu chí.

## Expo Go Android

Ứng dụng QA ExpoEight.js chạy trong Expo Go trên emulator-5580, gọi API ứng dụng và các API workflow. Dùng bản sao ba buổi cũ trên tài khoản thử nghiệm. Ánh xạ lại mã bài theo tên biến thể trong thư viện thử nghiệm. Không ghi vào bản nháp gốc. Chế độ REPLACE_ALL đã xác nhận thay lịch trong phạm vi thử nghiệm, không kiểm chứng giữ cả hai buổi sau khi áp dụng.

Lượt đầu gặp PostgreSQL deadlock khi cùng tài khoản vừa lưu mẫu vừa áp dụng lịch. Log ghi nhận giao dịch chờ khóa wf-src và giao dịch còn lại chờ hàng student_profiles. Đã đồng bộ thứ tự khóa khi lưu mẫu với khi áp dụng. Lượt tách riêng thành công. Chưa có kiểm thử tải tái tạo chính xác thứ tự hai giao dịch ban đầu.

Một lần khác model chọn 07:00, trùng giờ thật. Checker từ chối, nhưng câu trả lời về dị ứng lại khiến hệ thống tạo lại giáo án. Đã chặn việc dùng riêng thông tin ăn uống để tạo lại lịch khi đang vướng xung đột. Nếu chưa có giờ người dùng yêu cầu, hệ thống tính giờ gợi ý từ giờ cũ và số phút yêu cầu, chỉ đưa vào đầu vào sinh giáo án. Không ghi thành sở thích cá nhân. Khi chưa biết giờ kết thúc buổi cũ, kiểm tra chỉ chứng minh được chiều buổi mới kết thúc trước buổi cũ.

### Lần kiểm tra cuối

Tệp v24-eight-final.json ghi các lượt chat từ “hi” tới “Không dị ứng thực phẩm”, gồm ba yêu cầu bổ sung thực đơn và kiểm tra giờ. Phản hồi được cắt còn 250 ký tự trong trace Android. Revision 6 giữ nguyên qua ba lượt này. Revision 7 có thực đơn. Cả tám ngày đều có 6 bài và 3 bữa sau khi áp dụng. Ba buổi cũ bắt đầu 07:00. Giờ mới theo ngày 25, 27, 29/12/2026 lần lượt là 06:00–06:51, 06:00–06:50 và 06:00–06:51. Nội dung do model sinh lại có thể khác bản gốc. Thông tin giờ dựa trên lần kiểm tra bản nháp. Câu báo giờ hiện lặp cả khi người dùng nhắc thêm thực đơn. Dinh dưỡng chưa được xác minh đầy đủ.

### Kiểm tra bổ sung sau khi điều chỉnh giờ

- releasecheck.jsonl chạy lại bốn ca trên bản có thay đổi giờ. ID 9, 59, 60 đạt. ID 83 đã qua Workout Worker, sau đó dừng ở Meal Worker với WF_PROVIDER_INVALID_OUTPUT. Nhãn ASK_ALLERGY trong tệp lấy từ bản nháp còn giữ. Log Java ghi RETRY ở revision 6 và phản hồi provider không hợp lệ. Không suy luận chính xác món sai từ log này.
- Trong chính hội thoại ID 83, “Thử lại” giữ nguyên giáo án nhưng hệ thống hỏi lại dị ứng. Trả lời lại “Không dị ứng thực phẩm” thì tạo được thực đơn và đọc lại đúng 5 buổi, 21 bữa. Xem retry83.json và retry83-confirmed.json. Không tính ca này vào lượt đạt ban đầu.
- Bản sửa cuối lưu lại các trường ăn uống đã được phân tích trong cùng bản nháp khi provider trả WF_PROVIDER_INVALID_OUTPUT. Không mặc định người dùng không dị ứng. Kiểm thử riêng hàm xử lý trạng thái, chưa ép tái hiện lỗi ngẫu nhiên của provider trên Android sau sửa.
- saved-revisions.json đối chiếu ID mẫu với lịch sử revision PostgreSQL. Có 98 lần ghi ở mỗi lượt đầy đủ. Chỉ 43 lượt đầu khớp khi đọc lại, do đó số lần ghi không phải điểm thành công.
- Sau lượt fixed chỉ kiểm tra có mục tiêu, chưa đo lại đủ 100 lần trên mã cuối. Chưa triển khai vào máy chủ chính.
