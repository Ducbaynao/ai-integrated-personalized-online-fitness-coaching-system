# Định tuyến

LegacyRouting giữ quyết định cũ. UPDATE chặn các nhánh sau bằng EDIT, SIGNAL rộng, ASCII và pending bị coi như đủ bằng chứng cần HTTP. ContextInterpreter nay nhận mẫu trọn câu với pending cho giờ, tần suất, thời lượng, ngày, nơi tập và thiết bị. Hủy cục bộ. Tham chiếu thiếu đích hỏi lại. Lọc dữ liệu nhạy cảm trước khi gửi. Java quyết định gọi, Python chỉ xử lý khi có request.

[routing.txt](routing.txt) khóa SHA256 3af8de2543c814e8e44c67edbe9074bdbad95da16437e38a96ced3b84f46d510. [Kết quả](routing-results.txt) theo thứ tự nhãn, pending, câu, cũ, mới. Mô phỏng 92 → 50 HTTP/100, tránh 42 ròng. Bỏ lỡ 2 → 0 trên 50 cần semantic. Gọi thừa 44 → 0 trên 40 local và 10 hỏi lại. Đây là fixture phát triển, không đo lỗi intent/scope độc lập.

24 chuỗi G cho 109 tin và 13 sự kiện chọn. HTTP thật 109 → 97 (89,0%). So từng key, không đổi fields, intent, scope hoặc câu hỏi. 18 lượt cần hỏi và 42 không cần hỏi đều đúng theo 60 nhãn, 0 hỏi thừa trên 42. Không suy ra độ chính xác tuyệt đối ở lượt chưa gán nhãn. Provider trả phí 0.
