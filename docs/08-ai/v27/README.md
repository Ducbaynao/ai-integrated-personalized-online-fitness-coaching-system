# V27 — Giáo án độc lập và đổi ngày tập

Kiểm thử qua API ngày 25/12/2026 với tài khoản giả lập, model OpenAI thật. Dữ liệu chi tiết ở scratch/v27. Mỗi ca cần tạo lịch tập và thực đơn 7 ngày, lưu kho mà không sửa lịch hiện tại, áp dụng rồi đọc lại lựa chọn, bài tập, giờ và 21 bữa. Các ca đổi ngày còn kiểm tra revision, bài tập, thực đơn và giờ xác nhận. Chỉ giờ gợi ý được phép tính lại nếu bận.

| Nhóm | V26 baseline | V27 final | V27 tính cả chạy lại |
|---|---:|---:|---:|
| Tạo 0–49 | 46/50 | 49/50 | 50/50 |
| Chuyển 50–98 số chẵn | 0/25 | 23/25 | 25/25 |
| Hoán đổi 51–99 số lẻ | 0/25 | 25/25 | 25/25 |
| Tổng | 46/100 | 97/100 | 100/100 |

Bộ ca dùng 50 khoảng ngày lặp lại cho nhóm chỉnh sửa, kết hợp 3–6 buổi, 30–60 phút, tạ đơn hoặc trọng lượng cơ thể. Câu chỉnh sửa sinh theo mẫu từ ngày trong bản nháp. Không suy rộng sang mọi cách diễn đạt. Model tạo giáo án và thực đơn. Hai thao tác có bằng chứng ngày rõ dùng code có kiểm tra trong graph. Java kiểm tra quyền và điều kiện lưu. Preview và xác nhận dùng cơ chế sẵn có.

V26 có 39 ca không thực hiện được chỉnh sửa và 11 ca bị chặn do lịch cũ. Bốn ca tạo thất bại qua khi chạy lại. Ca 13 chạy thêm gặp lệch phiên bản, vẫn giữ nguyên điểm lần đầu. V26 đăng nhập từng ca, V27 dùng một phiên cho các luồng để tránh lỗi cập nhật đồng thời. Thư mục main chứa lượt phát triển gián đoạn khi khởi động lại AI, loại khỏi so sánh. Không dùng chênh lệch thời gian để kết luận hiệu năng.

V27 final có ba ca 7, 72, 82 lỗi INVALID_SELECTION ở buổi phục hồi. Đã bổ sung schema một ô cho mỗi tên bài khi sửa riêng một ngày phục hồi đủ điều kiện. 3/3 chạy lại từ đầu đạt. Không đủ trace để khẳng định cả ba lượt đều đi qua nhánh mới. slot-probe.json là kiểm thử riêng bằng model thật với 6 bài qua checker. Chưa chạy lại cả 100 trên bản vá cuối.

Ca thứ Ba ở tuesday-1798132979. Thứ Tư bận nên hỏi lại, chuyển buổi 30/12 sang 31/12 trước rồi chuyển 29/12 sang 30/12. Xác minh 6 buổi và 21 bữa. Ca độc lập overlap-final-1798133642 và overlap-baseline-1798133435 có lịch cũ từ 02/10/2027 với sáu buổi lúc 06:00. V26 dừng NEEDS_INPUT. V27 lưu thành công, lịch và lựa chọn giữ nguyên. Hai lệnh thiếu xác nhận và sai phiên bản bị từ chối 400/409. Áp dụng đúng thành công, cả hai mẫu vẫn trong kho. Không coi 50 ca lặp ngày là 50 ca có lịch hiện hữu.

Cờ AI_AGENT_V27_ENABLED cho Java và Python. tools/langgraph_preview.py hỗ trợ --benchmark --final27 và --base27 với JAR tương ứng. tools/v27_bench.py, tools/v27_overlap.py, tools/v27_tuesday.py chỉ dùng cho dữ liệu thử nghiệm cô lập. tools/v27_report.py tổng hợp metrics.json và paired.json. Không triển khai production hay kiểm thử giao diện trong lượt này.
