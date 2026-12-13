# Giao dịch

Bỏ LOCK TABLE SHARE trong QaPreview. epochs.sql chỉ cho DB QA. Trigger trên 17 nguồn tăng phiên bản theo actor/subject cho quyền, hồ sơ và kho, theo chat cho lượt, pending, draft, theo run cho vòng đời. Thu thập cả OLD và NEW. Chụp epoch, thả kết nối trước HTTP. Transaction ngắn đọc lại hàng epoch theo thứ tự FOR SHARE, kiểm snapshot, quyền, run, pending, deadline, latest turn và CAS state. Kiểm lại trước commit.

Lượt đầu gộp run và chat vào actor khiến 0/2 preview cùng tài khoản được ghi. Sau tách, 2/2 khác user trong 750 ms và 2/2 cùng user trong 781 ms. Thời gian cả cặp HTTP gồm DB và fake, không phải thời gian chờ khóa thuần. Trigger chặn trước insert cho phép NOWAIT trên subject khác, từ chối trên subject đang ghi. Hai replica và hai worker qua kiểm request trùng + hủy. Không sleep làm bằng chứng race.

Đổi lựa chọn, tin kế và hủy qua chat. Revision, thay liên kết, tombstone, period, grant, kết thúc quan hệ, thiết bị, mục tiêu qua SQL. Allergy là cột QA. Pending hết hạn chạy ở H. Chưa kiểm mọi writer ngoài 17 bảng, TRUNCATE, thay đổi sau commit trước finalize, token hết hạn giữa lượt hoặc tải nhiều tenant. Không mở ra production.
