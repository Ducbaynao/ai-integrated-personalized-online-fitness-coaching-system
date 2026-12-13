# Đường chat thật

POST ai/conversations rồi POST ai/conversations/{id}/turns. AiAgentConversationService cấp turn, kiểm quyền và replay trước khi gọi ContextPreview. Snapshot chứa ngày địa phương, múi giờ, intent, scope, blocker, cờ pending và số draft. ContextInterpreter gọi FastAPI loopback khi cần. InteractiveHost dựng câu tiếng Việt, trả assistantMessage theo hợp đồng hiện có với INFORMATION/NONE, không đưa JSON proposal ra ngoài.

F01 yêu cầu câu hỏi từ 5 ký tự. Hai lượt “Hủy”, “18h” ban đầu trả 400. Riêng run QA tổng hợp thêm tiền tố ở metadata cho phản hồi ngắn. userMessage và parser vẫn dùng nguyên văn, không sửa giới hạn F01 ngoài QA. OFF không có triển khai ContextPreview trong classpath chính. SHADOW tiếp tục quan sát.
