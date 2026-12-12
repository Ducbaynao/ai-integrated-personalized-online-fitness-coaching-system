# CV-10

PlanIntent nhận buổi tập đầu/thứ n. ScopedPlanEdit làm việc trên bản sao sau kiểm validatedRevision. Duyệt ngày theo ISO, bỏ ngày nghỉ và ngày không có bài. Nhóm bài cùng giờ thành buổi theo cấu trúc hiện tại. Chọn theo thứ tự ngày và giờ, cập nhật các bài trong nhóm, giữ itemId. Từ chối đích không rõ, trùng buổi, trùng giờ ăn đã chọn và buổi vượt nửa đêm. Khi thiếu duration, kiểm tra tối thiểu một phút, chưa thể đảm bảo khoảng thực tế. Không phân biệt được hai buổi có cùng giờ và không có sessionId riêng.

Hỗ trợ đổi giờ buổi, ngày, tuần thứ n và tất cả buổi, nghỉ ngày cụ thể, giảm hiệp khi xác định duy nhất bài phù hợp. Đổi giờ theo slot có mealId, từ chối nhiều bữa cùng slot nếu chưa rõ. Giữ gợi ý tách khỏi giờ EDITED. Đổi món theo tên duy nhất và ngày, giữ các món khác, chạy lại dịch vụ kiểm tra dinh dưỡng. Dùng validator lịch tập và CAS trước commit. Không thay preferredTime khi sửa cục bộ. Không tự lưu hoặc Apply.

Giới hạn còn lại gồm thay hoặc thêm bài mới theo catalog, di chuyển buổi giữa hai ngày, xóa món cuối, thêm món tùy ý, thay toàn bộ bữa theo mô tả tự do và giải quyết đại từ nhiều lượt. Các trường hợp chưa xác định không được tính PASS.
