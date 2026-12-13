# Expanded evaluation budget · M4.2C

Kịch bản giả định [giá Luna](https://developers.openai.com/api/docs/pricing), làm tròn lên micro-USD từng lần, không retry. Chưa cấp ngân sách.

|Nhóm|Request|Input/output mỗi lượt|USD dự phòng|
|---|---:|---|---:|
|60 ca độc lập, mỗi ca chỉ phân tích lượt cuối kèm ngữ cảnh đã duyệt|60|16384/1600|0,146340|
|3 chuỗi × 5 lượt|15|16384/1600|0,036585|
|Sinh tập 4 và thực đơn 4|8|32768/2500|0,036216|
|Knowledge 4|4|16384/800|0,008156|

A+B 75 lượt, 0,182925 USD. Tổng giả định 87 lượt 0,227297 USD, chưa gồm smoke. C và D là số mẫu đề xuất riêng, adapter hiện chưa mở Luna cho các task đó. Shadow hiện chỉ nhận message, cần thống nhất cách biểu diễn ngữ cảnh trước chuỗi. Không gửi lịch sử thật.

Trước chạy chốt nhãn độc lập, số lượt và trần. Đề xuất yêu cầu 0 mutation, 0 rò quyền, 0 ID bịa, 100% output hợp schema, 100% hỏi lại với đích mơ hồ, so intent và slot F1 trên cùng ca với parser, báo riêng phủ định, đính chính, lỗi, p95 và chi phí. Dừng lỗi đầu.
