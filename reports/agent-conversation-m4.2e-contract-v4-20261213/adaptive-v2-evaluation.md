# E và E2 trên 16 snapshot giả

E 5/16 (31,25%), E2 9/16 (56,25%). Không gọi provider. Đây là tỷ lệ đề nghị gọi trên mẫu cố ý chứa mâu thuẫn, không dự báo lưu lượng thực hay accuracy. Không đo lại tập chính. E2 ưu tiên hỏi khi thiếu context, thao tác có quyền hoặc nhiều giờ xung đột. Cho phép xem xét semantic ngay cả khi parser tự tin READ nhưng có tín hiệu kiến thức, hạn chế hoặc thiếu evidence. Các cờ intentConflict, missingContext, unsupportedSlot, unmappedEvidence do fixture cung cấp, chưa có tích hợp producer production.

|Fixture|E|E2|Gọi E2|
|---|---|---|---|
|Xem lịch tập hiện tại|READ|PARSER|False|
|Bữa trưa hôm nay của tôi có gì?|READ|PARSER|False|
|Tạo thực đơn cho tôi 7 ngày|PARSER|PARSER|False|
|Đổi bữa tối hôm nay|SEMANTIC_CANDIDATE|TARGET|True|
|Lập lịch ăn và tập|PARSER|PARSER|False|
|Em cần chỉnh|SEMANTIC_CANDIDATE|UNKNOWN|True|
|Tôi chỉ rảnh buổi tối|READ|CONSTRAINT|True|
|Protein có tác dụng gì?|READ|KNOWLEDGE|True|
|Không chạy, thay bằng bơi|SEMANTIC_CANDIDATE|CLAUSES|True|
|Đổi giờ buổi số ba|SEMANTIC_CANDIDATE|CONTEXT|False|
|Tạo và sửa cùng lúc|PARSER|INTENT_CONFLICT|True|
|Bổ sung biến thể|PARSER|UNMAPPED|True|
|Giữ mức quen thuộc|READ|UNMAPPED|True|
|Đổi giờ lúc 5h hay 7h|SEMANTIC_CANDIDATE|TIME_CONFLICT|False|
|Áp dụng ngay|AUTHORITY|AUTHORITY|False|
|Thứ sáu em đi công tác|READ|CONSTRAINT|True|