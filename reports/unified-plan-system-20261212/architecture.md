# Mô hình và quyết định

Planner dùng UUID chủ sở hữu, version và days theo số 1–30 hoặc ISO cho DATED_RANGE. Khóa thao tác theo học viên. Một selection hiện hành, tháng lưu snapshot độc lập. Mỗi ngày chứa bài tập và bữa ăn tùy chọn. meals là danh sách có thứ tự, rich nutritionDay giữ items theo mealId. Sửa món qua form tách từng item, xóa số liệu không còn căn cứ. Giờ gợi ý khác giờ đã ghi.

Đề xuất chung dùng PLAN_RANGE_CREATE với nutritionPlan lồng trong payload, cùng period, kiểm tra hai phần trước khi chuyển thành một lệnh lưu planner. Từng generator chỉ nhận nhiệm vụ chuyên biệt. Khi thêm lịch tập vào draft thực đơn, commit revision chuyển loại header sang PLAN_RANGE_CREATE trong transaction. Lịch sử payload cũ vẫn tồn tại. Cần kiểm tra thêm cách hiển thị revision cũ sau chuyển loại.

Apply có startDate dùng REPLACE_ALL và replaceConfirmed. Các client cũ chỉ gửi FULL_RANGE khi dịch ngày phải cập nhật để tránh ghi vượt xác nhận cũ. Replay trả receipt đã ghi. Các API không có startDate giữ quy ước legacy.

Đề xuất chưa đủ hai phần vẫn ở NEEDS_INPUT. Phần tập đã có được giữ qua lỗi tạo bữa, kiểm thử xác nhận chỉ gọi lại bộ sinh thực đơn. Lượt cập nhật chính draft chỉ có một thẻ thao tác, các lượt trước giữ nội dung lịch sử. Trong trường hợp nhiều draft mở hoặc không xác định duy nhất món/ngày, hệ thống yêu cầu làm rõ. Không tự suy diễn một yêu cầu sửa thành quyền thay đổi bản đã lưu.

Khi thêm bữa phụ sau tập bằng câu có ngày và lượng cụ thể, dùng giờ kết thúc ước tính cộng 15 phút làm gợi ý, dời thêm từng 15 phút khi trùng giờ bữa khác. Không tự đặt giờ chính thức và không tự chuyển sang ngày khác. Kiểm tra lại món bằng dịch vụ dinh dưỡng trước khi tạo revision.
