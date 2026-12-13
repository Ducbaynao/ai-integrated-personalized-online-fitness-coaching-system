# CV-13 IN_REVIEW

Đọc [triển khai](implementation.md), [tích hợp](end-to-end-results.md), [chính sách](field-validation-policy.md), [provenance](provenance-and-confidence.md), [diagnostics](field-diagnostics.md), [ngân sách](budget-and-request-limits.md). Phạm vi tiếp theo chỉ là [đề nghị duyệt IB01](live-reapproval-request.md).

Kiểm tra offline tại services/ai-service với môi trường test mô phỏng và python -m app.qa.r2.runner preflight 4a9e42185a33f5e6fb78c0c98e6eb4f88cb4f8217465a2552ef5b5c626b082bc. Hash cũ được kiểm tra theo chuỗi manifest. Nếu mất artifact cũ hoặc lệch digest thì dừng. Không tự tạo lại pin. Chỉ sau duyệt mới tạo target/cv13-m42ic-recovery2-ib01/session.db. Không nối vào ledger trước. Kiểm usage trước khi phân tích semantic. Không sửa các phiên lịch sử.

Chưa đánh giá model thật. Chờ dữ liệu IB01 để xác định field nếu lỗi lặp lại. Chưa có căn cứ mở rộng benchmark hay bật production.
