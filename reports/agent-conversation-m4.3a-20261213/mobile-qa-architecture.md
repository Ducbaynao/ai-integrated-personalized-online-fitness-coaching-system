# Phạm vi Mobile QA

Chỉ bật trong development khi EXPO_PUBLIC_CHATGIHIHI_QA bằng usb-v1. Launcher truyền biến cho Metro con, tắt dotenv, telemetry và kết nối Expo bên ngoài qua EXPO_OFFLINE. Kiểm tra listener IPv4 loopback và cờ trong bundle Android. Metro phục vụ mã trên 18091. ADB reverse thêm đúng 18091 và 18080 với --no-rebind.

src/app/_layout.tsx rẽ nhánh trước khi mount AuthProvider, push và navigator tài khoản thật. AgentQaRoot cấp AuthContext học viên tổng hợp. Giữ StudentChatbotTabScreen, ChatbotSessionProvider, composer, menu, loading, stop và turnPresentation. Vòng đời mount thay focus tab trong QA. Ẩn thanh tab và đính kèm, có QA · Thoát. Chỉ chat chữ và preview.

aiAgentApi chọn agentQa.ts cho QA. Không dùng refresh hay tokenStorage thật. Không đổi API_BASE_URL. Điện thoại chỉ gọi Spring 127.0.0.1:18080. FastAPI 18081, fake 18083 và PostgreSQL tạm chỉ dùng trên máy tính. Không đưa cổng nội bộ qua USB.
