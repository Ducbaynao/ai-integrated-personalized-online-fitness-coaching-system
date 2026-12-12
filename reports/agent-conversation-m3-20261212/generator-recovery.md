# Phục hồi

Kiểm tra đúng khóa ISO, date, meals, items và giờ của từng ngày. Chỉ dùng lại menu cùng kỳ, revision và trạng thái hợp lệ khi không đổi ràng buộc ăn. Thiếu phần ăn giữ phần tập PASSED và NEEDS_INPUT với PARTIAL_GENERATION. Retry phần ăn dùng nhánh nutrition và commitCombinedRevision. Không lấy 12 ngày ghép bừa với 2 ngày bịa. Đơn vị tái sinh hiện là phần ăn trọn kỳ, không phải từng món hoặc từng ngày. Khi bổ sung tập vào menu, giữ cùng draft, truyền preferences đọc từ câu bổ sung. Lỗi workout giữ cơ chế receipt FAILED và RangeAttempt của M1. Không tự retry ngoài ngân sách.

Thử lại truyền tải dùng cùng operation key. Thử lại sinh sau lỗi là lượt mới, cùng draft. Version và quyền kiểm tra lại khi commit. Cần bổ sung đối chứng hủy khi provider đang trả nửa menu và retry sau thay đổi hồ sơ. Chưa xác minh mọi nhánh lỗi thật của provider.
