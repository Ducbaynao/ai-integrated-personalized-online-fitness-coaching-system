# Hợp đồng nội bộ

Request strict gồm message 1–1200 ký tự và remainingMs 100–2500. Response chỉ READ hoặc UNKNOWN, PLAN, BOTH, slots rỗng, confidence 0–1, evidence trích nguyên văn, negated, correction, requiresClarification. JSON bị giới hạn 16 KiB ở biên OpenAI. Cấm khóa lặp, phần nối, type sai, ID lạ, trường thừa, tool call và response chưa kết thúc. READ dưới 0,85, phủ định, sửa lời hoặc cần hỏi lại bị chặn. Spring xác minh lại thông tin và quyền. Không có quyền tạo/sửa bản nháp, quyết định, Apply, nhật ký hoặc mục tiêu.

Các câu phức hợp có nhãn kỳ vọng trong model-evaluation-dataset.json để đánh giá riêng. Không có đường tự điền slot từ model vào workflow. Không suy giờ sau giờ làm, suy khối lượng tạ hay coi sở thích là dị ứng. Dataset do người triển khai soạn, chưa có tập độc lập bên ngoài. SHA256 tại dataset.sha256. Chưa gửi tới provider.
