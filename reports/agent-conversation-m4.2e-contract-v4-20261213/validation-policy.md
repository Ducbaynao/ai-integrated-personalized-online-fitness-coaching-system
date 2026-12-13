# Bốn tầng

1. Fake mô phỏng HTTP, kiểm model, completion, tier, usage, tổng, giới hạn, JSON và khóa trùng. Dừng ngay nếu gặp lỗi kỹ thuật, ID, command, tool hoặc lỗi chưa phân loại. Không retry. Không lưu raw vào diagnostic.
2. Strict schema và version. SCHEMA_FAIL ghi đường dẫn lọc tên và loại lỗi.
3. CONTRACT_FAIL khi sai chuẩn hóa, bằng chứng, mâu thuẫn, đơn vị hoặc thiếu cờ hỏi lại. Bỏ đầu ra lỗi. CONTROLLED dừng sau ba lỗi schema/contract liên tiếp. Đầu ra hợp lệ nhưng sai nhãn là SEMANTIC_FAIL, không tăng chuỗi lỗi kỹ thuật. Lỗi không rõ nguồn ghi UNKNOWN, cần người đánh giá phân xử MODEL, SCHEMA, VALIDATOR, MAPPING, CONTEXT, TARGET hoặc BUSINESS. Không coi mọi phản hồi bị loại là lỗi model.
4. Spring giữ quyền resolve target, context, permission, revision, confirmation và transaction. Runner không có writer. Hỏi lại nếu UPDATE thiếu đích, nếu không chắc, khi có hạn chế suy ra hoặc dữ liệu mâu thuẫn. Pending không phải quyền thao tác.

Giới hạn offline gồm global stop bằng callback, quota trong bộ nhớ, không có ledger bền hay transport live. Cần kiểm tra độc lập cơ chế khóa bền trước khi chạy thật.
