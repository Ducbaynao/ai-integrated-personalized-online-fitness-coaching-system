# CV-13 IN_REVIEW • STOP_PARTIAL

|Hạng mục|Quyết định|Điều kiện|
|---|---|---|
|IB02–IB20|NO-GO hiện tại|Sửa và kiểm thử offline lỗi mất thời lượng, duyệt riêng sau|
|Luna Interactive QA|NO-GO|Cần ghép dữ kiện và hỏi đúng trường|
|Mobile QA fake|CONDITIONAL GO|Chỉ sandbox riêng, xác minh kết nối và chốt chặn trước|
|Mobile QA Luna|NO-GO|Chưa kiểm chứng hội thoại live xuyên hệ thống|
|Device UAT|NO-GO|Chưa thử thiết bị|
|Production|NO-GO|Thiếu bằng chứng chất lượng và độ an toàn|

Ưu tiên fixture offline cho trường hợp parser UPDATE nhưng có days và semantic CREATE thiếu days kèm window lỗi. Tách phạm vi tạo mới khỏi regex fresh, tránh ghi đè confirmed, không đoán window là days. Kiểm thử trước khi xin duyệt tiếp. Không đổi model từ một ca.

Dự toán tham khảo nếu sau này qua chốt và giá giữ nguyên, 19 case tuần tự tối đa 19 count và 19 generation, retry 0. Dự phòng 19 × 0,003248 = 0,061712 USD mới, tổng cùng ba lượt IB01 là 0,071456 USD. Cần manifest, ledger và phê duyệt mới. Chưa chạy hoặc phân bổ quota.
