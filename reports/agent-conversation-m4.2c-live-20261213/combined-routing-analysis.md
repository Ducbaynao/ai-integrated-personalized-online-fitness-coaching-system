# Bước tiếp theo đề xuất • Chưa triển khai production

Mô phỏng hiện hành giữ UPDATE ở cả ba ca vì parser không trả UNKNOWN. Đề xuất thử shadow chỉ đọc khi thiếu draft cho UPDATE, có slot chưa giải thích, xung đột phủ định, khác domain hoặc chưa có động từ hành động rõ.

1. Dùng context resolver kiểm draft, pending question và phần đang sửa. Không mặc định UPDATE khi chưa có đích.
2. Chuẩn hóa slot riêng lẻ có evidence. Giữ domain WORKOUT khi không có căn cứ mở rộng. Phát hiện cờ phủ định mâu thuẫn, không biến thiết bị bị phủ định thành thiết bị sở hữu.
3. Phân biệt weekday, relative week, availability và dayOrdinal. Khi chỉ báo bận/rảnh, hỏi “Bạn muốn giữ nguyên lịch hay điều chỉnh buổi nào?” trước mọi đề xuất thay đổi.
4. Backend kiểm quyền, revision, target, phạm vi, xác nhận. Không cho LLM ghi dữ liệu. Đánh giá offline trên cùng fixture trước khi xin duyệt tập rộng hơn. Không chọn theo confidence tự báo.

## Lịch sử trước phiên cv13-v2

# Phân tích kết hợp • Chỉ đề xuất

Quy tắc chỉ fallback khi UNKNOWN sẽ bỏ qua cả ba dự đoán UPDATE. Với câu 1 nó mất cơ hội sửa intent và bổ sung 4 slot. Chọn toàn bộ đầu ra Luna lại làm rộng phạm vi sang ăn uống. Với câu 2 không dùng output không qua validation. Với câu 3 giữ guard hỏi lại, không coi thứ năm rảnh là đồng ý chuyển buổi.

Đề xuất kiểm ngữ cảnh và độ đầy đủ trước khi gọi model. Kích hoạt khi có xung đột intent với draft, bằng chứng chưa ánh xạ, nhiều khả năng chọn đích hoặc phủ định chưa giải quyết. Chỉ nhận từng slot có evidence hợp lệ, chuẩn hóa đơn vị, ưu tiên đính chính xác định được, không mở rộng domain khi thiếu căn cứ. Backend kiểm lại intent, scope, target, quyền, revision, an toàn và xác nhận. Nếu còn mơ hồ thì hỏi lại. Lỗi kỹ thuật phải loại kết quả. Không cấp quyền Save, Apply, Delete hoặc đổi mục tiêu. Chưa triển khai vào production.

Bước offline tiếp theo nên tách mã analysis_incomplete theo từng nhánh và ghi số lượng slot, số mục thiếu cùng các cờ cần thiết. Không thay prompt, không nới validator hoặc tự gửi lại.
