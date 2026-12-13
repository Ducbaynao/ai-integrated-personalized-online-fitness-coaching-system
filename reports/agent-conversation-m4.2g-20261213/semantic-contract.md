# cv13-context-qa1

POST /internal/v1/workflows/intent/interpret/context chỉ trên FastAPI test host, nội bộ có xác thực. [Schema đầu vào](request.json), [đầu ra](response.json), [ví dụ](fixture.json), [kết quả](answer.json). V3 /interpret giữ nguyên. Không đăng ký endpoint mới trên app chính.

Snapshot gồm message tiếng Việt, timezone, ngày Spring đóng băng, domain, pending, waiting, confirmed, temporary, loại và phạm vi đích, số lượng draft theo nhóm, reference dạng phân loại. Không truyền lịch sử, định danh hay revision. Host chỉ nhận câu tổng hợp. Không dùng cơ chế lọc chuỗi để bảo đảm ẩn danh dữ liệu người thật.

Kết quả chứa intent, domain, operation, target, reference, scope, facts, constraints, preserved, changes, conflicts, missing và clarify. Một Fact gồm name, value, evidence đã chuẩn hóa không dấu, source DIRECT/NORMALIZED/DERIVED, confidence và cờ phủ định, đính chính. Có thể lặp key. Confidence 1 của fake chỉ biểu diễn khớp luật. Không phải độ tin cậy model. Evidence cờ và loại thay đổi do luật quyết định, chưa phải đánh giá độc lập.

Provider giả trả kết quả rules. checked kiểm Pydantic, envelope, đối chiếu lại facts theo luật và evidence. Field không đủ confidence hoặc không chứng minh được bị loại riêng, các trường hợp lệ vẫn còn. Thiếu cấu trúc bắt buộc thì loại cả envelope. Spring kiểm thêm phiên bản, scope, confidence và evidence. Không có đường thực thi hay trường target ID. Đầu ra lỗi không thành workflow.

Các thay đổi đồng thời nằm trong changes theo mệnh đề, chưa liên kết đầy đủ lượng và món trong câu nhiều hành động. Spring hỏi ưu tiên và giữ blocker, không tạo draft. Schema chưa đủ cho provider thật nếu giữ điều kiện khớp chính xác toàn bộ luật.
