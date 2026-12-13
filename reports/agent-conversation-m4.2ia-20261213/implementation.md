# M4.2I-A · CV-13 IN_REVIEW · 13/12/2026

Đã tách chức năng từ InteractiveHost, PreviewProcess, ContextHost và host.py trong reports. Runtime dùng source set src/qa/java với QaMain, QaPreview, QaTargets, reuse AiAgentConversationService, ContextInterpreter, SemanticEdits và callback revalidation của Spring. AI dùng app.standalone_qa với fake và validator độc lập. Không đưa source set này vào build Backend mặc định. Tách hẳn adapter offline khỏi runtime. Không cấp authority Save hoặc Apply.

|Cổng|Kết luận|Bằng chứng|
|---|---|---|
|Backend standalone|GO trong phạm vi QA tổng hợp|[JAR](artifact-verification.md), [tương tác](chat-api-smoke.md)|
|AI standalone|GO fake loopback|[Khởi động](standalone-runtime.md), [restart](process-restart.md)|
|Live semantic|NO-GO|[Adapter](provider-adapter-readiness.md)|
|Mobile QA|NO-GO|[Phạm vi kết nối](mobile-connection-plan.md)|
|Device UAT|NO-GO|Chưa kiểm thiết bị|
|Production|NO-GO|Còn giới hạn dữ liệu, khóa và quyền|

[Provision](qa-provisioning.md) · [Đích](target-resolution.md) · [Chọn bản](draft-reference-resolution.md) · [Transaction](transaction-safety.md) · [Race](authorization-and-race.md) · [Chuỗi](multi-turn-results.md) · [Regression](regression-results.md) · [Dừng](rollback.md) · [Tiếp tục](next-implementation-handoff.md).
