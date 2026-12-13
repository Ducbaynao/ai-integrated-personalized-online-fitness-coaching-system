# Chính sách

1. Kiểm transport, deadline, usage, model, tier và loại output. JSON, enum wire, kiểu, thuộc tính thừa hoặc phiên bản sai chặn toàn đề xuất.
2. Chặn quá 64 facts, 16 changes, chuỗi quá 300, ID và dấu hiệu vượt quyền, mở rộng scope nguy hiểm. Không dùng kết quả quá hạn.
3. Kiểm từng observation theo Key, span evidence, cực tính, correction, confirmed. Nhận VALID, NORMALIZED hoặc DERIVED. Loại UNSUPPORTED, MISSING_EVIDENCE, AMBIGUOUS, CONFLICT hoặc giá trị ngoài giới hạn.
4. Kiểm trùng, nhiều giá trị đơn, free/busy, NONE, domain, changes. Nếu dị ứng, hạn chế, phủ định hoặc giữ nguyên chưa giải quyết thì ghi missing, chặn preview thao tác và hỏi lại.
5. PARTIAL giữ các fact độc lập, clarify true, STOP_PARTIAL. VALID chỉ nói về dữ kiện đã kiểm, vẫn có thể sai intent hoặc thiếu ngày bắt đầu. Cả hai đều executable=false. Spring kiểm phiên, quyền, target, thời hạn và mâu thuẫn. Không có Save/Apply.

Giới hạn còn lại gồm nhận diện ràng buộc bằng từ khóa tiếng Việt và kiểm mệnh đề, chưa chứng minh bao phủ mọi cách diễn đạt hoặc mọi trường hợp bỏ sót. Change chỉ chuyển evidence cho Spring, không cấp quyền từ tên thao tác.
