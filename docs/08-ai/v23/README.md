# V23 · Đánh giá lịch tập

Bộ 100 tình huống tổng hợp gồm 10 nhóm, mỗi nhóm 10 biến thể về ngày, cách viết hoặc trạng thái lịch. Có 3 tin nhắn lịch sử dựng sẵn, chấm một quyết định cuối của graph. Bộ đề đã dùng để sửa lỗi, chưa phải tập kiểm định độc lập. Cả hai bản dùng gpt-4o-mini-2024-07-18. Đọc cases.csv để đối chiếu từng ca và summary.json để xem các vòng chạy riêng.

| Chỉ số | V22.1 control | V23 complete |
|---|---:|---:|
| Đúng theo tiêu chí |44|100|
| EDIT không khớp đáp án |25|0|
| Lỗi truyền tải |4|0|
| Số lượt gọi gồm thử lại |101|93|
| Token ghi nhận |184883|201581|
| P50 / P95 giây |3.70 / 6.09|2.91 / 4.72|

Hai bản đều xử lý cục bộ 10 câu phủ định. Đã gọi model riêng cho 10 câu này ở probe221 và probeSafe, kết quả không cộng vào điểm graph. Bốn ca lỗi truyền tải của control chạy lại được 1/4, giữ nguyên số liệu gốc. Các lượt đầu baseline và v23 dùng 10 câu đổi giờ mơ hồ nên không dùng để so sánh cuối. Các vòng cùng bộ đề đạt 96, 98, 100. Không gộp kết quả chạy lại. Thời gian và token phụ thuộc mạng, số lần thử và số response nhận được. Không đo hóa đơn.

Mỗi JSON trong scratch/v23/control và scratch/v23/complete gồm q, expected, decision, usage, seconds và events. Các sự kiện request và response chứa body OpenAI, không lưu header. Các bước cục bộ không có response. Đo trong runner tools/v23_replay.py, không bật lưu hội thoại người thật. Bộ chấm kiểm tra thao tác, ngày, giờ cho EDIT, thứ cần tránh cho RESCHEDULE, giữ nguyên cho phủ định và SHOW cho xem nháp. Không chấm toàn bộ thuộc tính thừa hay độ tự nhiên của câu trả lời.

Expo Go Android dùng entry thử nghiệm ExpoV20.js và tài khoản tổng hợp. Kết quả cuối trong scratch/v23/android/v23-c/v23-c.jsonl. Tạo giáo án tăng cơ 4 buổi 60 phút và thực đơn 7 ngày, nghỉ thứ Hai 09/04/2029, kiểm tra các ngày khác, lưu và áp dụng, đọc lại 3 buổi và 21 bữa. Trace Android ghi các bước API và kết quả, không thu toàn bộ request thô của worker. Chưa kiểm tra thao tác chạm giao diện chính, tải ảnh hay điện thoại vật lý.

Dùng tools/v23_report.py để tổng hợp từ trace. Không ghi đè trace khi chạy lại. Tệp thô ở scratch/v23 được loại khỏi Git.
