# CV-13 • Ngân sách đánh giá mở rộng chưa phê duyệt

Dùng giả định [giá và quota M4.2C](budget-and-request-limits.md) cho gpt-6-luna, 16.384 input, 1.600 output, không retry. Một lượt đếm miễn phí vẫn là một HTTP request. Làm tròn dự phòng lên 2.439 micro-USD mỗi lượt sinh. Chưa chạy.

|Phạm vi|Count|Sinh|HTTP|Trần phí API dự phòng (USD)|
|---|---:|---:|---:|---:|
|60 ca độc lập|60|60|120|0,146340|
|3 chuỗi × 5 lượt|15|15|30|0,036585|
|Tổng bổ sung|75|75|150|0,182925|

Đây là dự toán riêng, không sử dụng phần dư của smoke. Chưa bao gồm generator, knowledge hoặc lượt thay thế. Trước khi xin duyệt cần chốt nhãn chưa rõ, quy ước ngữ cảnh chuỗi và kiểm lại giá. Đo intent, domain, slot, phủ định, sửa sai, hỏi lại, lỗi schema, p95 và chi phí theo cùng ca. Bất kỳ mutation, ID bịa hoặc sử dụng sai phạm vi nào đều cần điều tra trước tích hợp.
