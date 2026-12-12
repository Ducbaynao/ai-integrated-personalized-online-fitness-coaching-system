# M1 · Backend hội thoại

Mốc HEAD 39f92a0329619e1351b9155304a6897b85d60145. Có 107 dòng status trước phiên. Giữ working tree M0, không sửa bộ 49 câu hoặc báo cáo gốc. Đọc [so sánh](baseline-comparison.md), [kiểm thử](regression-results.md) và [phạm vi còn lại](m2-implementation-handoff.md).

- CV-03. PlanTime phân tích tần suất, phút, giờ, thứ, mốc, độ dài. AgentDateResolver giữ logic lịch và quyết định tháng. AgentWorkflowRouter tách lời đề nghị khỏi câu hỏi kiến thức. Hết phụ thuộc hậu tố.
- CV-04. PendingPlan dùng ai_conversation_contexts trước draft. AiAgentConversationService đọc trạng thái và ghi cùng finalize, giữ liên kết summary, nhận lời hủy, quay lại, câu sửa ngày, thêm thực đơn khi còn hỏi dụng cụ. AiWorkflowDraftService kiểm quyền range cho schema pending. Sau khi có draft dùng revision và receipt, không đồng bộ hai bản sao song song.
- CV-05. PlanReply phân loại dữ liệu tạm. AiWorkflowCommandService dùng validation và merge cho form lẫn chat, chuyển kỳ vào context trước sinh và ghi kết quả cùng revision. PlanRangeGenerationService bổ sung trường yêu cầu tạm theo allowlist vào modelContext. Không gửi khóa DB hay hồ sơ thô. Giữ instrumentation M0.
- Kiểm thử tại PlanTimeTest, AgentDateResolverTest, AiPlanRangeAcceptIntegrationTest. Baseline xuất tệp khác qua conversation.output. Không tự động chấp nhận hay áp dụng.

Mobile đã gửi text độc lập với form. StudentChatbotTabScreen tải lại draft khi summary thay revision, lọc các turn cùng draft đã bị thay thế. Backend vẫn kiểm revision. Không sửa giao diện, model, prompt, ngân sách, controller, module lịch hay schema. Không nghiệm thu hiển thị trên thiết bị.
