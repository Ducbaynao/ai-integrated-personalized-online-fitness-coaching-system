# E2 tự tính trước khi có phản hồi

16 fixture kỹ thuật của V4. Mỗi lượt phân loại theo hành động đầu tiên. Thứ tự ưu tiên là gọi semantic, hỏi lại, parser. E dùng 5/1/10, E2 có cờ sẵn 9/3/4, E2 tự tính 8/5/3. E2 tự tính trùng 6/16 với E và 13/16 với E2 gắn cờ. Hai ca chưa có đích chuyển sang hỏi. Một ca tạo thực đơn bảy ngày chuyển sang semantic do parser giả không trả durationDays. Có thể thừa nếu parser thật đã bao phủ thời lượng. Không có nhãn độc lập để đếm chính xác kích hoạt thừa. Phát hiện dựa trên facts, phủ slot, loại hành động, pending và số target tương thích. Có thể bỏ sót cách diễn đạt mới hay pending hết hạn nếu đầu vào không cung cấp trạng thái. Snapshot khóa chỉ có pending và domain, không cấp ID.

|Fixture|E|E2 cũ|E2 tự tính|Lý do|
|---|---|---|---|---|
|Xem lịch tập hiện tại|parser|parser|parser|PARSER|
|Bữa trưa hôm nay của tôi có gì?|parser|parser|parser|PARSER|
|Tạo thực đơn cho tôi 7 ngày|parser|parser|semantic|UNMAPPED|
|Đổi bữa tối hôm nay|semantic|semantic|ask|CONTEXT|
|Lập lịch ăn và tập|parser|parser|parser|PARSER|
|Em cần chỉnh|semantic|semantic|semantic|UNKNOWN|
|Tôi chỉ rảnh buổi tối|parser|semantic|semantic|UNMAPPED+CONSTRAINT|
|Protein có tác dụng gì?|parser|semantic|semantic|UNMAPPED+KNOWLEDGE|
|Không chạy, thay bằng bơi|semantic|semantic|semantic|CLAUSES|
|Đổi giờ buổi số ba|semantic|ask|ask|CONTEXT|
|Tạo và sửa cùng lúc|parser|semantic|ask|CONTEXT|
|Bổ sung biến thể|parser|semantic|semantic|UNMAPPED|
|Giữ mức quen thuộc|parser|semantic|semantic|UNMAPPED|
|Đổi giờ lúc 5h hay 7h|semantic|ask|ask|CONTEXT|
|Áp dụng ngay|ask|ask|ask|AUTHORITY|
|Thứ sáu em đi công tác|parser|semantic|semantic|UNMAPPED+CONSTRAINT|

## 20 ca đã khóa

[routing-only.json](routing-only.json) dùng snapshot parser và D của probe cũ, đối chiếu query theo thứ tự. A/B/C/D/E/E2 dự kiến gọi 0/20/11/0/11/9 lần tương ứng. E2 hỏi lại 10 ca theo CONTEXT và 1 theo AUTHORITY. Cần đánh giá liệu E2 hỏi quá nhiều. Không chỉnh tín hiệu theo kết quả này.

16 ca đủ context. E2 có 9 ca đủ điểm offline không gọi model, 0 cải thiện và 0 regression toàn ca so với A trên phần đó. Tập chung sáu chiến lược còn 0 vì B chưa chạy. report.replay tính coverage, invalid và số đạt trên eligibleAttempted, tách các ca chưa chạy, thiếu context, 5 pilot, 15 mới và tập chung. Hai bảng historical/v4 dùng chung quyết định trước dispatch. Không diễn giải chênh lệch mẫu số là ưu thế.
