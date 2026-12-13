# Chứng cứ và độ tin cậy

Phiên bản cũ giữ nguyên để replay. R2 không đi qua decode v1 gán 1.0. Origin PROVIDER chỉ người tạo observation. DIRECT là trùng trực tiếp, NORMALIZED là chuẩn hóa, DERIVED là tính đổi đơn vị. verified chỉ xác nhận đã qua kiểm tra field với snapshot tổng hợp. Confidence null vì wire không có điểm model. Không nội suy xác suất từ verified.

Bridge Spring yêu cầu đúng contract, verified, origin, source và confidence null. Nhánh cũ vẫn kiểm 0,8–1. Parser cục bộ có constructor tương thích. Context confirmed ưu tiên, xung đột phải hỏi. MERGED là trạng thái memory sau hợp nhất, không gán thành điểm hay nguồn của fact. Memory chỉ lưu giá trị, chưa lưu lineage xuyên nhiều lượt. Routing và evaluator cũ không đổi. Không đưa partial vào điểm PASS hay route production.
