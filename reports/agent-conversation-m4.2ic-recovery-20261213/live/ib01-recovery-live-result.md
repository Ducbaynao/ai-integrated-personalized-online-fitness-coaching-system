# IB01 · STOPPED · CV-13 IN_REVIEW

Phiên cv13-m42ic-recovery-ib01 chỉ gửi “Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.” và context tổng hợp đã khóa qua prompt cv13-ib-1. Đúng hai POST, không retry. Không chạy IB02–IB20.

|Kiểm tra|Kết quả|
|---|---|
|Transport|PASS, hai HTTP 200|
|Model, tier, usage, decoder, schema Proposal|PASS|
|Validation nội bộ|FAIL tại SEMANTIC, SEMANTIC_VALIDATION_FAILED|
|Hiểu ngữ nghĩa của Luna|UNKNOWN, không có projection hợp lệ|
|Hybrid D|NOT REPLAYABLE|
|Ledger|SEALED, generation failed_verified|

SHA256 ledger Recovery `424d4872d4970dfde6f7aa448307a2668b6f877f349ec8e5e674c6b44376d3ce`. Ledger cũ nguyên `a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd`. Không gán lỗi mới cho phiên cũ.

[Chẩn đoán](generation-diagnostics-result.md) · [So sánh](parser-vs-luna.md) · [Hybrid](hybrid-replay-result.md) · [Chi phí](cost-and-latency.md) · [Bàn giao](next-implementation-handoff.md)
