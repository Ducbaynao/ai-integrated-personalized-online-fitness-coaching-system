# Kết nối Mobile · NO-GO

aiAgentApi.ts dùng POST /ai/conversations, GET danh sách và chi tiết, POST /{id}/turns và /{id}/turns/{turnId}/cancel dưới /api/v1. QaMain cho phép các route này và health. Tạo, gửi, danh sách và đọc lại trả 200/201. JWT hết hạn và tài khoản bị thu hồi trả 401, cross-owner 403. Token HS256 10 phút chỉ trong tiến trình tổng hợp. Tắt qa_actor vô hiệu hóa theo tài khoản, chưa có thu hồi từng token và chưa cấp credential ra ngoài script.

Cần cơ chế cấp phiên một lần cho thiết bị QA, ràng buộc subject, thu hồi jti và kiểm refresh/expiry. Dùng kênh tunnel đã duyệt giới hạn thiết bị đến Spring, không cho truy cập FastAPI. Chưa mở LAN. Kiểm loading, AbortSignal, cancel theo turnId, retry operationKey, lịch sử, đổi cuộc, render lỗi/clarification và chọn nhiều bản. Hiện trả lựa chọn dạng văn bản. Test “Hủy” qua chat không thay kiểm endpoint cancel. Không đổi bundle hoặc 8080.
