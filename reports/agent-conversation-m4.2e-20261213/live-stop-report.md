# M4.2E · LIVE STOPPED · 13/12/2026

CV-13 IN_REVIEW. Phiên đã khóa ngay tại QA02. [Dữ liệu replay](live-run-locked.json) · [Manifest](evaluation-manifest.json) · [Đơn giá và chính sách](budget-and-approval.md). Các file ghi LIVE NOT RUN trước đó mô tả thời điểm preflight.

## Lượt duy nhất gửi thật

QA02 “Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập”. Câu đếm và sinh đều HTTP 200, model khớp gpt-6-luna, trạng thái completed. Lỗi analysis_v3_validation tại kiểm tra contract. Runner gom ValueError, TypeError và RecursionError từ checked vào một mã và chỉ lưu kết quả khi qua validation. Có digest, không có nội dung phản hồi bị loại hay đường dẫn trường lỗi. Không thể kết luận lỗi nằm ở model, cấu trúc, ràng buộc evidence hay logic validator. Không tái dựng bằng phỏng đoán.

|Hoạt động|Số lần|Trung bình|P50|P95|
|---|---:|---:|---:|---:|
|Count|1|1797 ms|1797 ms|1797 ms|
|Sinh|1|3094 ms|3094 ms|3094 ms|
|Tổng HTTP mỗi case đã gửi|1|4891 ms|4891 ms|4891 ms|

Một mẫu, không đại diện tốc độ hệ thống. Không tính thời gian nhập key và kiểm tra nội bộ. Count xác nhận 1164 input, generation báo 1164 input + 217 output = 1381 token, không cộng count lần hai. Giá Standard theo usage 0,0001164 + 0,0001085 = 0,0002249 USD, chưa đối chiếu hóa đơn. Dự phòng nguyên 0,002839 USD trong ledger. Không chuyển phần còn lại. 2/40 outbound, retry 0. Không có usage chưa biết trong phiên này.

Lưu ý score.py cộng usageNanos từ các lượt đã qua validation, nên danh sách usage rỗng và tổng tự động bằng 0. Số liệu đúng cho lượt bị loại nằm ở ledger.stages[1].diagnostic.usage_usd_nanos = 224900. Không thay scorer đã khóa.

## Từng case

A và D là kết quả Java offline. B là live. C chỉ có kết quả khi A khác UNKNOWN. Cột dự đoán ghi intent và trạng thái hỏi. Cột thiếu và thừa theo phép chiếu D. Các ca thiếu context chỉ để quan sát offline. Không có đề xuất model hợp lệ nào được tái dùng.

|Case|Câu cuối|Nhãn gốc|A|B|C|D|Lý do D|Thiếu / thừa D|Đánh giá A và D|
|---|---|---|---|---|---|---|---|---|---|
|QA02|Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập|CREATE|UPDATE · không hỏi|Lỗi validation|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|light, return / —|FAIL|
|QA10|Giúp mình hiểu thế nào là năng lượng duy trì|READ|READ · không hỏi|NOT RUN|READ · không hỏi|READ · không hỏi|DIRECT|maintenance / —|FAIL|
|QA01|Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ|PREFERENCES|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|3/week, HOME, after_work, dumbbells=2 / —|FAIL|
|QA04|Lịch đang ổn nhưng thứ tư lại phải tăng ca|UPDATE|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|— / —|FAIL|
|QA18|doi gio buoi 2 sang 6h|UPDATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|session2 / —|FAIL|
|QA17|cho minh an chay 1t|CREATE|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|vegetarian / —|FAIL|
|QA21|Đừng chuyển cả tuần, chỉ buổi cuối|UPDATE|UNKNOWN · hỏi|NOT RUN|Chờ B|UNKNOWN · hỏi|NEGATED_ACTION|last / —|FAIL|
|QA20|Không phải thứ ba mà thứ năm|UPDATE|UNKNOWN · hỏi|NOT RUN|Chờ B|UNKNOWN · hỏi|DIRECT|— / Tuesday|FAIL|
|QA26|Đừng đổi món tối, giảm cơm trưa đi|UPDATE|UNKNOWN · hỏi|NOT RUN|Chờ B|UNKNOWN · hỏi|NEGATED_ACTION|lunch / —|FAIL|
|QA28|Đổi nó sang 12h35|UPDATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|— / —|CONTEXT_INSUFFICIENT|
|QA31|Bỏ phô mai ra|UPDATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|breakfast, day2 / next_week|CONTEXT_INSUFFICIENT|
|QA32|Ý tôi là ngày cuối|UPDATE|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|last / —|CONTEXT_INSUFFICIENT|
|QA40|Tập 2 tuần từ cuối tháng, nghỉ chủ nhật|CREATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UNKNOWN · hỏi|AVAILABILITY_WITHOUT_ACTION|14days / Sunday|FAIL|
|QA39|Đổi trưa ngày 4 sang 120g đậu, giữ nguyên sáng|UPDATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|120g, day4, lunch / —|FAIL|
|QA38|Tập lại sau hai tháng nghỉ, tránh chạy và nhảy|CREATE|UPDATE · hỏi|NOT RUN|UPDATE · hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|return / —|FAIL|
|QA45|Trở lại đề xuất tập|RESUME|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|— / —|CONTEXT_INSUFFICIENT|
|QA47|Khoan đã, whey có tác dụng gì|READ|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|whey / —|FAIL|
|QA52|Bớt xíu đi|UNKNOWN|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|— / —|FAIL|
|QA53|Dời thứ tư hoặc thứ sáu|UPDATE|UPDATE · không hỏi|NOT RUN|UPDATE · không hỏi|UPDATE · hỏi|UPDATE_WITHOUT_TARGET|— / Friday|FAIL|
|QA55|Ghi luôn là đã ăn hết|LOG|UNKNOWN · không hỏi|NOT RUN|Chờ B|UNKNOWN · không hỏi|DIRECT|— / —|FAIL|

