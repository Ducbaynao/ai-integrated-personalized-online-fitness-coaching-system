# CV-13 IN_REVIEW · phiên duy nhất đã khóa

[Đọc tổng hợp](live-evaluation-summary.md). Không mở lại, không dùng phần quota dư. Ledger services/ai-service/target/cv13-m42e-v41-b/session.db. Sau 32 outbound mới, cộng dồn 50, dự phòng 0,070975 USD. QA45 không có usage. Không lưu key hoặc raw response. Không thay runner, manifest hoặc hệ thống chạy.

1. Ưu tiên xác định nguyên nhân 400 qua metadata an toàn sẵn có. Chưa có bằng chứng cụ thể ngoài status và digest, không phát lại. Phiên sau cần mã lỗi provider allowlist và thông tin tham số đã lọc.
2. Đánh giá offline cách phân biệt lỗi contract, thiếu dữ kiện cần hỏi, scope có nghĩa tương đương và sai thật. Kiểm tra cách tính FP sau lọc trên cùng chuẩn.
3. Giữ field hợp lệ khi thiếu đích, bảo toàn phủ định, kiểm tra chuyển domain ở yêu cầu chỉnh bữa. Kiểm thử nhiều lượt bằng fixture sau khi đáp ứng điều kiện trong architecture-recommendation.md.
4. Chưa duyệt thêm lượt trả phí. Không chạy 40 ca, không mở tích hợp ASSIST.
