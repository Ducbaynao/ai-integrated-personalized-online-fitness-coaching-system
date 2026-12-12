# CV-07 · classifier tùy chọn

Điểm nối vẫn là ObjectProvider<WorkflowIntentFallbackClassifier> trong AgentWorkflowRouter. Chỉ gọi ở nhánh không phân loại sau các quy tắc. Khi không có bean, câu mơ hồ nhận biết được hỏi lại trước, các truy vấn còn lại theo luồng knowledge M1. Không thêm provider production. Chỉ dùng fake ở test.

StructuredIntentClassifier nhận duy nhất câu hiện tại tối đa 1.200 ký tự và deadline còn lại. Không gửi lịch sử, hồ sơ, mã draft hoặc công cụ. JSON tối đa 2.048 ký tự, trường bắt buộc theo ví dụ sau.

```json
{"intent":"READ","domain":"BOTH","scope":"PLAN","slots":[],"confidence":0.95,"evidence":"giúp","negated":false,"correction":false,"requiresClarification":false}
```

Loại key trùng, dữ liệu thừa, enum không thuộc contract, sai kiểu, confidence ngoài 0.85–1 hoặc thiếu đoạn trích trong tin. Không nhận bất cứ slot model nào, kể cả slot có thể xung đột. Phủ định, đính chính hoặc thiếu chắc chắn đều quay về hỏi lại. Chỉ READ được qua knowledge agent, không xác nhận, tạo hay sửa draft từ kết quả model. Classifier cũ cũng chỉ được route KNOWLEDGE_QUERY hoặc NEEDS_CLARIFICATION. Quyền đọc vẫn kiểm ở workflow và tool.

Giữ WorkflowOperationBudget, kiểm trước gọi. Future trên virtual thread chờ tối đa deadline còn lại, yêu cầu ngắt khi timeout và bỏ kết quả muộn. Không bảo đảm dừng được nhà cung cấp không tôn trọng interrupt. Hết giờ trả WF_BUDGET_EXCEEDED, lỗi nhà cung cấp WF_PROVIDER_ERROR, output sai WF_VALIDATION_FAILED. LLM_ROUTER ghi số lần, thời gian và token nếu biết. Không bịa 0 cho token chưa biết.

Test structuredFallbackCannotAuthorizeActions có 10 lần giả lập JSON (1 đọc, 1 CREATE hỏi lại, 8 bị chặn), timeout và lỗi provider. Test port cũ kiểm budget cạn, retry và tool ngoài danh sách. Chưa đánh giá chất lượng phân loại tiếng Việt của model. Trong baseline không cấu hình classifier, số call thực tế khác với nhu cầu dùng model ngoài tập này.
