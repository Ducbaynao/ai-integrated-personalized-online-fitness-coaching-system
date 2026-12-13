# Hai POST · IB01 Recovery

|Chỉ số|Count|Generation|
|---|---:|---:|
|HTTP|200|200|
|Duration từ trace|2.000 ms|3.656 ms|
|Input|805 ước tính|805 xác minh|
|Output|—|329|
|Tổng usage generation|—|1.134|

Tổng thời gian hai bước 5,656 giây, gồm xử lý và ghi checkpoint. Ledger ghi count 1.969 ms ở phạm vi đo hẹp hơn, không có ms commit generation. Không suy ra latency thuần mạng. Không cộng thêm 805 count vào 1.134.

Usage observed và verified. [Đơn giá](../budget-and-request-limits.md) cho cận trên 805 × 125 + 329 × 500 = 265.125 nano-USD = 0,000265125 USD. Nếu toàn bộ input ở giá thường 0,10 USD/triệu thì 0,000245 USD. Trace không lưu phân bổ cache, chưa có hóa đơn. Count miễn phí.

Dự phòng mới 0,003248 USD, trần 0,0033 USD. Phiên cũ chưa rõ usage, giữ nguyên 0,003248 USD. Tổng dự phòng hai phiên 0,006496 USD, không cộng thêm chi phí ước tính vào con số này. Không có generation mới thiếu usage.
