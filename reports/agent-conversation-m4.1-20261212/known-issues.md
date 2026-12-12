# Giới hạn và điều kiện dừng

- P0 cho đánh giá semantic bằng model thật. Provider FastAPI mới chỉ mô phỏng, không có adapter model thật đã duyệt riêng cho intent. Tuyệt đối không bật cờ trên 8080. Guard quyền, scope READ và ngân sách phải giữ nguyên.
- P1 về dữ liệu. sessionId ở draft không đi qua DTO Exercise phẳng. Các lịch cũ nhiều bài thiếu membership phải hỏi lại. Kiểm nghiệm hiện tại không chứng minh qua đồng bộ thiết bị thật.
- P1 về chỉnh sửa. Thay hàng loạt theo thiết bị khi chưa có đích rõ phải hỏi lại. Không tự đổi hộp, bát, nửa quả thành gram. Chưa hỗ trợ toàn bộ quy đổi món theo catalog. Đổi có gram xác định kiểm bằng custom reference, chưa chứng minh mọi tổ hợp calorie, macro, dị ứng và phần ăn có conversion.
- P1 về phục hồi. Thiếu tập nhiều ngày, lỗi cả hai phần hoặc lỗi trùng ngày chưa phục hồi cục bộ. Giữ từ chối thay cho tự điền.
- P1 về QA. C03, C05, C13, C14 còn thiếu chuỗi đúng nguyên văn trên cùng phiên HTTP. X8 và X10 giữ nguyên fixture gốc. Mẫu chia A/B do cùng người triển khai soạn, không thay tập độc lập của chủ dự án.
- P1 về giao diện. Nhãn hướng dẫn được hiển thị theo câu server hiện hành. Giữ đồng bộ khi dịch hoặc sửa copy. Cần kiểm thủ công accessibility, hai thiết bị, cold start và quyền khi đang offline.
