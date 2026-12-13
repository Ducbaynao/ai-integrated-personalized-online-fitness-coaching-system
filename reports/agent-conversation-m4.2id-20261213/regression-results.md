# Kiểm chứng 13/12/2026

|Nhóm|Kết quả thực tế|
|---|---|
|Maven UTC baseline M0, PlanIntent, PlanTime, HybridPlan, router, ngày tháng|124 tổng, 108 đạt, 16 skipped, 0 lỗi|
|M4.2G conversationalContext và ContextBoundary|4 đạt, suite 24 chuỗi|
|M4.2H previewApi, previewPermissions, restartPreview, SemanticRouting và SemanticEdits|7 đạt|
|QaMergeChecks trên JAR|PASS, đối chứng thời lượng, confirmed, phủ định, xung đột, dị ứng, target và domain|
|Spring replay và nối tiếp|7 lượt đạt, fingerprint không đổi|
|runtime_ic.py A–H trên JAR|Đạt, cross-owner 403, loại kết quả cũ khi đổi revision, selection, replacement, erase, quyền và hồ sơ. Barrier, hai JVM, cancel, logout, hết hạn, chuyển chủ thể, restart đạt|
|AI Service pytest|618 passed, 1 skipped, 2 warnings|
|Nhóm R2, Recovery, dispatch, ledger|128 passed|
|MockTransport runner 19|4 passed, không chạy dataset|
|Ruff, preflight offline|PASS|

Nhóm test có giao nhau. M0 có 100 dòng lượt. X8 baseline vẫn CLARIFICATION_REQUIRED / WF_AMBIGUOUS_DRAFT_TARGET, X10 vẫn cần thông tin. Không đổi nhãn hoặc nâng thành PASS nghiệp vụ. Đối chứng B và F của standalone phân giải nhiều target, hỏi chọn 2 hay 4 tuần, giữ 19:00 rồi sửa 18:30. Không thay fixture lịch sử.

Phiên bản trung gian lỗi guard ngày ISO, thiếu WED, xung đột giả UNKNOWN và mất giờ 06:00 khi chọn draft khác. Đã sửa rồi chạy lại trên JAR cuối. Log services/backend/target/id-{build,check-final,chains5,live5,m0,g,h,ai,guards,full}.log. Maven chạy trên source gốc. Kiểm thử trực tiếp JAR và runtime xác minh source QA riêng. Không chạy GitHub CI, Mobile hoặc Device UAT.
