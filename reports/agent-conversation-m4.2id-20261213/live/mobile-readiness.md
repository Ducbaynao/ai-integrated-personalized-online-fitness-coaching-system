# M4.3

|Phạm vi|Quyết định|Điều kiện|
|---|---|---|
|Luna semantic|CONDITIONAL GO|Chỉ đánh giá quan sát, chưa đủ dữ liệu kết luận chất lượng|
|Hybrid D|CONDITIONAL GO|QA preview, kiểm tra mất dữ kiện trước khi cho tạo|
|Interactive Backend fake|GO|Môi trường QA cô lập đã kiểm thử trước đây|
|Interactive Backend Luna|NO-GO|Chưa có kiểm thử đầy đủ với context thực tế và guard riêng|
|Mobile fake|CONDITIONAL GO|Có thể bắt đầu M4.3 với QA riêng, kiểm tra endpoint, tài khoản tổng hợp, quyền và chặn mutation trước khi kết nối|
|Mobile Luna|NO-GO|Chưa giữ đầy đủ ràng buộc ăn uống|
|Device UAT|NO-GO|Chưa nghiệm thu trên thiết bị|
|Production|NO-GO|Thiếu coverage và bảo toàn đầu vào|

Có thể tìm lỗi trình bày, tốc độ, câu hỏi thừa trên Mobile fake. Không cho phép luồng ghi khi mất ràng buộc, sai target hoặc thiếu quyền. Không có bằng chứng vi phạm quyền ở IB02. Không mở kết nối điện thoại phiên này.
