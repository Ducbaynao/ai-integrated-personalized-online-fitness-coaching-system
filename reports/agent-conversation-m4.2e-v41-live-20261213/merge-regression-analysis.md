# E2.1 · 12 ca chung

Theo exact match, A sai B đúng J sửa 0, A đúng B sai J giữ 0, A đúng J làm sai 0, A và B đều không đạt 12. J là E2.1. Không có ca A đạt tuyệt đối để ước lượng rủi ro hồi quy. Exact yêu cầu cả contract và nhãn nên chỉ số này không mô tả hết phần hiểu đúng.

|So với A|Ca|Nội dung|
|---|---|---|
|Thêm slot đúng|QA02, QA10, QA01, QA04, QA38|light, maintenance, ba dấu hiệu rảnh, Wednesday, return. Tổng 7|
|Mất slot từng khớp|QA20|Thursday. A cũng nhận Tuesday thừa. J loại cả hai preferredWeekdays nhưng vẫn giữ cả hai weekday ở cửa sổ UNKNOWN|
|A có, B không khớp, J giữ được|Không có|Chỉ QA20 có slot A đúng mà B thiếu|
|Lỡ dữ kiện B đúng do không gọi|QA18, QA21, QA39|4 slot. Thiếu đích không đồng nghĩa thiếu nội dung chỉnh sửa|
|Gọi nhưng không thêm slot đúng|QA17, QA20|2/7, chưa đủ kết luận gọi thừa|
|Xung đột intent|QA02, QA38|Dùng cờ hỏi thay vì thực thi|
|Hỏi thừa|QA10|B không hỏi, J hỏi vì validator yêu cầu làm rõ sau lỗi explicitAction|
|Bỏ hỏi|J 0, B 1, A 7|B bỏ hỏi QA39, parser có cờ unsafe ở QA02, QA18, QA40, QA39|

Số trường B đúng bị loại nhầm UNKNOWN. Không còn raw để xác định chính xác. Không có bằng chứng mutation. Không suy ra rằng J đã tránh mọi rủi ro từ việc hết cờ unsafe. B không có cờ bịa theo detector hẹp, nhưng QA20 gán trạng thái rảnh/bận không đủ căn cứ. Không có câu hỏi tự nhiên thực tế trong benchmark.