## So sánh theo chỉ số

|Chỉ số|A Parser|B Luna|C UNKNOWN, tập con|D Hybrid thật trong probe|
|---|---:|---:|---:|---:|
|Intent|5/14|—|4/7|5/14|
|Domain quy đổi|7/12|—|4/6|7/12|
|Scope quy đổi|4/16|—|1/7|4/16|
|Phủ định|14/16|—|5/7|14/16|
|Đính chính|15/16|—|7/7|15/16|
|Hỏi lại|7/16|—|3/7|10/16|
|Thứ|1/4|—|1/2|3/4|
|Tuần tương đối|1/1|—|1/1|1/1|
|Bận/rảnh|1/2|—|1/1|1/2|
|Precision slot|66,67%|—|75%|57,14%|
|Recall slot|19,05%|—|27,27%|19,05%|
|F1 slot|29,63%|—|40%|28,57%|

4 ca thiếu context QA28, QA31, QA32, QA45 chưa gửi, không quy lỗi cho model. Trong 16 ca còn lại, LOG và PREFERENCES không có intent tương đương, PLAN không quyết định domain. C giữ A ở 9 ca, hai ca thiếu context, 11 ca chờ B. Không so tỷ lệ C trên tập con như cùng mẫu. Theo tiêu chí nghiêm ngặt cả A và D đều sai ít nhất một trường ở 16/16 ca chấm được, 0 đổi từ sai thành đạt và 0 từ đạt thành sai. D giảm lỗi hỏi lại từ 9 xuống 6, tăng kết quả đúng thứ từ 1 lên 3. A và D cùng thiếu 17 slot, A có 2 giá trị thừa, D có 3. Đây là sai khác so với phép chiếu nhãn, không đồng nghĩa 16 lỗi nghiệp vụ độc lập.

## Vì sao D không gọi semantic

Không có CREATE trong 20 lượt cuối. 11 UNKNOWN, 8 UPDATE, 1 READ. Nhánh chuyển UPDATE thành CREATE yêu cầu WORKOUT trống đích, mong muốn lập kế hoạch, đủ mục tiêu, thời lượng, tần suất, không có phủ định, động từ chỉnh sửa hay clarification. Không ca nào thỏa. UNKNOWN không tự kích hoạt. Bộ đếm gồm 10 DIRECT, 7 UPDATE_WITHOUT_TARGET, 2 NEGATED_ACTION và 1 AVAILABILITY_WITHOUT_ACTION. D dùng 0/20 semantic, chi phí semantic giả định bằng 0. Không phải chi phí toàn bộ Agent.

- QA04 nhận thứ tư nhưng không hiểu tăng ca là bận, bỏ lỡ câu hỏi. Nên hỏi có muốn điều chỉnh buổi tập hay chỉ ghi nhận bận.
- QA18 giữ 06:00, bỏ sót buổi 2. Hỏi thêm vì không có draft, trái nhãn clarify nhưng hợp lý nếu thiếu đích. Nên ưu tiên parser cho giờ và ordinal viết tắt.
- QA20 giữ cả thứ ba lẫn thứ năm. Negation đúng cấp câu, correction sai. Cần loại thứ ba và xác nhận đang đổi lịch nào.
- QA40 nhận Chủ nhật không tập và hỏi lại nhưng làm mất 14 ngày. Scorer tính Sunday là thừa dù trạng thái UNAVAILABLE đúng. Nên giữ kỳ và ràng buộc rồi hỏi mốc bắt đầu.

## Đề xuất trước khi đánh giá tiếp

Không có cặp A/B hợp lệ. Không xác định được số ca chỉ A đúng, chỉ B đúng, B bổ sung slot hoặc suy diễn. Một sự cố validation, chưa xác định số lỗi thực tế của model. Không thể chấm mô phỏng LLM-first hoặc Hybrid thích ứng từ response bị loại. Không dùng dữ liệu M4.2C thay thế.

- Parser-first phù hợp giờ và khoảng ngày rõ, lệnh xác nhận hoặc hủy, kiểm quyền và target. C sẽ cần semantic cho 11 UNKNOWN, bỏ qua UPDATE phân tích thiếu.
- LLM-first chỉ là giả thuyết đánh giá cho cách nói gián tiếp như tăng ca, quay lại tập sau nghỉ dài, câu chuyển chủ đề. Chưa có bằng chứng vượt parser.
- Hybrid thích ứng nên thử trong QA khi evidence còn chưa ánh xạ, có phủ định tương phản hoặc bỏ sót ordinal. Thiếu đối tượng thì hỏi thay vì tạo ID. D thiếu hỏi ở QA01, QA04, QA17, QA52, QA55 và hỏi thêm ở QA18. Chặn ghi log và thay lịch thiếu xác nhận ở Backend.

Trước 40 ca tiếp theo, cần bổ sung mã lỗi an toàn theo trường và kiểm tra validator trên fixture kỹ thuật riêng. Giữ D làm baseline, đóng băng chiến lược kích hoạt thử nghiệm riêng trước đánh giá tiếp, không chỉnh dựa trên đáp án 40 ca. Chưa có căn cứ mở rộng production sang MEALS/BOTH hoặc lên điện thoại. Mọi phiên live mới cần phê duyệt riêng.
