# Kiểm chứng bằng fixture kỹ thuật

[Đầu ra đã lọc](examples.json) · Mỗi mẫu gồm tuần bắt đầu, thời lượng, số phút, giờ, loại dụng cụ, số lượng, khối lượng và nơi tập.

|Giá trị tuần|Trực tiếp|Sau alias|Có suy dẫn|Kết quả|
|---|---|---|---|---|
|NEXT_WEEK|8/8|8/8|8/8|PASS|
|tuần tới|7/8|8/8|8/8|PASS|
|1|7/8|7/8|7/8|PARTIAL|

Chỉ chấm trường được khai báo. Đổi thứ tự slot không đổi điểm, giá trị lặp chỉ ghép một lần. Có thể yêu cầu scope, polarity và correction cùng value. Chỉ số không đo precision trên trường ngoài danh sách. PASS là điểm kỹ thuật của fixture, không chứng minh quyền nghiệp vụ hoặc chất lượng model. Sai chữ số làm hỏng tuần nhưng giữ LIGHT và returnToTraining trong test độc lập. Concept thiếu topic có điểm suy dẫn riêng 1/1, trực tiếp 0/1.
