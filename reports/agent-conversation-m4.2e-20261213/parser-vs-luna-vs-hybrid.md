# So sánh offline · LIVE NOT RUN

|Thước đo|A parser|D Hybrid|
|---|---:|---:|
|Intent|5/14|5/14|
|Domain quy đổi|7/12|7/12|
|Scope quy đổi|4/16|4/16|
|Negation|14/16|14/16|
|Correction|15/16|15/16|
|Clarification|7/16|10/16|
|Weekday|1/4|3/4|
|Relative week|1/1|1/1|
|Availability|1/2|1/2|
|Precision slot|4/6|4/7|
|Recall slot|4/21|4/21|
|F1|29,63%|28,57%|

16/16 cùng FAIL theo tiêu chí tổng hợp nghiêm ngặt. 0 đạt cả hai, 0 sửa thành PASS, 0 làm mất PASS. Bốn ca thiếu context có kết quả quan sát riêng. 0/20 trigger, 20/20 tránh gọi nếu chỉ dùng D. Không đánh đồng với kết quả trên Agent đầy đủ. B chưa chạy. C giữ A ở 9 ca, gồm 2 ca thiếu context, cần B cho 11 ca UNKNOWN. Không dùng mock để lấp dữ liệu.

Xem [từng ca](live-evaluation-results.json) và [quy ước](evaluation-selection.md). Các nhãn ý nghĩa như maintenance, return, light không phải lúc nào cũng có slot tương ứng trong contract, nên recall bao gồm giới hạn biểu diễn.
