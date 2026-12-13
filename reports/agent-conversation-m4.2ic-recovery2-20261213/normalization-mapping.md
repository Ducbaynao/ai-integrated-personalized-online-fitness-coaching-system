# Chuẩn hóa theo trường

Gấp chữ hoa, dấu và khoảng trắng để đối chiếu. Giữ evidence nhận được. Khớp toàn biểu thức theo loại của value và evidence, không dò số bất kỳ trong câu.

|Nguồn|Kết quả|Điều kiện|
|---|---|---|
|tăng cơ, tang co, muscle gain, GAIN|GAIN|không chấp nhận LOSS trên cùng evidence|
|giảm cân, giam can, weight loss|LOSS|đúng mệnh đề|
|tại nhà, ở nhà, home|HOME|chỉ location|
|5 tuần, 5 weeks, 35 ngày, 35|days 35|evidence phải có đơn vị, tuần × 7 là DERIVED|
|tuần 3 buổi, 3 buổi mỗi tuần, 3 sessions per week|frequency 3|không lấy số thứ tự buổi|
|6h, 06:00, 6 giờ sáng, 18h30, 6h tối|06:00, 06:00, 06:00, 18:30, 18:00|buổi sáng chỉ là window|
|tạ đơn, đôi tạ, hai quả tạ 5kg|WEIGHTS|count và kg cần observation riêng|
|dây kháng lực, ghế tập, không có dụng cụ|BAND, BENCH, NONE|NONE không đi cùng dụng cụ cụ thể|
|ăn chay, bữa sáng/trưa/tối/phụ|VEG, BREAKFAST/LUNCH/DINNER/SNACK|tránh hiểu tôi thành tối|
|cá hồi áp chảo|tên NFC|food, exercise, allergy, avoid có thể dùng chuỗi tự nhiên|
|0,5 kg, 200 ml, 2 khẩu phần|grams 500, volumeMl 200, portions 2|wire chỉ có grams, ml và phần cần đơn vị rõ trong cả hai chuỗi, không quy đổi thể tích thành khối lượng|

Số nguyên dương. Thời gian minutes tính phút, breakMonths tính tháng, sets tính hiệp, day/session là thứ tự, kg là khối lượng tạ. Giới hạn ml 5000, phần 100. Tham khảo bảng Key trong kiểm toán. Không suy ra đơn vị, giờ cụ thể, ID hoặc mục tiêu từ context trống. available và afterWork chưa có ánh xạ an toàn. Evidence dài chứa nhiều ý có thể cần hỏi lại.
