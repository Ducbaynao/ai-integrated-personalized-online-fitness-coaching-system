# Thời lượng

PlanTime lấy days khi có bằng chứng và không mâu thuẫn, giới hạn 1–90. Không phụ thuộc fresh. Không biến tháng thành 30 ngày. Không lấy ngày thứ mấy, số buổi hoặc số phút làm thời lượng. Không tạo ngày bắt đầu mặc định.

|Tình huống|Kết quả kiểm tra Java|
|---|---|
|Lập kế hoạch tập 2 tuần|14 ngày|
|Xây dựng lịch tập 1 tháng|Hỏi mốc tháng, chưa có days|
|Chương trình tăng cơ 6 tuần|42 ngày|
|4 buổi trong 3 tuần|21 ngày, frequency 4|
|45 phút trong 2 tuần|14 ngày, minutes 45|
|Buổi tối trong 5 tuần|35 ngày, EVENING|
|Không phải 5 tuần, chỉ 3 tuần|21 ngày|
|Buổi thứ 5, ngày thứ 5|session 5 hoặc day 5, không có days|
|Nghỉ tập 5 tuần, mới tập được 5 tuần, giữ giáo án hiện tại|Không đưa 35 vào yêu cầu tạo|
|15 tuần|Vượt giới hạn, không nhận|

Các đối chứng này chạy trực tiếp trên bytecode candidate, không phải lượt model.
