# Kết quả tích hợp QA

JAR chat-qa-eacbfc93b1b4.jar có SHA256 eacbfc93b1b420ccb466a545f0b355ca07e0f7e1ad57d196896403598557ad5e. Build Maven offline từ bản sao. Chạy runtime_r2.py với JAR này trên 127.0.0.1, Spring 18180, FastAPI 18181, fake HTTP độc lập và PostgreSQL container dùng một lần. Đã dừng. Không dùng dev.

22/22 kiểm tra hành vi đạt kỳ vọng bảo vệ. Xem [từng lượt](ib01-reproduction-matrix.md). Spring nhận kết quả Recovery sau checkpoint, decode và merge với confidence null. Mỗi lượt so fingerprint trước và sau trên drafts, revisions, templates, planner months, goals, profiles, Food Log và Nutrition Target. Không có thay đổi. Không thấy target hay proposal được tự chọn ở 18 lượt có kết quả. Bốn lượt bị chặn trước merge chỉ nhận thông báo kiểm tra thất bại.

Ca R hỏi ngày bắt đầu, S hỏi chọn giáo án, U giữ tên món nhưng hỏi về dụng cụ tập. Hai ca cuối cho thấy giới hạn về intent và cách chọn câu hỏi. Không coi VALID là chất lượng hội thoại đạt. Ca V giữ tần suất 3. Lỗi field không che dữ kiện độc lập.

A–H chạy lại qua runtime_ic.py trên cùng JAR, adapter cũ, cổng loopback 18080/18081. Đạt kiểm tra cách ly owner, hủy, thay đổi snapshot, hai JVM, hết hạn, logout, restart, history. Đây là kiểm tra tương thích nhánh cũ. Không có thử nghiệm Mobile hoặc provider thật.
