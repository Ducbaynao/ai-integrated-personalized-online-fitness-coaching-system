# E2.1 · phép đo quyết định trước model

[8 câu kỹ thuật](balanced.json) cố định parser UPDATE, không pending, không target, bốn cần hỏi và bốn không. E2 đặt missingContext trước intentConflict nên hỏi hết. E2.1 giữ hỏi với yêu cầu chỉnh sửa và tham chiếu thật, đề nghị xem xét semantic cho dấu hiệu tạo mới và quay lại tập. Trường hợp quay lại tập vẫn giữ cờ hỏi dự phòng. Không tự đổi intent hoặc sinh ID.

|Router|TP|FP|FN|TN|Precision hỏi|Recall hỏi|Hỏi thừa /4|Bỏ hỏi /4|Đề nghị semantic|
|---|---|---|---|---|---|---|---|---|---|
|E2|4|4|0|0|50%|100%|4|0|0|
|E2.1|4|0|0|4|100%|100%|0|0|5|

Đo base.clarify, chưa biết câu hỏi cuối sau merge. Đây là fixture phát triển tập trung vào parser UPDATE, không phải holdout, chưa đo độ trễ hoặc chi phí thật. Không suy rộng sang các intent khác hoặc dùng lại 17 ca.
