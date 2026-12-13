# Phân loại theo bằng chứng

IB01 đếm thành công. Không có generation đủ điều kiện phân tích. app/qa/dispatch_ic.py ghi in_flight trước khi gửi rồi chỉ ghi completed sau decode, kiểm hạn và commit. Khi seal, in_flight đổi thành unknown_usage. runner_ic.py gộp nhiều loại ngoại lệ vào thông báo dừng. Ledger không lưu mã lỗi, status HTTP, thời điểm lỗi hoặc usage chưa qua validator. Không thể phân biệt lỗi trước dispatch, mạng, HTTP, model, envelope, usage, an toàn, timeout hoặc ghi ledger. Không gán lỗi này cho model hay key.

|Lớp|Kết luận|
|---|---|
|Model, prompt, context gửi đi|UNKNOWN|
|Schema provider, decoder, validator|UNKNOWN cho IB01. Count thành công không xác nhận generation.|
|Normalization, evaluator|Exporter A/C dùng action cho operation, scope cho target type. preferredWeekdays không tương đương source/destination. Nhãn cần ordinal nhưng DTO hạn chế.|
|Routing|C không gọi semantic cả 20, bao gồm 15 nhãn yêu cầu.|
|Merge|Không có B/D để đo mất dữ kiện.|
|Dialogue policy|C bỏ hỏi IB09, IB17 và hỏi thừa IB11, IB13, IB14 theo nhãn.|
|Rendering, expected label|Không có lượt render hoàn chỉnh. Nhãn giữ nguyên, cần người rà soát các cách diễn đạt tương đương.|

Đề xuất sau phê duyệt riêng lưu stage, mã lỗi phân loại, HTTP status, duration và usage đã xác minh tách khỏi semantic, không lưu header, key, nội dung tự do hoặc suy luận. Giữ nguyên phiên hiện tại.

