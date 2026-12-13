# Chẩn đoán đã lọc

Đọc session.count.json, session.generation.json và replay chỉ đọc. Không có .fallback. Đã xác minh [manifest](../recovery-manifest.json) và SHA256 runner theo [phê duyệt](../live-reapproval-request.md).

|Trường|Count|Generation|
|---|---|---|
|Stage|DONE|SEMANTIC|
|HTTP, transport|200 SUCCESS|200 SUCCESS|
|Provider status|—|completed|
|Error type, code, parameter|Không ghi nhận|Không ghi nhận|
|Kích thước|62 byte|14.379 byte|
|Model, tier|—|gpt-6-luna, default, đạt|
|Count / reported input / delta|805 / — / —|805 / 805 / 0|
|Usage|FREE|VERIFIED|
|Decoder / schema / semantic|Không áp dụng|OK / OK / FAILED|
|Quyết định|CONTINUE|STOP · SEMANTIC_VALIDATION_FAILED|

Điểm dừng đã xác định trong app/qa/recovery_diagnostics.py, hàm structured. Proposal.model_validate đã qua. Lệnh decode(obj,q) phát sinh ValueError không thuộc các mã scope, broad, domain, change có ánh xạ riêng. Không đi tới nhánh conflicts trả PARTIAL. Không có dấu hiệu lỗi HTTP, tier, usage, timeout hay commit. Không có tên trường hoặc nguyên nhân chi tiết đã lưu.

## Đối chứng offline sau seal

Cùng context IB01, tạo fixture tổng hợp qua structured, không dùng lại response. Goal GAIN và evidence “tăng cơ” qua kiểm tra. Ba biến thể riêng gồm goal dùng chữ “tăng cơ”, 65 facts, hoặc giá trị id_test đều qua Proposal nhưng cùng trả SEMANTIC_VALIDATION_FAILED. Chúng lần lượt minh họa constraint Atom, giới hạn số lượng và guard định danh. Không có căn cứ chọn một trong ba làm nguyên nhân live.

Đề xuất phiên bản sau tách lỗi tại provider.decode, context_qa.checked và semantic_validation.validate_fields. Trong structured bắt ValidationError trước ValueError, ánh xạ loc/type theo danh sách cho phép, chỉ giữ nhóm trường và mã, không xuất input, msg hay exception text. Tách size, identifier, changes và lỗi chuyển đổi Result. Đối chiếu Observation.value dạng str với Fact.value dạng Atom, evidence dài 1–300, số facts và changes. Giữ guard và bổ sung regression trước khi xin phép chạy lại.
