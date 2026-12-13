# Câu 2 • Điều tra validation

[Phiên gốc](q2-live-result.md) trả HTTP 200, model và usage hợp lệ, JSON qua schema, sau đó dừng ở analysis_incomplete. Bằng chứng xác nhận validator cũ gộp bốn nhánh và runner không lưu các cờ để phân biệt. Prompt cũ chỉ hướng dẫn chung về mơ hồ, không định nghĩa đủ missingInformation hay quan hệ giữa các cờ. Không thể suy ra nhánh lịch sử, slot, intent hoặc lỗi hiểu phủ định từ 235 token. Không có lần gọi lại trong lượt sửa.

|Điều kiện|Mục đích|Hợp lệ|Không hợp lệ|Prompt v1|Schema v1|Xử lý v2|
|---|---|---|---|---|---|---|
|Số slot|Giới hạn kích thước|≤32|33|Không|Chỉ array|too_many_slots|
|Số mục thiếu|Giới hạn kích thước|≤24|25|Không|Chỉ array enum|too_many_missing_fields|
|Thiếu dữ kiện cần thiết|Yêu cầu hỏi lại|Có thiếu và true|Có thiếu và false|Không rõ|Không ràng buộc chéo|missing_requires_clarification|
|Intent UNKNOWN|Không đoán hành động|true|false|Chung chung|Enum và bool độc lập|unknown_requires_clarification|
|Domain UNKNOWN|Không tự mở rộng|true|false|Không|Enum|domain_requires_clarification mới|
|Slot cần hỏi|Nhất quán hai cấp|true ở cả hai|Chỉ slot true|Không|Bool độc lập|slot_requires_clarification|
|Trùng slot|Không đếm hai lần|Khác scope hoặc polarity|Trùng bộ bốn|Không|Không|duplicate_slot|
|Evidence và confidence|Truy nguồn|Trích đúng, 0–1|Bịa hoặc vượt miền|Có trích dẫn|Kiểu dữ liệu|invalid_evidence hoặc invalid_confidence|
|Số, lượng, tham chiếu, ngày, giờ|Không bịa dữ kiện|Số hợp lệ, nguồn khớp|Lượng âm, sai đích, suy giờ|Một phần|Chuỗi|invalid_number, invalid_amount, invalid_reference, invalid_date, invalid_time|
|Trường ngoài contract|Giới hạn output|Tên được phép|Tên lạ|Không liệt kê|Cấm trường lạ|unsupported_field|

Các mã bảng có tiền tố analysis_. JSON schema giữ nguyên để tương thích, quy tắc chéo do validator kiểm. Prompt v2 nêu rõ giới hạn và phân biệt dữ kiện hiện tại với dữ kiện thực thi. Việc này không đảm bảo Luna sẽ trả đúng trong lượt mới.

Phân tầng lỗi theo thứ tự HTTP → provider → JSON → schema → contract → đối chiếu semantic → evaluator. HTTP 200 không chứng minh semantic đúng. Schema hợp lệ nhưng contract sai vẫn dừng. Lỗi ngữ nghĩa của output đã qua contract chỉ được chấm riêng. Lỗi dữ liệu đầu vào của evaluator không phải lỗi model.
