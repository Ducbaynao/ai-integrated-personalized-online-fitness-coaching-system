# CV-13 IN_REVIEW

Chỉ dữ liệu tổng hợp, chưa live. Không dùng ledger, không thay Backend 8080, Mobile hay database dev. [Lệnh tái hiện](runtime-qa-preparation.md).

1. Kiểm lại từng race trên API thật trong khi provider bị chặn bằng latch, bao gồm quyền trainer, đổi draft, hủy và đổi revision. Thử dừng và khởi động lại toàn bộ Spring trên cùng DB container. Đối chiếu response chính và PendingPlan từng trường.
2. Thống nhất target con và vai trò nguồn/đích khi đổi buổi, lưu bộ thay đổi chưa giải quyết theo draft. Chốt các câu cần hỏi. Chạy đối chứng routing trên câu đơn giản để giảm gọi thừa.
3. Tách kiểm chứng evidence khỏi phép so khớp nguyên luật fake, hoàn tất phê duyệt bảo mật, bộ dữ liệu độc lập và ngân sách trước khi đánh giá model thật.
4. Chỉ sau đó chuẩn bị runtime tương tác riêng và xác minh kết nối Mobile. Có thể chuẩn bị checklist ngay. Chưa đủ bằng chứng để mở Device UAT hay ASSIST.
