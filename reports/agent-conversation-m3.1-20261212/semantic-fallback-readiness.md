# Semantic fallback

AgentWorkflowRouter.route kiểm các luật rõ trước khi tới routeWithControlledFallback. ObjectProvider tìm WorkflowIntentFallbackClassifier. StructuredIntentClassifier là interface mở rộng, chưa có bean production triển khai classifyText. Không có cấu hình provider được bật thêm. Vì vậy số call bằng 0 trong baseline không chứng minh model phân loại đúng.

Không truyền media, giới hạn 1200 ký tự và budget còn lại, JSON tối đa 2048 ký tự, không khóa dư, trùng hoặc tài liệu JSON nối nhau. Evidence phải nằm trong câu gốc, confidence từ 0,85 đến 1, slots rỗng, không phủ định, đính chính hay yêu cầu làm rõ. Chỉ READ được chuyển sang hỏi kiến thức. Lỗi, timeout và đầu ra không an toàn không được cấp quyền ghi.

AgentWorkflowRouterTest dùng mock với câu ngắn tự nhiên, output sai, timeout và lỗi provider. Đây là kiểm thử port và router. Chưa đánh giá chất lượng mô hình thật hay kết nối production.
