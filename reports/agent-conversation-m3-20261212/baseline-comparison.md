# Cùng dataset 49 ca

|Thước đo|M0|M1|M2|M3|
|---|---:|---:|---:|---:|
|PASS|10|43|47|47|
|FAIL|36|3|1|1|
|BLOCKED|3|3|1|1|
|14 ngày|3/8|8/8|8/8|8/8|
|Hỏi lại kỳ đã biết|4/8|0/8|0/8|0/8|
|Thời gian|2/14|14/14|14/14|14/14|
|Follow-up|3/12|10/12|10/12|10/12|
|Chuỗi|0/4|3/4|4/4|4/4|

X8 giữ FAIL theo kỳ vọng mutation 19:00. Draft gốc chưa sinh lịch. Test bổ sung trên draft có bài cập nhật đúng buổi đầu, giữ phần ăn và giờ toàn cục. X10 giữ BLOCKED vì setup chỉ một draft. Không thay setup trong số liệu chính.

M3 95 lượt chat, 5 bước fixture, 88 câu làm rõ (kể cả setup), 0 call phân loại, 13 request generator cục bộ, 5 call mock ăn, 1 retrieval mock. M2 holdout chấm parser riêng. Bộ mới 30 ca chỉ chấm intent, không xác minh quyền hay chọn đích thật. Lần đầu 28/30, sai câu phủ định không chắc có tạ và yêu cầu sửa không rõ. Sau điều chỉnh 30/30, không tính replay là điểm độc lập. Không có mẫu model thật. Chưa phủ đủ tình huống đa draft/pending/erasure trong bộ mới.
