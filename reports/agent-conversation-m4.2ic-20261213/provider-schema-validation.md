# Kiểm tra schema

[Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) và [count API](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count). Proposal 7 thuộc tính, Observation 5, Change 4. Object gốc, array, object con. Mọi field bắt buộc, additionalProperties false, không nullable. Enum cố định, chuỗi và boolean. Kiểm $ref nội bộ, độ sâu, kích thước, từ khóa cho phép. Giữ prompt và schema I-B. Không gửi label.

model, instructions, input JSON tiếng Việt UTF-8 và text.format json_schema strict dùng chung. Chỉ generation có store=false, max_output_tokens=2400 và service_tier=default. [Manifest](execution-manifest.json) khóa 40 SHA256 theo JSON sort_keys, không khoảng trắng. Kiểm evidence, phủ định, đính chính, mỗi change có nguồn và đích nằm trong evidence. Nhiều thao tác được giữ. Schema chưa có slot ordinal riêng. Không coi thiếu ordinal là bằng chứng riêng về model.

PROVIDER_ACCEPTANCE_NOT_VERIFIED. Sau duyệt, IB01 là lượt kiểm thật đầu tiên ngay trong quota. Dừng ngay nếu HTTP từ chối hoặc count lệch usage. Không gọi thử ngoài manifest.
