# Kiểm thử offline • 13/12/2026

Phản hồi A–K do test tổng hợp, không phải nội dung OpenAI. Tất cả assertion qua. Mã lỗi contract có tiền tố analysis_.

|Ca|Kết quả mong đợi và quan sát|
|---|---|
|A|UPDATE, 3 buổi, phủ định tạ, có dây, đính chính, không thiếu. Hợp lệ|
|B|missing_requires_clarification|
|C|unknown_requires_clarification|
|D|UNKNOWN có hỏi lại, hợp lệ về contract, semantic_intent khác fixture|
|E|too_many_slots với 33|
|F|too_many_missing_fields với 25|
|G|slot_requires_clarification|
|H|Qua cấu trúc, semantic_conflicting_frequency khi 3 và 4 đều hiện hành|
|I|Qua cấu trúc, semantic_negated_equipment_present|
|J|RESISTANCE_BAND được giữ đúng nguyên văn. Tên BAND trong fixture lịch sử vẫn khác khi so khớp chuỗi|
|K|Có hỏi lại nhưng liệt kê goal và startDate không liên quan, semantic_unexpected_missing|

Với K nếu cờ hỏi lại false thì bắt ở B. Không xóa kế hoạch thiếu, không sửa giá trị sai của model. Các cờ semantic là đối chiếu với fixture, không đảm bảo hiểu mọi cách diễn đạt.

AI Service python -m pytest 373 PASS, 1 SKIP, 2 cảnh báo thư viện. Ruff PASS. FastAPI OpenAPI 3.1.0 và route QA PASS. npm run validate:contracts PASS OpenAPI, 14 schema, 52 fixture. git diff --check PASS, cảnh báo CRLF kế thừa. Log tại services/backend/target/q2validationv2-python.log và q2validationv2-contract.log.

Maven offline UTC Testcontainers AiPlanRangeAcceptIntegrationTest#ambiguousReferenceOrAvailabilityCannotChangePlan 3 PASS. Hai câu bận/rảnh và một tham chiếu món mơ hồ đều hỏi lại, rev 2 → 2 và fingerprint không đổi. Không chạy toàn Backend/Mobile. Câu 1 mock kiểm đôi tạ, kg, số lượng, buổi tối không giờ cụ thể và cờ sai domain BOTH. Không gọi live.

Preflight run_q23_v2.py --check xác minh 3 hash và stop. MockTransport với kiểm tra thật các hash qua 5 kịch bản, 4 POST tuần tự hoặc dừng ở lỗi 503 tại vị trí 1, 2, 3, 4. Không có thư mục phiên live v2. SHA256 dataset CV-13 685409d4fc2b9c581634f26ce63141995818530d01ed03504af920667a8c2cfa và M0 2dd03465ca7834e688da124164d8e67a5108bb33f9a55dbda8e07dab4b3467fa giữ nguyên.
