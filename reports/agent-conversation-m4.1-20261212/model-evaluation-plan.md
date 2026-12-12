# CV-13 · Chưa chạy

Chỉ sau khi chủ dự án duyệt môi trường, nội dung tổng hợp, nhà cung cấp, model hiện hữu, giá và hạn mức tiền. Không dùng dữ liệu khách hàng, khóa thật trong fixture hoặc model tự chọn. Chạy candidate đã xác minh hash trên cổng riêng, DB trống có seed kiểm thử, tài khoản mới và tài khoản có log cũ. Chạy AI Service từ source M4.1. Không dùng điện thoại nối backend đang phục vụ. Kiểm health, đường dẫn JAR, hash và OpenAPI nội bộ trước lượt đầu.

- Giai đoạn 0 dùng semantic-classifier-enabled=false. Xác nhận baseline offline, chặn endpoint ngoài allowlist. Nhóm mô phỏng riêng dùng ai.workflow.semantic-classifier-enabled=true và SEMANTIC_CLASSIFIER_PROVIDER=simulated với internal service key cô lập.
- Giai đoạn 1 đề nghị tối đa 3 chuỗi tạo kết hợp 7, 14, 28 ngày. Dự kiến 6 yêu cầu sinh, 3 tập và 3 ăn, thêm tối đa 2 yêu cầu phục hồi chủ động. Dừng cứng ở 8 lần gọi ngoài kể cả retry bằng quota gateway kiểm thử. Không tự tăng cap token, deadline hoặc ngân sách. Dùng counter trước mỗi request. Không thực thi nếu chưa có quota bao gồm retry.
- Trước mỗi lượt kiểm số gọi còn lại và chi phí tối đa theo token vào/ra được duyệt. Nếu thiếu usage, có 429, timeout, không đủ tiền cho lượt kế, sai quyền, sai đích hoặc tự ghi thì ngừng và khóa egress. Lưu tổng token, latency và mã lỗi đã lọc.
- Semantic thật dự kiến 0 lần cho đến khi có provider được duyệt. Cần tập mới sau khi mở blind. Không dùng kết quả mô phỏng để suy diễn chất lượng.
- Kết thúc tắt cờ, dừng egress, giữ bằng chứng và rollback theo candidate-and-rollback.md. Không tự chuyển sang thiết bị.
