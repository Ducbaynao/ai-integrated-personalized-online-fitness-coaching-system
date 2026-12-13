# Độ trễ giả lập, mili giây

109 request trên 122 sự kiện. 13 lựa chọn draft không qua HTTP. Tỷ lệ gọi trên tin nhắn 109/109, bỏ qua 0%, timeout 0. Bộ câu có chủ đích, routing rộng. Không suy ra chi phí hoặc tốc độ model.

|Lớp|TB|P50|P95|
|---|---|---|---|
|parser|0.597|0.415|0.892|
|snapshot|0.145|0.128|0.255|
|http|1.978|1.875|2.458|
|validation|0.182|0.151|0.294|
|merge|0.121|0.102|0.253|
|total|3.054|2.689|4.266|

P50/P95 theo nearest rank. parser gồm tạo clock test. snapshot gồm dựng và serialize HTTP request. http gồm FastAPI validation. validation phía Java gồm decode và kiểm envelope, merge gồm kiểm từng field. total tính từ trước parse qua quyết định, không gồm I/O DB và Mobile.

Kiểm riêng từng độ trễ, mỗi mức một mẫu gồm kết nối mới.

- Fake 0 ms, đo 74 ms. Có kết quả.
- Fake 500 ms, đo 587 ms. Có kết quả.
- Fake 1500 ms, đo 1571 ms. Có kết quả.
- Fake 2600 ms, đo 308 ms. Client hết hạn 300 ms như thiết kế.

Chat OFF 116 ms, SHADOW 131 ms với fake chờ 500 ms. Một mẫu mỗi chế độ, JVM riêng, không kết luận tăng giảm tốc độ. Timeout chủ đích ngoài chuỗi là 1/4. Không tính vào P95.
