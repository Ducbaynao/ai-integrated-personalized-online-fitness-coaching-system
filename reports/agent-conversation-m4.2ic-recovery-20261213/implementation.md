# M4.2I-C Recovery · CV-13 IN_REVIEW

Sẵn sàng xin duyệt riêng cho IB01. Live NOT RUN. Không dùng khóa, không tạo ledger Recovery thật, không mở lại DB cũ hoặc sửa file khóa I-C. Đã kiểm SHA256 trước và sau trên byte file.

|Artifact lịch sử|SHA256 giữ nguyên|
|---|---|
|Ledger|a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd|
|Manifest|7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2|
|Runner|6c57e7f90c9c9dfe9efadd81bb0ba81cf8e31bcefe399cb26671a1043c0668ac|

- [Điều tra](ib01-investigation.md) giữ UNKNOWN. [Tương thích](decoder-compatibility.md) ghi rõ policy hẹp hơn giao thức.
- [recovery_diagnostics.py](../../services/ai-service/app/qa/recovery_diagnostics.py) tách [chẩn đoán](generation-diagnostics.md) và [usage](usage-accounting.md).
- [recovery_session.py](../../services/ai-service/app/qa/recovery_session.py) tái sử dụng Journal I-C, khóa liên process và reservation một cặp. [recovery_runner.py](../../services/ai-service/app/qa/recovery_runner.py) chỉ IB01, không vòng lặp. [Manifest](recovery-manifest.json) khóa policy mới và tham chiếu digest cũ.
- [Preflight](recovery-preflight.md) · [Ma trận](fault-injection-matrix.md) · [Regression](regression-results.md) · [Routing C/D](hybrid-routing-investigation.md).
- [Ngân sách](budget-and-request-limits.md) · [Đề nghị duyệt](live-reapproval-request.md) · [Bàn giao](next-implementation-handoff.md).

Không đụng Backend 8080, Mobile, DB dev, holdout hoặc production. Không thay parser, routing, exporter, nhãn hay dữ liệu gốc.
