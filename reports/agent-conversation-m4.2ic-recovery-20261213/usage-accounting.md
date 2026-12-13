# Usage độc lập

HTTP thành công không chứng minh usage hay ngữ nghĩa hợp lệ. Count là FREE, usage NOT_APPLICABLE. Với generation, UNAVAILABLE là chưa có dữ liệu, OBSERVED là đã thấy các số nhưng chưa qua kiểm model và tier, INCONSISTENT là dữ liệu sai, VERIFIED là số nguyên dương đúng tổng, đúng count và trong giới hạn với model cùng tier cho phép. billing UNKNOWN khi không đủ bằng chứng. Không hoàn reservation tự động.

Lưu usage trước PRE_DECODE, trước kiểm output, structured và semantic. Khi lỗi sau bước này, journal seal đánh dấu failed_verified, không trả kết quả dùng được. Trường hợp commit SQLite thất bại, tệp trace riêng giữ bằng chứng. Crash trước khi có checkpoint vẫn có thể để lại unknown_usage. Không coi tất cả lỗi là mất phí hoặc miễn phí.

Ví dụ giả lập 805 input, 100 output, tổng 905. Cận trên là 805 × 125 + 100 × 500 = 150.625 nano-USD, tương đương 0,000150625 USD, kể cả khi bị từ chối do sai scope. Đây là trần theo usage, chưa đối chiếu hóa đơn hay cache. Nếu count 805 và usage 806, lưu cả hai, delta +1, dừng INPUT_COUNT_MISMATCH, giữ đủ 0,003248 USD. Không suy đoán tokenizer hoặc phụ phí.
