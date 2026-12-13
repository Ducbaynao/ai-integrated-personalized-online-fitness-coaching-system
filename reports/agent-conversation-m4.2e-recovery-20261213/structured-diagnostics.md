# Diagnostics recovery-v1

diagnostics.py dùng model Pydantic gốc và kiểm tra quy tắc v2, v3 tại QA. Các nhánh kiểm tra định danh lỗi tại điểm phát sinh. Kết quả qua kiểm tra vẫn phải qua checked gốc và bằng nhau. Khi thay phiên bản gốc, hash policy thay đổi, phải đối chiếu lại quy tắc. Không đổi HTTP lỗi công khai.

Issue.record gồm stage, category, code, rule, path, slotIndex, expected, actualType và recoverable. Path chỉ chứa tên trường schema hoặc chỉ số, tên lạ thay bằng *. Không ghi input, Pydantic context, raw response, exception, headers hoặc key. Chỉ lấy enum, flags, tên slot thuộc allowlist, số lượng slots/missingInformation/availability khi đọc được. Giữ usage_usd_nanos trước validation. Bản ghi ghép với run_id, case_id, model, prompt_version, schema, hash request/prompt/context/response, status HTTP và provider, ms, reported_input/output/total và reserved trong SQLite. Không giả lập giá trị chưa biết.

|Tầng|Mã|
|---|---|
|JSON|INVALID_JSON, DUPLICATE_JSON_KEY, OUTPUT_SIZE_LIMIT|
|Schema|SCHEMA_TYPE_ERROR, SCHEMA_REQUIRED_FIELD, SCHEMA_EXTRA_FIELD, INVALID_ENUM, INVALID_SLOT|
|V2|DUPLICATE_SLOT, INVALID_EVIDENCE, UNSUPPORTED_REFERENCE, INVALID_NUMBER, INVALID_AMOUNT, INVALID_TIME, INVALID_DATE, CLARIFICATION_CONFLICT, MISSING_INFORMATION_CONFLICT|
|V3|INVALID_RELATIVE_WEEK, INVALID_WEEKDAY, INVALID_DAY_ORDINAL, INVALID_SESSION_ORDINAL, INVALID_PLAN_WEEK_ORDINAL, INVALID_AVAILABILITY, AVAILABILITY_CONFLICT, AVAILABILITY_EVIDENCE_MISMATCH, EXPLICIT_ACTION_CONFLICT, INCONSISTENT_NEGATION|
|Diễn giải QA|INCONSISTENT_CORRECTION khi slot correction true nhưng tổng false|
|Hệ thống|INTERNAL_VALIDATOR_ERROR, VALIDATOR_DRIFT, INTERNAL_RUNNER_ERROR, REVOKED và mã HTTP, usage, model của Responses|

Chỉ lưu projection hợp lệ, bỏ evidence và lọc giá trị ngoài danh sách, số hoặc câu tổng hợp. REDACTED có thể làm giảm điểm khi model dùng đồng nghĩa chưa biết. Không chuyển bất kỳ kết quả nào vào workflow. evaluate.py xác minh seal trước đọc, giữ stage của ledger riêng với validation_stage.
