# Quyết định trước model và sau hợp nhất

|Ca|Gọi|Lý-do|Thiếu-trước-merge|Hỏi-trước|Hỏi-sau|Mong-đợi|Rủi-ro-hỏi-lặp|
|---|---|---|---|---|---|---|---|
|QA02|True|RECHECK_RETURN|intensity, relativeStart, relativeWeek, returnToTraining, unknownBreak|True|True|True|False|
|QA10|True|UNMAPPED+KNOWLEDGE|knowledgeConcept, knowledgeTopic|False|True|False|True|
|QA01|True|UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT|afterWork, equipment, equipmentQuantity, frequency, status, timeWindow, weightUnknown, workoutLocation|False|True|True|False|
|QA04|True|UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT|inferredConstraint, weekday|False|True|True|False|
|QA18|False|CONTEXT|sessionOrdinal, timeWindow|True|True|True|False|
|QA17|True|UNKNOWN|—|False|True|True|False|
|QA21|False|CONTEXT|—|True|True|True|False|
|QA20|True|UNMAPPED+UNKNOWN+CLAUSES|weekday|True|True|True|False|
|QA26|False|CONTEXT|—|True|True|True|False|
|QA28|False|CONTEXT|—|True|True|True|False|
|QA31|False|CONTEXT|—|True|True|False|True|
|QA32|True|UNKNOWN+CLAUSES|—|False|True|True|False|
|QA40|False|CONTEXT|weekday|True|True|True|False|
|QA39|False|CONTEXT|dayOrdinal, timeWindow|True|True|True|False|
|QA38|True|RECHECK_RETURN|returnToTraining|True|True|True|False|
|QA45|True|UNKNOWN|—|False|—|True|—|
|QA47|True|UNKNOWN+KNOWLEDGE+CLAUSES|—|False|—|False|—|
|QA52|True|UNKNOWN|—|False|—|True|—|
|QA53|False|CONTEXT|weekday|True|True|True|False|
|QA55|False|AUTHORITY|—|True|True|True|False|

Trong 12 ca chung, E2.1 gọi 7 lần, tránh 5. Ba lần bỏ lỡ slot là QA18 (session2), QA21 (last), QA39 (day4 và 120g). Cần tách “đã hiểu yêu cầu” khỏi “đã có target”. Hỏi target vẫn có thể giữ thông tin chỉnh sửa. Hai cuộc gọi QA17 và QA20 không thêm slot khớp nhãn, nhưng không đủ bằng chứng cả hai đều vô ích vì còn tín hiệu đính chính. Không có thử nghiệm phản thực tế với người dùng.

Sau merge E2.1 hỏi cả 12, trong đó 11 cần hỏi. QA10 hỏi thừa. Từ không hỏi sang hỏi ở QA10, QA01, QA04 và QA17. Không có trường hợp bỏ hỏi trong mẫu chung. Không khái quát kết quả trên mẫu lệch này.
