# Kết quả tách theo đường chạy

**Chat thật**. Spring RANDOM_PORT, PostgreSQL 18 Testcontainers, POST ai/conversations và hai POST turns cùng operation key. Câu “Năng lượng duy trì là gì?” trả HTTP 200 NO_RELEVANT_EVIDENCE cả OFF và SHADOW với kho tri thức giả. OFF không gọi adapter. SHADOW gọi một lần, chat trả sau 131 ms, fake chờ 500 ms. G_CHAT DISCARDED đúng khi run đã kết thúc. Không dùng kết quả chậm. businessFingerprint không thay đổi. Không kết luận câu trả lời kiến thức đã tốt hay toàn bộ JSON hai lần giống nhau.

**Host tương tác**. Trong cùng Spring test, ContextHost.exercise chạy PlanIntent → snapshot tổng hợp → ContextInterpreter → JDK HTTP → FastAPI → fake → checked → Java merge → bảng test → đọc lại ở lượt sau. 109 tin nhắn và 13 lựa chọn, 24 chuỗi. Không dùng mock HybridHttpProvider làm bằng chứng. Rule Python quyết định giá trị, fake không thể đo năng lực LLM. Không ghi vào PendingPlan thật. Test không đưa 24 chuỗi qua controller chat.

|Lớp|Chứng cứ|Giới hạn|
|---|---|---|
|Parser|PlanIntent.parse thực sự chạy|Chưa chấm accuracy riêng trên 62 lượt G|
|Semantic|109 response hợp lệ trong chuỗi|Fake sinh từ luật|
|Routing|109/109 tin nhắn qua HTTP, câu ngắn và thông tin riêng có unit test bỏ qua|Cần giảm tỷ lệ gọi|
|Validation|Contract, HTTP lỗi, timeout, confidence, evidence và schema|Không có phản hồi model thật|
|Merge và giữ context|192/192 checkpoint, trong đó 76/76 lần kiểm lại|Không bao gồm mọi trường có thể có|
|Target|14.1 hỏi giáo án, 14.2 chọn tên duy nhất từ bảng test, 14.3 sửa thành 06:30, 14.5 vẫn buổi 2|Chưa giải quyết ID con trong draft thật|
|Clarification|18 cần hỏi và 42 không cần hỏi trên F đều khớp cờ|Không có nhãn độc lập cho G. 17.4 hỏi ngày bắt đầu lần nữa sau xen ngang. 18.3 vẫn hỏi buổi nào dù đã nói thứ tư|
|Workflow|Chỉ quyết định dự kiến, không cấp lệnh|Chưa kiểm tương tác qua Mobile|
|An toàn|Không đổi fingerprint, trùng key không gửi lại|Xem giới hạn trong safety-and-concurrency|
|E2E|24/24 chuỗi đạt điều kiện trường trong host|Không phải 24 ca đạt nghiệm thu sản phẩm|

Chuỗi 13 kết thúc ngày bắt đầu 14/12/2026 theo clock 13/12, 14 ngày, HOME, hai tạ 5kg, 4 buổi, 45 phút, tối không có giờ cụ thể. Chuỗi 16 giữ trưa ngày 4 và 120g đậu. Chuỗi 18 chưa biểu diễn hướng di chuyển bằng hai trường riêng. Chuỗi 23 giữ hai yêu cầu và hỏi ưu tiên. Chưa ràng buộc chắc chắn lượng mới với đúng món khi có nhiều món.

Log cuối g-last.log, g-off-post.log và g-legacy.log. [Quan sát chi tiết](observations.json), [độ trễ](performance-results.md), [điều kiện kiểm](multi-turn-results.md).
