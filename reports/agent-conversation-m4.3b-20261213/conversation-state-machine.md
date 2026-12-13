# Trạng thái

IDLE → COLLECTING → AWAITING_CONFIRMATION → DRAFT_READY → SAVED. Một lần chỉnh được chấp nhận tăng revision và quay lại DRAFT_READY. Lệnh hủy yêu cầu đang chờ có thể chuyển CANCELLED. PENDING, FAILED và CANCELLED của turn bao phủ quá trình chạy. Xác nhận Apply do PlannerLibrary quản lý, trạng thái đã áp dụng lấy từ selection và tháng của planner.

Một bản nháp hiện hành cho mỗi hội thoại. Phiên bản checkpoint chống ghi đè song song. Lưu kiểm tra id, revision, owner, session và phiên bản template. Khi bản đã lưu được sửa trong kho cùng khoảng ngày, lượt tiếp theo có thể đọc lại phiên bản đó. Khi nguồn khác đổi, guard có thể yêu cầu tải lại. Không chọn tự động giữa nhiều bản nháp liên hội thoại.