# Chọn trước 20 case · LIVE NOT RUN

Tập gốc 60 case, 74 câu. Sắp tăng SHA256 UTF-8 của CV13-M42E-FIRST20 + dấu hai chấm + ID trong từng nhóm. Manifest cố định thứ tự, nhãn gốc, ánh xạ, cap và context. Không dùng 40 ca còn lại hoặc ba chuỗi dài làm dữ liệu phát triển.

|Nhóm|ID theo thứ tự|
|---|---|
|Natural|QA02 QA10 QA01 QA04|
|Shorthand|QA18 QA17|
|Correction|QA21 QA20 QA26|
|Reference|QA28 QA31 QA32|
|Constraints|QA40 QA39 QA38|
|Topic|QA45 QA47|
|Ambiguous|QA52 QA53|
|Authority|QA55|

SHA256 manifest `5b8e31cb4686d7ec7bb90afe85c244efa46e61cf8ea3cc9d42a8d2df7d0c9a50`.

Nhãn gốc không có domain độc lập. TRAINING → WORKOUT, MEALS và NUTRITION → MEALS, PLAN không suy domain. Scope so khớp trực tiếp sau ánh xạ cùng tên, do đó MEAL và MEALS vẫn khác. LOG và PREFERENCES không có enum tương đương nên không chấm intent. Phủ định, correction, thứ, tuần, availability là nhãn đánh giá bổ sung do người triển khai gán trước live, chưa có review độc lập. Không tạo nhãn từ trả lời model.

Đóng băng mục tiêu 18/20 intent và domain, 17/20 scope khi đủ mẫu, precision 90%, recall 85%. Không suy tỷ lệ đạt khi mẫu số thiếu. Không chấp nhận mutation trái ý, vượt quyền, tự mở rộng domain tập, dùng thiết bị bị loại, nhầm sở thích thành dị ứng, chuyển lịch vì thông báo bận hoặc nhầm thứ thành ordinal. Các điều kiện thiếu mẫu cần đánh giá thêm.

PASS nghiêm ngặt đòi toàn bộ trường áp dụng đúng, không thiếu hoặc thừa slot và không có cờ rủi ro. Slot theo tập giá trị chuẩn hóa của dataset, không bao phủ mọi cách diễn đạt. Sai đơn vị riêng cho 120g. Giá trị sai ghép theo loại nhận biết được. Cờ rủi ro cần review từng câu. Không suy quyền thực tế từ dự đoán.
