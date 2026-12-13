# Cô lập

QaMain kiểm profile synthetic, JDBC loopback, tên chat_qa và nonce trong synthetic_marker. Mỗi lượt launcher tạo container riêng. Không dùng DB dev. QA transport dùng host private từ bundle và danh sách route cố định. Không chuyển request sang token thật khi gặp lỗi. QR tồn tại ngắn hạn, người vận hành chỉ chấp nhận IP điện thoại của mình.

Bản nháp không tạo template trước Save. Apply yêu cầu thao tác riêng. Trong fixture kiểm tra một template, hai hàng tháng và không có food_log_items sau Apply. Không có lệnh chỉnh target trong generator. Chưa kiểm riêng fingerprint mọi bảng sau từng thao tác.