# Chứng cứ race trên JAR

[Log bổ sung](extra.txt). Dùng POST turns thật với fake chờ asyncio.Event trước khi trả. Worker chỉ giữ lượt đầu để tin kế tiếp có thể hoàn tất. Request từ B vào chat của A trả 403.

|Ca|Kích thích và xác minh|
|---|---|
|Đổi lựa chọn|POST giáo án tăng cơ trong lúc chờ. Kiểm UUID khác, version 3, không trả 08:00 cũ|
|Trùng operation key và hủy|Hai JVM cùng PostgreSQL, cùng turnId, lượt sau hủy qua API, state version 1|
|Thu hồi riêng|SQL revoke WORKOUT_PLAN, quan hệ còn ACTIVE, không ghi preview|
|Kết thúc riêng|Cấp grant mới trước ca, SQL kết thúc quan hệ, không revoke đồng thời|
|Mục tiêu, thiết bị, period|SQL trên bảng nghiệp vụ test khi request đang chờ, không preview|
|Dị ứng|SQL trên cột tổng hợp qa_actor.allergies, chưa chứng minh dữ liệu dị ứng sản phẩm|
|Revision|SQL thêm revision 2 và đổi header, state cũ không bị ghi đè|
|Thay thế và xóa|SQL chuyển liên kết conversation hoặc tombstone kèm erasure request. Không xóa vật lý|
|Sau kiểm cuối|Trigger và pg_locks, xem [hàng rào](transaction-safety.md)|

Các thay đổi SQL không phải endpoint nghiệp vụ. M4.2H chạy lại có revoke qua use case kèm kết thúc quan hệ, expiry PendingPlan, deadline, tin tiếp. Không gộp những ca này với số ca JAR. Chưa có test hai tiến trình FastAPI cùng infer một turn. Không kiểm toàn bộ bảng trong từng race.
