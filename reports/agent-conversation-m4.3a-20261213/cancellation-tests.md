# Hủy và lỗi

Màn chat dùng stop hiện có, hủy fetch và gửi cancel theo conversationId và turnId. Ràng buộc phiên và shouldContinue loại kết quả cũ. Không coi timeout là xác nhận đã hủy trên server.

sessions.py dùng gate chặn lượt qua hai JVM. Kiểm tra trùng, hủy, logout, hết hạn trong lúc chờ, không ghi preview muộn. Kiểm tra owner khác bị chặn. agentQa.test kiểm đường dẫn cancel, 401/403, mất mạng, timeout và kết quả phiên cũ. chatbotWave6 kiểm nút dừng. Thao tác trên điện thoại khi provider phản hồi nhanh còn cần thử.
