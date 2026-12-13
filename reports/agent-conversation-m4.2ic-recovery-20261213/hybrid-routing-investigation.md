# Vì sao C gọi 0/20

Đối chiếu [JSON lịch sử đã lọc](../agent-conversation-m4.2ic-20261213/live/evidence.json), HybridPlan.java, AiAgentConversationService.java, Replay.java và export_ic.py. Không đọc holdout. C là đối chứng HybridPlan cũ dùng cv13-v3, không phải ContextInterpreter.

|Lý do trả về trước provider|Số case|IB|
|---|---:|---|
|DIRECT|12|04, 05, 07, 08, 09, 10, 12, 13, 17, 18, 19, 20|
|UPDATE_WITHOUT_TARGET|6|01, 02, 03, 06, 11, 16|
|AVAILABILITY_WITHOUT_ACTION|1|14|
|AMBIGUOUS_SCOPE|1|15|

HybridPlan.decide chỉ xét WORKOUT với điều kiện wantsPlan hoặc CREATE trong context trống còn thiếu thông tin đôi tạ hay khung giờ. wantsPlan đòi edit, từ khóa yêu cầu, thời lượng, mục tiêu, tần suất và không có phủ định hay dấu hiệu chỉnh sửa cụ thể. IB01 đủ thông số nhưng “Lên khung tập” không khớp mẫu muốn/cần/giúp/cho tôi/cho mình. Parser trả UPDATE, không có đích nên hỏi trước khi tới provider. DIRECT gồm cả nhánh thoát sớm và không đủ điều kiện, không suy ra parser đã hiểu đúng. 15 nhãn needSemantic không tham gia routing.

Replay truyền pending, drafts, domain, confirmed, waiting, đặt ready=false và budget 2000 ms. Không có trạng thái phiên bản draft thực, temporary hoặc target như D. Provider stub trả null nếu gọi. HybridPlan vẫn trả called=true cho nhánh gọi rồi lỗi, ghi bộ đếm và exporter đọc h.called. Không thấy lỗi ánh xạ. C không có bằng chứng mạng thật. Runtime có thể lấy ready từ DRAFT_READY và budget động. SHADOW chạy nền, không dùng đề xuất làm mutation. Khi preview hoặc context shadow chiếm nhánh, không nhất thiết chạy C.

D phân loại SEMANTIC_REQUIRED 20/20 theo điều kiện khác (câu chỉnh sửa, UNKNOWN hoặc dấu hiệu ngôn ngữ). Đây là 20 quyết định chứ không phải 20 POST. Không có output live để chấm. Không sửa routing hoặc exporter.
