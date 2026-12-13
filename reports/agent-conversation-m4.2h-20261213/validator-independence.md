# Đối chứng độc lập

context_qa.rules tạo đầu ra giả. checked kiểm Result strict rồi gọi semantic_validation.validate_fields. Chỉ dùng chung chuẩn hóa văn bản fold. Không tính đáp án từ rules hoặc nạp nhãn. Test test_semantic_independent thay rules bằng hàm làm test thất bại nếu bị gọi.

“Trong phòng khách” → HOME và “35 min” → 35 được nhận dù extractor bỏ địa điểm. 6h và 06:00 tương đương. 07:00 gắn bằng chứng 6h bị loại nhưng buổi 2 còn. Hai giờ mâu thuẫn phải hỏi. ID, APPLY, sai phiên bản, mở rộng phạm vi và lệch domain của trường session bị chặn. Giới hạn danh sách bổ sung kiểm ở runtime để giữ schema G.

VALID, NORMALIZED, DERIVED đi qua kiểm bằng chứng, miền số, cực tính và thông tin xác nhận. AMBIGUOUS, CONFLICT, UNSUPPORTED, INVALID chuyển sang conflict theo khóa. Confidence một mình không đủ. Spring giữ quyền và kiểm revision. Từ điển còn hữu hạn, trim theo khóa có thể bỏ cả giá trị cùng khóa. Chưa chứng minh generalization, liên kết tất cả phủ định hay tính đúng của mọi intent.
