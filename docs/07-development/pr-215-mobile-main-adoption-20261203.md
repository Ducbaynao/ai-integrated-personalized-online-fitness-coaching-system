# PR #215 — Bàn giao chuyển Mobile sang giao diện và SDK trên `main` (03/12/2026)

Nhánh làm việc: `feat/fitness-agent-upgrade` tại `HEAD` `4aa9967c4f3b72e152985bdea27e0c9689a5596b` ([PR #215](https://github.com/Ducbaynao/ai-integrated-personalized-online-fitness-coaching-system/pull/215)). Toàn bộ thay đổi hiện nằm trong working tree; chưa `git add/commit/push`, chưa `fetch/pull`, chưa `merge/rebase` và không đụng `services/` hoặc `contracts/`.

## Snapshot `main` và phạm vi đã kết hợp

- **Snapshot `main` đã đối chiếu:** `37184d626bc012b2d46be4d7b9a4ac4b25af6d0f` (kiểm tra khớp hash `apps/mobile/package.json` SHA-256 prefix `26f041b5e306` và `apps/mobile/package-lock.json` SHA-256 prefix `f4e5d0ee4950`, Expo `58.1.0`).
- **Nền Mobile `main` đã nhận:** giao diện sáng (`useColorScheme` cố định `'light'`, `Appearance.setColorScheme('light')`, `StatusBar style="dark"`), font `Be Vietnam Pro`, `GestureHandlerRootView`, điều hướng `(app)/(tabs)` mới; xóa hai route cũ `apps/mobile/src/app/(app)/index.tsx` và `apps/mobile/src/app/(app)/profile.tsx`.
- **Giữ nguyên phần Backend/AI & agent API:** `apps/mobile/src/services/aiAgentApi.ts`, `apps/mobile/src/types/aiAgent.ts`, `apps/mobile/src/__tests__/aiAgentApi.test.ts` giữ nguyên; đối chiếu `1.417` file trong `services/` và `contracts/` theo `protected-service-contract-hashes.json` ghi nhận **0 file thay đổi, 0 file thiếu**.
- **Tích hợp màn hình & lối vào Agent:**
  - [AiAgentConversationScreen.tsx](../../apps/mobile/src/features/ai-knowledge/AiAgentConversationScreen.tsx): dùng `useColorScheme` sáng của `main`, ẩn phần tiền tố student UUID trên badge ngữ cảnh (`Ngữ cảnh học viên được chọn`), giữ nguyên chọn/xem trước/đổi/bỏ/upload ảnh bài tập, retry giữ `operationKey`/`turnId`/`mediaId`, khôi phục từ lịch sử, danh sách hội thoại và hiển thị kết quả nhận diện. Bổ sung khóa `canUseStudentImageFeature` (`hasStudentProfile && activeCapability === 'STUDENT'`) để Trainer-only hoặc tài khoản hai vai trò đang ở chế độ `TRAINER` không thấy nút đính kèm ảnh ngay cả khi mở ngữ cảnh chung không có `studentId`; chỉnh touch target nút `Quay lại` đạt `minHeight: 44`.
  - [conversation.tsx](../../apps/mobile/src/app/(app)/ai-knowledge/conversation.tsx): dùng `screenBack(router, '/chatbot')` khi quay lại và `<Redirect href="/(app)/(tabs)" />` đồng bộ với `ai-knowledge/index.tsx`.
  - [StudentChatbotTabScreen.tsx](../../apps/mobile/src/features/daily-diary/StudentChatbotTabScreen.tsx): giữ nguyên hỏi đáp kiến thức từng lượt (`aiKnowledgeApi.queryKnowledge` với `includePersonalContext: false`, không gửi lịch sử hội thoại lên máy chủ); bổ sung lối vào `/ai-knowledge/conversation` ở nút `+` và mục menu `Mở hội thoại AI và nhận diện ảnh` riêng cho `activeCapability === 'STUDENT'`, giữ Trainer-only không mở chức năng upload của Student.
  - Test tích hợp: [aiAgentConversation.test.tsx](../../apps/mobile/src/__tests__/aiAgentConversation.test.tsx) và [chatbotWave6.test.tsx](../../apps/mobile/src/__tests__/chatbotWave6.test.tsx).

## Kiểm chứng đã chạy sau chỉnh sửa cuối

| Kiểm tra | Kết quả | Ghi chú |
|---|---|---|
| TypeScript (`npm run typecheck`) | PASS (exit 0) | Chạy sau khi `.expo/types/router.d.ts` cập nhật route `(tabs)` |
| ESLint các file agent/Chatbot + toàn bộ `npm run lint` | 0 error (exit 0) | `npm run lint` có 18 warning `require()` có sẵn trong 4 file test của `main` |
| Toàn bộ Jest Mobile (`npx jest`) | **167 suites / 1.737 tests PASS** | Bao gồm hồi quy theme sáng, phân quyền ảnh Student vs Trainer-only, retry/history và tab Chatbot từng lượt |
| `audit:ui-strings` & `audit:ui-mixed` | Exit 0 | Không phát sinh lỗi chặn từ phần tích hợp |
| Android Hermes export (`npx expo export --platform android`) | PASS (exit 0) | Bản gốc tại `pr215-readonly-analysis/android-export` và bản kiểm chứng lại sau sửa tại thư mục scratch đều tạo `entry-*.hbc` (~9.7 MB, 2.581 modules, 45 assets gồm Be Vietnam Pro) |
| Live Metro HTTP (`127.0.0.1:8081`) | `200 OK` | Manifest Android (3.888 bytes) và tải bundle Hermes dev (`18.547.700` bytes) thành công; tiến trình Backend (`8080`, HTTP 401 khi chưa auth) và AI service (`8000/health`, `200 ok`) đang chạy |
| `git diff --check` | Exit 0 | Chỉ có cảnh báo chuyển đổi `LF`/`CRLF` trên working tree |
| Bảo toàn `services/` & `contracts/` | **1.417 / 1.417** khớp hash | Không đổi Backend, AI Service, OpenAPI/contracts hay Flyway migration |

## Cảnh báo dependency (chưa tự nâng theo yêu cầu)

`npx expo install --check` báo `main` đang dùng 5 gói cũ hơn phiên bản khuyến nghị của Expo `58.1.0`:
- `@expo/ui`: `58.0.30` → `~58.1.0`
- `expo`: `58.1.0` → `~58.1.1`
- `expo-file-system`: `58.0.15` → `~58.0.16`
- `expo-notifications`: `58.1.10` → `~58.1.11`
- `expo-router`: `58.0.33` → `~58.0.34`

Giữ nguyên theo `package.json`/`package-lock.json` của `main`; không chạy `expo install --fix`.

## Giới hạn kiểm chứng

- **Chưa kiểm thử giao diện vật lý/emulator sau chuyển đổi:** chưa chạy luồng bấm UI trực quan trên Android Emulator hoặc điện thoại thật sau khi chuyển sang nền giao diện mới của `main`. (`adb devices` không ghi nhận thiết bị kết nối tại thời điểm bàn giao.)
- **Metro LAN IP cũ đã lệch:** tiến trình Metro hiện chạy cấu hình `hostUri: 10.114.139.107:8081` (`EXPO_PUBLIC_API_BASE_URL=http://10.114.139.107:8080/api/v1`), trong khi IPv4 hiện tại của máy là `26.2.136.226` / `172.16.48.27` / `172.26.32.1`. Cần khởi động lại Metro theo IP hotspot/LAN hiện tại nếu test trên điện thoại vật lý.
- **Không chạy paid AI call hoặc deploy:** `0` request LLM trả phí; chưa chạy lại full Backend/AI test suites (không thay đổi file nào ở `services/` hoặc `contracts/`).
- **Trạng thái GitHub PR:** chưa `git add/commit/push` và chưa `merge/rebase` với `origin/main`, nên **chưa thể tuyên bố PR #215 đã hết conflict trên GitHub**. (Ngoài ra, lỗi lời chào `UNVERIFIED_CITATION` thuộc đầu việc khác, chưa xử lý ở đây.)

## Hướng dẫn review PR #215

1. Kiểm tra `git status --short` xác nhận thay đổi mã nguồn chỉ nằm trong `apps/mobile/` và tài liệu bàn giao này trong `docs/07-development/`.
2. Đối chiếu nhanh 4 file trọng tâm:
   - [StudentChatbotTabScreen.tsx](../../apps/mobile/src/features/daily-diary/StudentChatbotTabScreen.tsx) (tab hỏi đáp kiến thức từng lượt + lối vào Student tới hội thoại ảnh).
   - [AiAgentConversationScreen.tsx](../../apps/mobile/src/features/ai-knowledge/AiAgentConversationScreen.tsx) và [conversation.tsx](../../apps/mobile/src/app/(app)/ai-knowledge/conversation.tsx) (theme sáng, phân quyền Student upload ảnh, preview/retry/lịch sử).
   - [aiAgentConversation.test.tsx](../../apps/mobile/src/__tests__/aiAgentConversation.test.tsx) và [chatbotWave6.test.tsx](../../apps/mobile/src/__tests__/chatbotWave6.test.tsx).
3. Nếu cần nghiệm thu UI vật lý trước khi commit/push: khởi động lại Metro với IP LAN hiện tại (`REACT_NATIVE_PACKAGER_HOSTNAME` + `EXPO_PUBLIC_API_BASE_URL`), mở tab Chatbot trên Expo Go, kiểm tra hỏi đáp từng lượt (không giữ ngữ cảnh giữa các câu hỏi), kiểm tra nút `+`/menu mở `/ai-knowledge/conversation` với tài khoản Student, preview/upload ảnh (chỉ khi bật cờ/dịch vụ phù hợp) và xác nhận Trainer-only không mở được upload ảnh của Student.
4. Khi đã duyệt working tree, thực hiện `git add`, `git commit`, đối chiếu/merge `main` (nếu cần trên GitHub) và `git push` theo quyết định của chủ dự án rồi kiểm tra CI trên PR #215.
