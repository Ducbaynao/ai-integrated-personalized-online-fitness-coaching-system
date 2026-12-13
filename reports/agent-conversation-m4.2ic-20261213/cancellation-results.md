# Hủy đúng lớp

services/aiAgentApi.ts dùng /api/v1/ai/conversations qua client, POST tạo, GET danh sách và chi tiết, POST /{id}/turns kèm operationKey. sessions.py giữ semantic bằng gate. Gửi lại cùng operationKey trên replica thứ hai trả PENDING, lấy turnId, POST /{id}/turns/{turnId}/cancel trả CANCELLED. Thả gate, phản hồi gốc không có assistantMessage, không có state preview, chỉ một turn. Gửi lại trả cùng turnId. Logout và expiry giữa lượt trả 401, phiên còn lại vẫn hoạt động. [Kết quả](final.txt).

Tin “Hủy” đi qua hội thoại và dừng yêu cầu preview. AbortSignal chỉ ngắt client, không bảo đảm hủy server. Khi chưa có turnId cần đọc lại lịch sử để đối chiếu. Hủy workflow và từ chối proposal là lệnh nghiệp vụ riêng, không cấp qua QA. Chọn nhiều giáo án và hỏi lại hiện qua văn bản. Preview là INFORMATION, không gắn lệnh lưu. Lỗi provider có lời nhắn an toàn. [Kịch bản lỗi](integration.txt). Deadline được kiểm ở transport và test offline, chưa kiểm timeout do thiết bị mất mạng.

StudentChatbotTabScreen.tsx và AiAgentConversationScreen.tsx có nhánh abort và cancelTurn. Jest aiAgentApi, aiAgentConversation và chatbotWave6 đạt 39/39. Cần UAT loading, đổi màn khi response muộn, reconnect, logout, timeout và lịch sử sau khởi động lại.
