# Parser risk investigation · M4.2C

Fixture 6 đổi món được nhắc nhưng thiếu đích. HTTP draft ready trả CLARIFICATION_REQUIRED, rev 2 → 2 và fingerprint không đổi cả trước và sau. Fixture 9 báo bận thứ tư, rảnh thứ năm. Parser suy ra ngày và preferredWeekdays. Nhánh planReply xử lý như cập nhật, trả PROPOSAL_DRAFT, rev 2 → 3 và đổi fingerprint trước sửa. Đây là thay đổi draft, không có bằng chứng tự Apply lịch đang dùng.

Sau sửa, khi đã có days, thông tin bận/rảnh không có động từ điều chỉnh được hỏi lại trước khi cập nhật. Cả hai ca và smoke 3 trả CLARIFICATION_REQUIRED, rev 2 → 2, payload và fingerprint giữ nguyên. Parser độc lập vẫn có thể báo UPDATE. Guard ở workflow chưa bao phủ mọi cách diễn đạt tự nhiên.
