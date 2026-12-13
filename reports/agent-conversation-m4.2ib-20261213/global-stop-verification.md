# Kiểm soát liên tiến trình

test_ib_ledger.py dùng spawn. Hai worker tranh một lượt chỉ một thành công. Dừng từ process khác chặn worker cũ. os._exit sau reserve, sau ghi count và sau đánh dấu generation giữ khoản dự phòng khi process khác mở lại. Mô phỏng crash tại ranh giới trạng thái, chưa giết process ngay sau nhận gói HTTP.

Giả lập HTTP 400, 429, 500, timeout, usage thiếu, âm, boolean, vượt trần, sai model, tool, bịa ID, quá kích thước, revoke trong lúc chờ và late completion. Hash request đổi, capability sai và manifest sai bị chặn. Stop trước generation chặn request thứ hai. Chưa chứng minh không có cửa sổ giữa commit quyền dispatch và gửi byte đầu tiên. Không tuyên bố có thể hủy request đã rời máy. Phải xử lý và kiểm thử thêm trước live.
