# IB01 Recovery 2 • 13/12/2026 • PARTIAL

CV-13 IN_REVIEW. Session cv13-m42ic-recovery2-ib01 đã SEALED, STOP_PARTIAL. Chỉ đánh giá semantic live. Spring replay offline riêng. Không có lượt IB02, retry hay mutation nghiệp vụ.

|Tầng|Bằng chứng|
|---|---|
|Transport và HTTP|SUCCESS, hai POST đều 200|
|Provider|completed, gpt-6-luna, default (Standard)|
|Usage|VERIFIED, 805 + 275 = 1.080, delta 0|
|Decoder và schema|OK, OK|
|Normalization|3 NORMALIZED, 1 UNSUPPORTED|
|Validation|3 ACCEPTED, window FIELD_REJECTED|
|Result2|CREATE, WORKOUT, CREATE, PLAN, conflicts window, missing validation, clarify true|
|Ngữ nghĩa|Đúng hướng tạo mới, mục tiêu, địa điểm, tần suất. Thiếu biểu diễn days. Không xác định được nghĩa gốc của window|
|Hybrid offline|Giữ GAIN, HOME, 3. Không lấy lại 35 ngày từ parser|
|Clarification|CONFLICT, hỏi chưa cụ thể|
|Quyền thực thi|executable=false, không chọn target, không tạo đề xuất thực thi|

Pin runner b792d1777aea2d134e716325b5f1e8ca4e1cbc39f084ed21d2243e37f3286e53

Pin manifest 4a9e42185a33f5e6fb78c0c98e6eb4f88cb4f8217465a2552ef5b5c626b082bc

Preflight offline đạt. Giữ nguyên snapshot, prompt, schema và digest cặp request. Không suy rộng một lượt cho chất lượng model. Xem [so sánh](parser-vs-luna.md), [chi phí](cost-and-latency.md) và [bàn giao](next-implementation-handoff.md).
