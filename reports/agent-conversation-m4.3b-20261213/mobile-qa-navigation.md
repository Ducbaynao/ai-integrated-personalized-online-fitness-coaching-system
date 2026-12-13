# Điều hướng

Màn chat giữ nguyên composer và menu. Khi kết thúc lượt, QaDraft đọc trạng thái theo conversationId, hiển thị nút xác nhận hoặc card. Chi tiết dùng DatedRangeCalendar và PlannerDaySummary trong modal. Đóng modal trở về chat. Kho dùng PlannerLibrary và PlannerDayEditor. Dashboard dùng HomeScheduleTimeline. Cá nhân hóa dùng ReadOnlyScheduleCalendar và PlannerDaySummary. Hai màn lịch thu gọn chỉ đọc lịch QA theo tháng, không mount tài khoản thường.

Sau Apply lấy ngày đích mở Cá nhân hóa. Menu lịch sử khôi phục chat sau đăng nhập lại trong cùng runtime. Chưa đo cuộn, bàn phím hoặc lifecycle trên điện thoại.