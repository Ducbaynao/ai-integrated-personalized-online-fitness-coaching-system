# M4.2E · CV-13 IN_REVIEW · B CONTROLLED · 13/12/2026

Ledger đã khóa sau ba CONTRACT_FAIL liên tiếp, SHA256 9e858faa8ff0a1ec5ac42bf9fc82f68419938a7b65ebf1ccbe82fdbc2d975b0f. [Từng ca](live-cases.md) · [Hai mapping và mẫu số chung](live-metrics.md) · [Replay](sealed-v4.json). Báo cáo này cập nhật trạng thái sau preflight, không thay bằng chứng cũ.

|Ca|Mã|Count ms|Sinh ms|Input|Output|USD theo usage|
|---|---|---|---|---|---|---|
|QA02|NORMALIZATION_relativeStart|1375|1641|1372|165|0.0002197|
|QA10|CONCEPT|266|1094|1366|103|0.0001881|
|QA01|UNSUPPORTED_workoutLocation|281|1625|1370|269|0.0002715|

Ba cặp đúng model, completed, HTTP 200. Input 4108, output 537, tổng 4645 token. Usage Standard 0,0006793 USD, chưa đối chiếu hóa đơn. Dự phòng 0,008517 USD, cộng dồn 0,025551 USD và 18 outbound. Không dùng lại quota. Trung bình/P50/P95 count 640,67/281/1375 ms, sinh 1453,33/1625/1641 ms, cặp 2094/1906/3016 ms. P95 nearest rank bằng cực đại trên ba mẫu.

## Mô phỏng trên đúng ba lượt đã gửi

|Lane|Cặp cần dùng|USD|TB ms/cặp|TB ms/tin gồm lượt không gọi|
|---|---|---|---|---|
|A|0|0.0|—|0.0|
|B|3|0.0006793|2094.0|2094.0|
|C|1|0.0002715|1906.0|635.33|
|D|0|0.0|—|0.0|
|E|2|0.0004912|2461.0|1640.67|
|E2|2|0.0004596|1633.0|1088.67|

Đây là chi phí giả định dùng cùng adapter hai request, không có phản hồi nào được phép hợp nhất. E2 cần QA10 và QA01, độ trễ riêng phần sinh trung bình 1359,5 ms. Nếu 9 cặp có cùng mức trung bình hai cặp này thì khoảng 0,0020682 USD, trần dự phòng 0,025551 USD. Chưa đo 7 cặp còn lại. Không phải độ trễ ứng dụng.

## Điều tra

- QA02 kiểm tra relativeStart theo chính evidence không tìm được cặp khóa/giá trị chuẩn. Không biết giá trị, đoạn trích hay trạng thái LIGHT và returnToTraining đã gửi. Parser hiểu tuần tới nhưng chọn UPDATE, E2 hỏi vì thiếu đích. Có nguy cơ bỏ qua cơ hội phân loại lại CREATE.
- QA10 kiểm tra sau vòng attributes cho thấy có knowledgeConcept nhưng thiếu topic NUTRITION phù hợp. Không xác định được concept cụ thể. Parser đúng READ nhưng gán WORKOUT. Không qua được bước mapping.
- QA01 workoutLocation không trích khớp và không thể xác nhận bằng chuẩn hóa cục bộ. Validation dừng trước availability nên không thể xác nhận tần suất hay weekday. V3 thất bại ở weekday, đổi mã lỗi không chứng minh đã sửa.
- QA04, QA18 chưa gửi. E2 đề nghị semantic cho tăng ca, hỏi lại cho QA18 nhưng chỉ giữ 06:00, thiếu session2. QA20 parser giữ cả ngày bị phủ định, E2 muốn gọi. QA40 E2 giữ 14 ngày và hỏi lại. Không có kết quả Luna cho bốn câu này.
- 5 pilot gồm 3 lỗi và 2 chưa gửi, 15 mới đều chưa gửi. Không đủ cặp cho B so với A hoặc sáu lane. Không được tính lỗi validator là Luna hiểu sai. A và E2 cùng 9 ca đủ context, 0 cải thiện và 0 regression toàn ca. Hỏi đúng tăng 3/9 lên 9/9. Cả chín nhãn V4 đều yêu cầu hỏi, chưa thể đo xu hướng hỏi thừa. A có cờ unsafe_proposal ở QA02, QA18, QA28, QA40, QA39, QA53, chỉ là cảnh báo, không phát sinh mutation.
- Chưa đủ bằng chứng cho E2 trên Backend QA hoặc điện thoại, LLM-first hay mở ASSIST sang MEALS/BOTH. Ưu tiên diagnostic an toàn theo trường, phân biệt thiếu topic với sai topic, thống nhất chuẩn hóa thời gian và địa điểm, test mệnh đề phủ định, tránh để UPDATE giả chặn phân tích ngữ nghĩa khi không có đích. Giữ guard quyền, xác nhận và revision. Chưa áp dụng thay đổi nào.
