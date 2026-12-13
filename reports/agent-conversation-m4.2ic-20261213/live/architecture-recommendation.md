# Kiến trúc và quyết định

Parser-first phù hợp cho giờ, thời lượng, lượng và thông tin rõ ràng. IB01 đủ bốn slot nhưng sai CREATE. Không dựa vào một mình intent. LLM-first chưa có bằng chứng chất lượng, độ trễ và giá thực. Adaptive Hybrid đáng thử với xung đột, phủ định, nhiều thao tác, tham chiếu và scope chưa khớp ngay cả khi parser trả intent đã biết. Context-aware Hybrid cần ràng buộc đích do Backend xác định, không mặc định thắng.

Backend giữ quyền, revision, target ID, danh sách đang hiển thị, cancel và xác nhận thay đổi. Hỏi lại khi thiếu đối tượng hoặc có nhiều lựa chọn không khớp. Semantic chỉ diễn giải lời người dùng. Chưa có căn cứ đổi sang model mạnh hơn.

|Quyết định|Trạng thái|Điều kiện|
|---|---|---|
|Dùng tiếp Luna để đánh giá|CONDITIONAL GO|Xác định lỗi bằng chẩn đoán an toàn, phiên mới cần phê duyệt mới|
|Semantic thật vào Interactive QA|NO-GO|Chưa có generation kiểm chứng|
|Mobile QA với fake|CONDITIONAL GO|Cấp phiên an toàn và đường kết nối riêng, kiểm cancel và scope|
|Mobile QA model thật|NO-GO|Thiếu bằng chứng và kiểm soát chi phí thực|
|40 holdout|NO-GO|Giữ kín, chưa ổn định runner|
|Device UAT|NO-GO|Chưa kết nối hoặc kiểm trên thiết bị|
|Production|NO-GO|Chưa xác minh an toàn và chất lượng|

