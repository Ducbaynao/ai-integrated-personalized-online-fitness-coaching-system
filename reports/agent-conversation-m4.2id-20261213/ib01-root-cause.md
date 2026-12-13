# Nguyên nhân đã tái hiện

Bản trước sửa dùng chat-qa-eacbfc93b1b4.jar. Ledger chỉ đọc đã khóa, semantic CREATE WORKOUT PLAN, GAIN, HOME, frequency 3, PARTIAL do window. Không có days. Không thể biết model đã đặt gì trong window. Probe PlanIntent.parse báo UPDATE và PlanTime.days=35, không có câu hỏi về thời lượng.

QaPreview chỉ bù duration khi fresh khớp tạo/lập giáo án, hủy hoặc thôi bỏ đi. “Lên khung tập” không khớp. stage_r2.py bật creating nhưng không thay điều kiện fresh, ép mọi PARTIAL thành CONFLICT. [Replay trước sửa](before.txt) xác nhận chỉ ba giá trị và câu hỏi chung. Lỗi nằm ở bước hợp nhất và chọn câu hỏi.
