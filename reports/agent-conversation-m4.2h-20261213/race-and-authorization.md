# Kiểm tra cạnh tranh

Latch asyncio trong FastAPI giữ lượt thật từ Spring, kiểm entered rồi mới gây biến động và release. previewApi và previewPermissions dùng PostgreSQL Testcontainers. Không dùng sleep làm bằng chứng. Kiểm kết quả không chứa giờ cũ, bộ đếm stale hoặc không có state và fingerprint nghiệp vụ trước nhả / sau hoàn tất. Không bao gồm log, turn và checkpoint QA trong khái niệm bất biến nghiệp vụ.

|Tình huống|Kích thích|
|---|---|
|Tin tiếp, hủy, chuyển chat|POST lượt khác, kiểm chỉ số cuối và epoch|
|Trùng operation key|POST lặp khi đang giữ lượt revision, kiểm không thêm lần interpret. Replay sau hoàn tất kiểm cả nội dung|
|Revision, tách, thay, xóa|SQL trên draft thật, kể cả erasure request và erased_at|
|Chọn khác|SQL thay selected và step trong state QA|
|Pending hết hạn|SQL lùi created_at của PLAN_SOURCE|
|Thu hồi trainer|revoke qua use case và kết thúc quan hệ bằng SQL|
|Đổi period|SQL thêm thời kỳ tự quản|
|Deadline|Giữ latch đến khi request hoàn tất do timeout|

Không phải mọi sự kiện cạnh tranh đều qua endpoint nghiệp vụ. Tách và thay bằng đổi liên kết, không phải xóa cứng. Thu hồi và kết thúc quan hệ được kiểm chung. Chưa chứng minh mọi interleaving giữa kiểm quyền cuối và ghi state. Chưa có bằng chứng stress đa replica.
