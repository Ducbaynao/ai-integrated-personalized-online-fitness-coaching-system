# Hợp nhất theo field

QaEvidence chuyển PlanReply và PlanTime sang tên chuẩn. QaMerge đối chiếu với Fact đã được ContextInterpreter kiểm evidence, quyền scope và snapshot. Evidence lưu candidate hai nguồn, giá trị trước, confirmed, danh sách phủ định, correction, phương pháp, lý do và kết quả. Không tạo confidence. Evidence là metadata theo lượt, không lưu bản sao văn bản model.

|Nhóm|Nguồn, quy tắc|
|---|---|
|intent, domain|Mode và domain riêng trong Memory. Xung đột cần hỏi.|
|goal, location, frequency, minutes|Gộp trùng, giữ giá trị độc lập. 1–7 buổi, 15–180 phút. Xung đột đơn trị không chọn ngẫu nhiên.|
|days, date, endDate|PlanTime hoặc semantic, không dùng window. Kết thúc tính bao gồm ngày đầu. Spring giữ mốc ISO.|
|time, window, weekday, busy, free|Giờ riêng với buổi. Thứ không tập là busy. Trùng free/busy yêu cầu xác nhận.|
|equipment, count, kg|Đối chiếu thiết bị, không khôi phục tạ bị phủ định. Gỡ thông số phụ thuộc khi không có tạ.|
|allergy, diet, avoid|Bảo toàn ràng buộc. Lỗi an toàn không được lấp bằng nguồn yếu.|
|day, session, meal, food, grams, volumeMl, portions|Ordinal và đơn vị tách biệt. Tên món đi theo fact được kiểm và resolver cũ. Không tự sinh ID.|
|keep|Giữ giới hạn trong memory hiện hành, yêu cầu làm rõ khi bị từ chối.|

Giữ confirmed nếu thiếu đính chính rõ. Giá trị phủ định lưu trong denied. Context theo chat, actor, subject và signature nguồn. Khi nguồn thay đổi, bỏ memory lỗi thời. Đổi lựa chọn loại dữ liệu gắn draft, giữ riêng yêu cầu đổi buổi/giờ do người dùng vừa nêu để phân giải lại. Khóa phiên, version và kiểm tra lại quyền trước ghi preview vẫn hoạt động.

Giới hạn còn lại gồm phân giải đồ ăn và lựa chọn phức tạp theo cơ chế QA cũ. Chưa có luồng ghi confirmed từ một thao tác xác nhận sản phẩm mới. Kiểm tra bảo toàn confirmed dùng state được cấp trong kiểm thử.
