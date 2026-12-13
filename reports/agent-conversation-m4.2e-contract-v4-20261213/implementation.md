# CV-13 · M4.2E · 13/12/2026 · IN_REVIEW

Phạm vi QA độc lập. Không đăng ký route FastAPI, không gọi Spring, không sửa A–E. contract.py dùng lại kiểu và kiểm tra nền v2/v3. language.py chuẩn hóa theo bằng chứng. offline.py chỉ nhận Fake. compare_v4.py tách bảng điểm và E2. pilot.py dùng snapshot giả. [Kết quả](regression-results.md).

|Ca đã gửi ở v3|Ranh giới gây lỗi|Xử lý offline|
|---|---|---|
|QA02|V3 thiếu cường độ và quay lại tập, scorer không tính goal chứa nhẹ|Thuộc tính riêng, không đặt mục tiêu|
|QA10|READ KNOWLEDGE mất chủ đề khi so với nhãn MEALS|Quy đổi có điều kiện khi chấm|
|QA01|Window bắt buộc thứ dù chỉ có tần suất|Cho phép thứ null|
|QA04|Validator không phân biệt dấu hiệu hạn chế với bận cả ngày|Suy luận cần hỏi lại|
|QA18|indexed yêu cầu chữ thứ|Cùng bộ chuẩn hóa cho evidence, ordinal, E2|

UNKNOWN gồm nguyên nhân lần QA02 đầu tiên, giá trị và evidence cụ thể bị loại ở QA01/04/18, tỷ lệ chấp nhận và chất lượng V4 live. Không tái dựng phản hồi. Các ví dụ V4 là fixture, không phải kết quả Luna.

## SHA256 trước và sau trùng nhau

- reports\agent-conversation-m4.2e-20261213\evaluation-manifest.json — 5b8e31cb4686d7ec7bb90afe85c244efa46e61cf8ea3cc9d42a8d2df7d0c9a50
- services\ai-service\target\cv13-m42e-first20\session.db — d805d5f85e6294ca4862e5a988ac26e8916b449a52a2946c4e5e1b0443bb15d2
- services\ai-service\target\cv13-m42e-recovery-v1\session.db — 1655c7471fc2e6f2d71447a5b436ae73a19e583864889168ff831e19f65a06cd
- reports\agent-conversation-m4.2a-20261212\model-evaluation-dataset.json — 685409d4fc2b9c581634f26ce63141995818530d01ed03504af920667a8c2cfa