# Quy tắc điều phối

SQLite synchronous FULL. Một dòng count giữ đủ 3.248.000 nano-USD cho cả cặp. Thứ tự, digest, khóa unique, số dòng, trạng thái và tổng tiền cùng kiểm trong BEGIN IMMEDIATE. reserved bền vững trước khi chờ khóa gửi riêng. Kiểm lại dưới khóa, commit in_flight trước HTTP. Quyền một lần gắn với stage, digest và deadline. Giữ khóa tới lúc lưu completed. Chưa hoàn tất thì không cho phép gửi tiếp.

Khi crash, không chạy live lần thứ hai. Người vận hành dùng stop kèm digest đã duyệt để seal rồi replay cùng digest. reserved thành stopped, in_flight thành unknown_usage ngay cả khi crash trước byte đầu. Không hoàn dự phòng. Giữ marker và thư mục. Nếu bị khóa DB thì ngừng, đợi giải phóng và chỉ xử lý seal. Không sửa history. Sealed là trạng thái ứng dụng, không bảo vệ khỏi người có quyền sửa file.
