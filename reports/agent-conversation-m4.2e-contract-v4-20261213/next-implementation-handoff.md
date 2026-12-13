# CV-13 IN_REVIEW

Đọc [triển khai](implementation.md), [schema](contract-v4.md), [chính sách](validation-policy.md), [mapping](knowledge-domain-mapping.md), [ngôn ngữ](availability-and-ordinal.md), [E2](adaptive-v2-evaluation.md), [regression](regression-results.md) và [ngân sách](live-budget-options.md).

Ưu tiên B nếu mục tiêu là đánh giá lại lỗi v3. Trước live cần rà soát sidecar và offline-lock, xác minh schema provider, khóa digest bản chạy và manifest riêng, ghép adapter V4 vào runner QA có kiểm tra phê duyệt, ledger mới tách biệt, reservation bền trước HTTP, stop toàn cục, seal, diagnostic an toàn. Chạy lại fake qua adapter đó. Chưa có runner live V4 được cấp quyền. Chỉ sau phê duyệt riêng cho lựa chọn, quota và CONTROLLED mới dùng key QA ẩn. Không mở lại phiên cũ. Không thay policy hoặc mapping giữa phiên. Chưa tích hợp E2 vào Agent, chưa đủ căn cứ chuyển LLM-first.
