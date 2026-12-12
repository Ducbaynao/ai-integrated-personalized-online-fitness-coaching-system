# CV-03 · Phân tích thời gian đề xuất

PlanTime.parse dùng một lượt theo thứ tự đơn vị. Tách buổi/tuần hoặc ngày **có đơn vị mỗi tuần**, phút và giờ khỏi phần còn lại trước khi lấy số ngày/tuần. Tách thứ định kỳ, loại trừ thứ đi với mốc tuần sau/tuần này khỏi danh sách định kỳ. Cụm đã tiêu thụ không dùng làm dữ liệu cho trường khác. Số chữ thông dụng đến mười chín, số vượt giới hạn bị hỏi lại. Tần suất 1–7, phút 15–180, khoảng 1–90 ngày. Không lấy ngày mặc định của JVM.

AgentDateResolver.resolveCalendar kiểm tra ngày thực, xung đột, thứ và ngày tương đối trên phần còn lại. proposalPeriod dùng chung PlanTime với câu trả lời thay vì tìm số cuối chuỗi. Tính ngày đầu tuần bằng weekStartsOn của AgentTimeContext, LocalDate.plusDays và khoảng nửa mở. Mốc mặc định của yêu cầu có độ dài là localToday. Khi chỉnh sửa, thiếu mốc giữ start, thiếu độ dài giữ totalDays. Tháng chưa rõ, nửa tháng, cuối tuần và mâu thuẫn cần hỏi. Các quyết định WF-O01/03/04 về tháng chưa được chốt vẫn không tự chọn. Giờ là preferredTime, chưa phải lịch đã áp dụng.

| Câu trên fixture 12/12/2026 | Hiểu |
|---|---|
| Từ tuần sau, đã có 14 ngày | 14–27/12, exclusive 28/12 |
| 14 ngày kể từ ngày mai | 13–26/12 |
| Thứ tư tuần tới | 16/12 |
| Tập 4 ngày mỗi tuần trong 1 tháng | 4 buổi, 1 tháng, cần làm rõ kỳ |
| Tập 5 buổi mỗi tuần, mỗi buổi 60 phút, bắt đầu từ thứ hai tuần sau và kéo dài 4 tuần | 5 buổi, 60 phút, 14/12, 28 ngày |
| Tập lúc 6 giờ tối | 18:00 |

Không mở rộng cho mọi tiếng lóng. Hạn chế hiện tại gồm nhận diện phủ định phức tạp, nhiều mốc thay thế, và phân biệt sửa riêng một buổi với giờ ưu tiên chung. CV-06–08 phải trả slot có bằng chứng hoặc hỏi lại.
