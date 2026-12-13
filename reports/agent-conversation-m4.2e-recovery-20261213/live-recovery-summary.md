# M4.2E Recovery · B controlled · CV-13 IN_REVIEW

Phiên dừng tại QA18 theo ngưỡng ba lỗi contract. 5/20 lượt sinh, 2 hợp lệ kỹ thuật, 2 SEMANTIC_FAIL, 3 CONTRACT_FAIL, 0 SCHEMA_FAIL, 0 PASS và 15 chưa gửi. 4 ca thiếu context QA28, QA31, QA32, QA45 đều chưa gửi. Không dùng response loại bỏ cho bất kỳ chiến lược nào. [Chi tiết](live-case-matrix.md) · [Replay và diagnostic](sealed-report.json). Trường NOT_RUN trong evaluator nghĩa là không có projection được dùng, phải đối chiếu diagnostic để tách lỗi với ca chưa gửi.

## Metrics trên các dự đoán chấm được

|Lane|Kích hoạt dự kiến /20|Tránh gọi|Chấm được /16|Intent|Domain|Scope|Phủ định|Đính chính|Hỏi|Thứ|Tuần|Bận/rảnh|Precision|Recall|F1|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|A|0|20|16|5/14|7/12|4/16|14/16|15/16|7/16|1/4|1/1|1/2|66.7%|19.0%|29.6%|
|B|20|0|2|2/2|1/2|1/2|2/2|2/2|2/2|N/A|1/1|N/A|50.0%|25.0%|33.3%|
|C|11|9|7|4/7|4/6|1/7|5/7|7/7|3/7|1/2|1/1|1/1|75.0%|27.3%|40.0%|
|D|0|20|16|5/14|7/12|4/16|14/16|15/16|10/16|3/4|1/1|1/2|57.1%|19.0%|28.6%|
|E|11|9|8|4/7|3/5|4/8|7/8|8/8|7/8|4/4|1/1|2/2|66.7%|66.7%|66.7%|

Mẫu số khác nhau nên không xếp hạng theo F1. C chỉ cần B ở QA01 và QA04 trong năm ca, cả hai bị loại. E cần B ở QA02 và QA01, chỉ QA02 có thể dùng. D không gọi. B đúng 2/2 intent trên phản hồi hợp lệ, 2/4 intent có nhãn trong 5 ca đã gửi nếu tính cả lỗi kỹ thuật là không đạt. Không suy điểm 16 ca từ hai phản hồi.

Trên hai cặp A/B hợp lệ, 0 trường hợp A sai B đạt toàn bộ, 0 chiều ngược lại. QA02 B sửa intent, scope, hỏi lại, nhưng không thêm slot đúng theo scorer. QA10 cả hai đúng READ. Không có bằng chứng rõ ràng model tự ra lệnh ngoài ý muốn ở hai kết quả hợp lệ. Ba lượt bị loại không đủ dữ liệu suy luận việc model bịa hành động. Trên 8 cặp A/E đủ chấm, 0 ca chuyển FAIL thành PASS hoặc ngược lại. Đây là pilot đã dùng phát triển. Tất cả response hợp lệ đều chưa đạt toàn bộ tiêu chí.

## Phân tích lỗi

- QA02 lịch sử vẫn validation FAIL không rõ trường. Lượt mới CREATE/WORKOUT/WORKOUT, relativeStart tuần tới và goal vận động nhẹ. Không được kết luận model bỏ qua chữ nhẹ. Schema thiếu intensity và returnToTraining. QA10 không có slot chủ đề maintenance và quy đổi NUTRITION sang MEALS có thể phạt câu trả lời kiến thức hợp lý.
- QA01 không nêu thứ cụ thể. Ba mục availability, mục đầu sai weekday. Không có ngày chính xác hay raw evidence để quy lỗi sâu hơn.
- QA04 availability[0].status không khớp. Validator chưa nhận tăng ca là bận. Không biết chính xác status bị loại. E dùng rule offline, không dùng B.
- QA18 slots[0].value là sessionOrdinal không đạt. indexed yêu cầu từ thu sau buoi, câu chỉ có buoi 2. Không có bằng chứng giá trị model trả là 2. E đúng cả giờ và ordinal, nhưng hỏi thêm do chưa có đích.
- QA20 và QA40 chỉ có phân tích offline. E giữ thứ năm sau đính chính và giữ 14 ngày khi hỏi lại lịch nghỉ. Chủ nhật bận bị scorer quy ra slot thừa. Chưa có bằng chứng Luna trên hai ca này.

## Hiệu năng và chi phí

|Ca|Count ms|Sinh ms|Tổng ms|Input|Output|USD usage|
|---|---:|---:|---:|---:|---:|---:|
|QA02|1281|2594|3875|1164|171|0.0002019|
|QA10|250|921|1171|1158|70|0.0001508|
|QA01|281|1609|1890|1162|226|0.0002292|
|QA04|203|1140|1343|1159|101|0.0001664|
|QA18|250|1312|1562|1157|169|0.0002002|

Trung bình/P50/P95 nearest rank, 5 mẫu. Count 453/250/1281 ms. Sinh 1515,2/1312/2594 ms. Tổng HTTP 1968,2/1562/3875 ms. P95 trùng cực đại. 5800 + 737 = 6537 token. Usage Standard 0,0009485 USD, trung bình 0,0001897 USD/ca gửi. Dự phòng 0,014195 USD. Gồm phiên cũ có 12 outbound, 6964 + 954 = 7918 token, 0,0011734 USD theo usage và dự phòng 0,017034 USD. Không đối chiếu hóa đơn.

E trên năm ca dùng hai cặp đã có, chi phí giả định 0,0004311 USD gồm cả QA01 bị loại. Trên 20 ca 11 trigger, 22 HTTP giả định, trần dự phòng 0,031229 USD. Nếu lấy trung bình năm ca nhân 11 thì 0,0020867 USD, ước lượng sơ bộ có sai lệch chọn mẫu. Không có outbound phân tích thêm.

## Quyết định

Giữ E ở QA offline. Ưu tiên cải thiện validator cho ca không nêu thứ, trạng thái bận, ordinal viết tắt, cùng nhãn về mục tiêu, cường độ và kiến thức trước khi đánh giá tiếp. Test riêng câu phủ định, thiếu context, bên ngoài lịch, và kiểm quyền với dữ liệu giả. Chưa đủ bằng chứng cho LLM-first, mở rộng CREATE/UPDATE sang WORKOUT, MEALS, BOTH hay 40 ca tiếp theo hoặc thiết bị. Không đổi production. Mọi phiên mới cần phê duyệt riêng.

SHA256 ledger mới 1655c7471fc2e6f2d71447a5b436ae73a19e583864889168ff831e19f65a06cd
