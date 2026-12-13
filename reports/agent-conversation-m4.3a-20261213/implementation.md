# M4.3A · 13/12/2026

Mobile QA mặc định tắt. Local smoke PASS. Device UAT NOT RUN. CV-13 IN_REVIEW.

Launcher cũ start.ps1 trỏ tới candidate trước. Dùng services/backend/qa/start-mobile.ps1, mobile_qa.py và usb_metro.py. Kiểm tra cả file nguồn và bản agent.jar được chạy bằng java -jar trong thư mục tạm. SHA256 của chat-qa-f97fe42da96a.jar là f97fe42da96af75541ceb922facb52cb82997bec90b58d9f3d32f9169023e54d. Không dùng test classpath. Launcher chờ PostgreSQL qua giai đoạn init chỉ có socket. Giữ --localhost và EXPO_OFFLINE=1 vì CLI từ chối kết hợp hai cờ --localhost và --offline.

Mobile thay đổi src/app/_layout.tsx, features/auth/AuthContext.tsx, features/chatbot/AgentQaRoot.tsx, features/daily-diary/StudentChatbotTabScreen.tsx, services/agentQa.ts và aiAgentApi.ts. Test mới agentQa.test.ts và agentQaScreen.test.tsx.

|Kiểm tra|Kết quả|
|---|---|
|npm run typecheck:mobile|PASS|
|npm run lint:mobile|0 lỗi, 31 cảnh báo|
|npm --prefix apps/mobile test -- --runInBand agentQa aiAgentApi aiAgentConversation chatbotWave6 conversationM3|47/47, 6 suite|
|npm run test:contracts|22/22|
|runtime_ic và smoke.py|PASS, log cục bộ services/backend/target/id-43smoke.log|
|start-mobile.ps1 -Smoke|PASS ia-run-d4a965fbc6, health, kiểm tra hash, Metro, QR matrix, phiên, lịch sử, FastAPI restart và readback|
|Metro kiểm tra lại sau chỉnh splash|PASS ia-run-1169efce92, Android development bundle 20121133 byte, chưa build APK|
|Điện thoại, cửa sổ QR trực quan và quét qua camera|NOT RUN, adb devices -l trống|

Không thay đổi production, DB dev hay 8080. Không dùng key, model thật hay dữ liệu khách hàng. Các tiến trình smoke đã dừng. Xem [kết nối](connection-guide.md) và [kiểm thử](conversation-tests.md).
