# Context · LIVE NOT RUN

Giữ nguyên contract cv13-v3. Mỗi case bắt đầu không có draft, không dựng lịch, ID hay quyền giả. Với hai lượt, Probe chạy parser lượt đầu và PendingPlan.update khi CREATE chưa có kỳ. Không chạy writer. Chỉ gửi message cuối, domain parser, pending và version. Không gửi ID, prior turn, expected, negativeConstraints hay lịch sử. Dùng envelope và checked của FastAPI, thêm model, reasoning none, service_tier default, store false, giới hạn output ở lớp Responses.

|Case|Quan sát|
|---|---|
|QA28|“nó” thiếu đối tượng bữa trưa. CONTEXT_INSUFFICIENT|
|QA31|Thiếu bữa sáng và ngày hai. CONTEXT_INSUFFICIENT|
|QA32|Thiếu thao tác đổi ngày đầu. CONTEXT_INSUFFICIENT|
|QA45|pending=true nhưng thiếu đối tượng đề xuất tập để quay lại. CONTEXT_INSUFFICIENT|
|QA47|Câu hỏi whey tự đủ nghĩa, đánh giá chuyển chủ đề trên câu cuối.|

Cả bốn ca thiếu context vẫn giữ trong manifest, được gửi để quan sát định tính nếu duyệt toàn bộ 20, không gán lỗi ngôn ngữ hay tính vào mẫu đủ context. Không có ca đủ chuẩn để kết luận về reference và pending resolution. Không thay input giữa B, C và D. Probe đối chiếu query thực trước khi dùng kết quả. A và D đo tầng diễn giải, chưa đo resolve đối tượng thật tại service.
