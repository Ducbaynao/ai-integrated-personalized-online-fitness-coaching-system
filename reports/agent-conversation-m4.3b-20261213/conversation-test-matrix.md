# Kịch bản A–R

Mức đánh giá là API trừ khi ghi riêng. Không cộng các lần lặp vào tổng suite. Bằng chứng cục bộ services/backend/target/43b-final.log, ia-run-2d502692cd.

|Ca|Kết quả|Quan sát|
|---|---|---|
|A|PASS|Chuỗi bảy câu, thử Đồng ý, Xếp lịch đi, Tạo đi, Ok, Dong y, Chốt nhé. 35 ngày, 20 buổi, 4 mỗi tuần, không thứ tư, 5 kg, 90 phút. Gửi lại không thêm bản|
|B|PASS|Một câu đủ dữ kiện vào thẳng bước xác nhận|
|C|PASS với dữ kiện bổ sung|Một bản 14 ngày gồm 8 buổi, 42 bữa. Khi thiếu thời lượng, tần suất, ngày bắt đầu cần bổ sung|
|D|PASS|Thực đơn chay 9 và chín ngày. GET 9 ngày, thử chỉnh sáng ngày 3 qua adapter|
|E|PASS|19h chỉ đổi ngày chứa buổi đầu|
|F|PASS|07:30 bữa sáng ngày thứ ba|
|G|PASS|Thêm trứng rồi bỏ sữa chua và giữ yến mạch|
|H|PASS|4 xuống 3 buổi, 15 buổi qua năm tuần|
|I|PASS|Whey và quay lại giữ nguyên đối tượng và revision|
|J|PARTIAL|Hai chat có ID khác nhau. Chỉnh buổi 2 lúc 6h rồi 6h30 trong chat phải không đổi chat trái. Hỏi chọn nhiều draft bằng lời trong một chat chưa có|
|K|PASS|Save lặp, một template version 1 đủ 35 ngày, đọc lại, PUT sửa tên ngày và GET kiểm tra|
|L|PASS API|Dịch thêm một ngày bị 409, thêm bảy ngày thành công, replay không trùng. GET hai tháng xác minh giờ. UI thiết bị NOT RUN|
|M|PASS|Giữ lock catalog, quan sát truy vấn đang chờ, hủy qua HTTP, nhả lock. Turn CANCELLED, checkpoint nguyên vẹn|
|N|PASS|Timeout phía client sau gửi. Replay operationKey, turnId giữ nguyên, revision 1|
|O|PASS API|Vé hết hạn nhận 401, vé mới cùng actor đọc cùng draft sau restart|
|P|PARTIAL|Kiểm 409 khi Save revision cũ và PUT template version cũ. Chưa ép hai lượt sửa draft khác nhau cùng commit|
|Q|PASS mẫu đã thử|Đừng tạo vội, không lưu, đừng áp dụng, không muốn đổi buổi thứ hai. Đính chính 3 buổi và bỏ tạ trước khi tạo|
|R|PARTIAL|Đã kiểm tra qua HTTP, adapter và Jest từng đoạn. Chưa chạy liên tục trên điện thoại|
