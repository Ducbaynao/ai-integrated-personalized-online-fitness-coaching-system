# CV-13 IN_REVIEW

M4.2F chỉ offline. [Tổng quan](implementation.md), [đo lường](evaluator-audit.md), [test](regression-results.md). Chuỗi SHA256 1c0941ba98db85a392147df9a18e2e87a0005c516f4f09d5171e0c1e86c6b49d khóa trước khi chỉnh luật. Không tái sử dụng phê duyệt live.

Có thể lên kế hoạch M4.2G QA tách biệt. Còn ba bước trước kiểm thử điện thoại ở chế độ QA.

1. Hoàn thiện contract nhiều giá trị và target con, nối snapshot PendingPlan với adapter trong test host. Chốt review nhãn và câu hỏi.
2. Kiểm thử xuyên Spring → FastAPI → Spring bằng fake, gồm đổi revision, thu hồi quyền, hết hạn, replay, nhiều draft và không mutation. Xác minh độ trễ cùng chính sách bảo mật.
3. Sau phê duyệt riêng, chuẩn bị runtime QA và bundle trỏ đúng địa chỉ, kiểm tra request và kịch bản UAT. Muốn thấy phản hồi thay đổi cần thêm quyết định bật nhánh tương tác QA, vì SHADOW chỉ quan sát.

Chưa làm ba bước này. QA45 UNKNOWN. Không có căn cứ chuyển production hay đánh dấu Device UAT.
