# Isolated Read-Only Mobile UAT Environment

Cấu hình mặc định simulated của môi trường nghiệm thu read-only cô lập (phiên OpenAI thật được mô tả phía dưới):
- Postgres cô lập: container `digital-fitness-uat-ro-pg` tại `127.0.0.1:15436` (DB `uat_readonly`). Không đụng DB `5432`, `5433` (`digital-fitness-postgres`), `5434`, `5435`.
- FastAPI cô lập: `127.0.0.1:18000` (`F01_PROVIDER=simulated`, `F01_MOCK_ENABLED=true`, `RAG_RERANK_ENABLED=false`, `RAG_MMR_ENABLED=false`, `OPENAI_API_KEY=""`). Biến `F01_MOCK_ENABLED=true` chỉ bật trong process UAT cô lập; `services/ai-service/.env` vẫn giữ `F01_MOCK_ENABLED=false` và production guard không bị gỡ.
- Backend Spring Boot cô lập: `0.0.0.0:18080` (`AI_AGENT_ENABLED=true`, `AI_AGENT_PROPOSALS_ENABLED=false`, `AI_SERVICE_MODE=http`, `AI_EMBEDDING_PROVIDER=simulated`, `OPENAI_API_KEY=""`).
- `0` paid calls tới OpenAI / Cohere.

## Độ trễ có kiểm soát trong testbed (cho QA-MOB-06 Hủy giữa lượt)

Vì `simulated` trả lời rất nhanh (<50ms), có thể bật proxy độ trễ chỉ trong testbed (`delay_proxy.py`, cổng `127.0.0.1:18001`, chỉ thêm `sleep` vào `POST /internal/v1/agent/turns`, không sửa code production):

1. Bật độ trễ 8 giây (dừng process FastAPI/Backend cũ trước, giữ nguyên Postgres `digital-fitness-uat-ro-pg` nếu không muốn mất dữ liệu đang test):
   ```powershell
   # Dừng process theo uat-pids.json (không dùng stop-uat.ps1 nếu muốn giữ container DB)
   $p = Get-Content .\reports\evaluation\runs\mobile-readonly-uat-20261129\logs\uat-pids.json | ConvertFrom-Json
   Stop-Process -Id $p.backend_pid,$p.delay_proxy_pid,$p.fastapi_pid -Force -ErrorAction SilentlyContinue
   .\tools\mobile-readonly-uat\start-services.ps1 -AgentDelaySeconds 8
   ```
2. Tắt độ trễ / khôi phục chế độ bình thường (`AgentDelaySeconds = 0`):
   ```powershell
   $p = Get-Content .\reports\evaluation\runs\mobile-readonly-uat-20261129\logs\uat-pids.json | ConvertFrom-Json
   Stop-Process -Id $p.backend_pid,$p.delay_proxy_pid,$p.fastapi_pid -Force -ErrorAction SilentlyContinue
   .\tools\mobile-readonly-uat\start-services.ps1
   ```
3. Khôi phục toàn bộ dữ liệu mẫu + tắt proxy: chạy `.\tools\mobile-readonly-uat\restore-uat.ps1` (lệnh này xóa & seed lại DB sạch nên lưu evidence trước và phối hợp với chủ dự án trước khi chạy).

## Các lệnh vận hành chính

1. Khởi động dịch vụ cô lập (FastAPI + Backend + DB):
   ```powershell
   .\tools\mobile-readonly-uat\start-services.ps1
   ```
2. Mở app trên điện thoại thật:
   - USB Android (`adb reverse`, khuyên dùng khi Windows Firewall đang bật):
     ```powershell
     .\tools\mobile-readonly-uat\start-mobile.ps1 -Mode usb
     ```
   - Cùng mạng Wi-Fi LAN (`192.168.1.8`, cần mở TCP `18080` & `8081` trên Firewall):
     ```powershell
     .\tools\mobile-readonly-uat\start-mobile.ps1 -Mode lan -LanIp 192.168.1.8
     ```
3. Thu hồi quyền Trainer 1:
   ```powershell
   .\tools\mobile-readonly-uat\revoke-trainer.ps1
   ```
4. Khôi phục dữ liệu mẫu sạch:
   ```powershell
   .\tools\mobile-readonly-uat\restore-uat.ps1
   ```
5. Dừng toàn bộ dịch vụ cô lập:
   ```powershell
   .\tools\mobile-readonly-uat\stop-uat.ps1
   ```

## Tương thích Expo Go khi nghiệm thu

### OpenAI thật cho kiểm thử thủ công

Ngày 29/11/2026, chủ dự án cho phép bật OpenAI thật trên UAT, không đặt trần chi phí phiên thử. Sau khi dừng riêng các process UAT cũ, chạy `start-services.ps1 -Provider openai` để dùng `gpt-4o-mini-2024-07-18` và `text-embedding-3-small`. Key được đọc cục bộ, không đưa vào Mobile hoặc biên bản. Giữ proposal tắt, store=false, bounded loop và retry hiện có. Mặc định không truyền `-Provider` vẫn là simulated.

Khi đổi embedding provider, cần reindex các knowledge versions ACTIVE trong DB UAT bằng provider tương ứng trước khi chấm chất lượng truy hồi; giữ nguyên tài khoản và lịch sử. Không trộn vector simulated/OpenAI.

Smoke sau chuyển: câu hỏi khuyến nghị WHO trả INFORMATION có 2 citations. Lời chào “Xin chào” bị validator trả BLOCKED/UNVERIFIED_CITATION với message rỗng; đây là lỗi agent còn mở, không phải bằng chứng provider vẫn simulated. Smoke dùng 2 user turns qua Backend; không cộng chi phí phiên UAT vào các ledger benchmark cũ khi chưa đối soát usage.

- Dự án dùng SDK 57: cài Expo Go Android tương thích SDK 57.
- Màn hình QR dùng `expo-media-library/legacy` và `saveToLibraryAsync` để tránh import native module `ExpoMediaLibraryNext` không có trong Expo Go đang dùng.
- Expo Go Android giới hạn quyền thư viện ảnh. Kiểm thử lưu ảnh QR đầy đủ trên development build; không coi các test mock là nghiệm thu lưu ảnh trên thiết bị.
- Phiên USB hỗ trợ ngày 29/11/2026 dùng Metro cổng 8082 và `adb reverse tcp:8082 tcp:8082`, mở `exp://127.0.0.1:8082`. Script mặc định vẫn dùng 8081.
- Client hội thoại dùng đường dẫn tương đối `/ai/conversations` vì `API_BASE_URL` đã gồm `/api/v1`; truyền body dạng object để `apiClient` mã hóa JSON đúng một lần. Câu hỏi cần 5–1000 Unicode code points; `Hi` không hợp lệ và phải hiện thông báo độ dài trước khi tạo hội thoại.
