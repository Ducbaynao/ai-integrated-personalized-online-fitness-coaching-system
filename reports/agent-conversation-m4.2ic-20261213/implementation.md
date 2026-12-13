# M4.2I-C · CV-13 IN_REVIEW · 13/12/2026

**READY FOR LIVE APPROVAL** cho đánh giá semantic độc lập. [Đề nghị riêng](live-approval-request.md) · [dự toán](budget-and-request-limits.md) · [preflight](offline-20-case-preflight.md). Live NOT RUN. PROVIDER_ACCEPTANCE_NOT_VERIFIED.

**Backend QA sẵn sàng cho bước kết nối có kiểm soát**. [Phiên](mobile-session-readiness.md) và [cancel](cancellation-results.md) chạy loopback. Bundle hiện tại chưa có cơ chế nhận phiên QA, chưa mở kênh tới thiết bị. Chat trên điện thoại chưa sẵn sàng dùng ngay. Device UAT NOT RUN.

- AI Service thêm [transport và CLI](live-transport.md), [schema](provider-schema-validation.md), [decoder](provider-decoder.md), [journal](dispatch-and-crash-recovery.md), [stop](global-stop-verification.md) và [exporter](evaluator-exporter.md). Không thay file đã khóa I-B.
- Backend chỉ sửa source set QA gồm QaSession, QaMain, QaPreview, QaDialogue và script dưới services/backend/qa. [Hội thoại](dialogue-quality.md) · [candidate](artifact-verification.md) · [regression](regression-results.md).
- Giữ nguyên dữ liệu và quyền cũ. Không đọc holdout, không live, không dùng key, không đổi 8080, Mobile hay DB dev. Không Git write. [Bàn giao tiếp](next-implementation-handoff.md).
