# Chẩn đoán an toàn

Trace cấp request có contract, stage, schema, semantic, proposal, decision, usage. fields chứa stage, index, path, field, code, expected, actualType, normalization, evidence và decision. Lỗi schema chỉ đọc loc/type qua danh sách cho phép. Không ghi câu gốc, raw response, exception, input/context của Pydantic, key hay header. Ledger QA tách biệt chỉ có kết quả đã xử lý cho dữ liệu tổng hợp.

Fixture L cho facts[0].value, goal, INVALID_CANONICAL_VALUE, GOAL_ENUM, STRING, UNSUPPORTED, UNRESOLVED, FIELD_REJECTED, proposal PARTIAL. J báo MISSING_EVIDENCE. K báo STRING_LIMIT. N/O báo COLLECTION_LIMIT. Không suy ngược các mã này cho Recovery cũ. Usage được checkpoint trước structured và vẫn VERIFIED ở cả bốn lỗi envelope tổng hợp. Xem offline-http.json cho ví dụ loopback.
