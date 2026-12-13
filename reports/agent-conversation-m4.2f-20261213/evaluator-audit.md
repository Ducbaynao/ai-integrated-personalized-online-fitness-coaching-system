# Hai phép đo trên 12 ca đủ context

[Điểm gốc, bảng common](../agent-conversation-m4.2e-v41-live-20261213/strategy-comparison.md). Không sửa evaluator, sidecar hoặc nhãn. Tất cả A/B/E2.1 đều 0 exact theo tiêu chí cũ.

|Nhánh|Intent|Domain lịch sử|Scope|P/R/F1 lịch sử|
|---|---|---|---|---|
|A|3/11|7/10|2/12|80,0 / 18,2 / 29,6%|
|B|5/11|8/10|1/12|36,8 / 63,6 / 46,7%|
|E2.1|4/11|7/10|2/12|71,4 / 45,5 / 55,6%|

[Đối chứng](offline-replay-results.md) dùng cùng sidecar, so chính xác chuỗi intent, domain, scope cuối và đếm nhãn khớp phân biệt. Không đổi KNOWLEDGE thành MEALS. Vì vậy B giảm 1 domain ở QA10 chỉ do cách chấm. Không so trực tiếp các nhãn component WORKOUT/MEALS với scope cục bộ. Bốn ca review thủ công SESSION hoặc DISH cho A/B/E2.1 mỗi nhánh 1/4, QA 4/4. Giữ cột scope lịch sử QA 2/12. Đây là đề nghị review riêng.

Cùng cách đếm nhãn khớp, QA tăng 17 so với A và 11 so với E2.1. Thay đổi đến từ luật mới trên dữ liệu đã xem. QA 10/11 intent, 9/10 domain. QA04 là thông báo thay vì lệnh UPDATE. QA10 KNOWLEDGE. QA01 thiếu HOME vì chưa có bằng chứng nơi tập. Cần review ba nhãn này. QA17 không tự đổi 1t thành 7 ngày.

Đối chứng slot dùng tập đóng 22 sự kiện. Với QA có 21 đúng, 1 thiếu, không có giá trị đối lập trong 21 trường đã xuất đúng loại. P 21/21, R 21/22, F1 42/43. Không tính thông tin bổ sung ngoài nhãn như món đậu, ngày nghỉ, hai tháng hay phần cần giữ là TP hoặc FP. Đây là precision giới hạn theo loại có nhãn. A/B/E2.1 chỉ còn matchedLabels và một số tên, không thể xác nhận lại từng giá trị sai, P/F1 đối chứng NOT REPLAYABLE. Không dùng P/F1 khác mẫu để xếp hạng.

Lỗi thiếu bằng chứng khác với bị validator loại. Ví dụ QA02 evidence cho return bị loại, chưa chứng minh model bỏ qua. QA40 “2 tuần” → 14 là quy tắc. QA18 “6h” → 06:00 là chuẩn hóa. UNKNOWN, lỗi validator, thiếu ID và hỏi tùy chọn không tự động tính thêm FP. Không chấm cờ thay kết quả. test_outcomes kiểm 5/5 phủ định và 3/3 đính chính dương bằng cả giá trị giữ và giá trị bác. Chưa đo specificity. QA hỏi 11/11 đúng precision và recall theo cờ, chưa chấm chất lượng câu chữ. Câu hỏi có thể thừa được liệt kê trong [chính sách](clarification-policy.md).
