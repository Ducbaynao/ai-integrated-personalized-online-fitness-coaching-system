# CV-11

StudentChatbotTabScreen giữ một card theo draft, bỏ nhãn provenance trùng title, tách tin lịch sử khỏi nội dung bản mới, chặn form khi chờ chat. Khi focus lại, xóa cache draft trong màn và đọc lại. Phản hồi cũ không được ghi đè revision cao hơn. Giữ khóa theo authEpoch và capabilityEpoch cùng cơ chế operation key có sẵn. chatbotPresentation chọn view đủ mới, phân biệt đang tạo/cập nhật/thử lại. rangeClarification diễn giải lỗi provider, deadline và output. Không thay font hay thiết kế popup. Đã đối chiếu Expo SDK 58 và reference GymStar.

Cần thử thiết bị với hai tài khoản và mất mạng. Chưa thêm cơ chế push cập nhật từ thiết bị khác. Refresh dựa trên focus, turn và conflict. Không khẳng định hết mọi trạng thái loading.
