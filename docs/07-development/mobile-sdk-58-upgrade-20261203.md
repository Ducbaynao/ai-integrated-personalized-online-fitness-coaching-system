# Mobile SDK 58 — nâng cấp và kiểm chứng 03/12/2026

Phạm vi: nâng nền tảng Student/Trainer Mobile từ Expo SDK 57 lên 58. Không thay quyết định nghiệp vụ, hợp đồng Backend/AI, model Vision, quyền truy cập hoặc dữ liệu miền. Không deploy hoặc thao tác ghi Git. Thay đổi có sẵn của người dùng được giữ nguyên.

## Cấu hình

| Thành phần | Trước | Sau |
|---|---|---|
| Expo | ~57.0.24 | ~58.1.1 |
| React Native | 0.86.3 | 0.88.1 |
| React / React DOM | 19.2.3 | 19.3.0 |
| Expo Router | ~57.0.22 | ~58.0.34 |
| Gesture Handler | ~2.32.0 | ~3.3.0 |
| Reanimated / Worklets | 4.5.1 / 0.10.1 | 4.7.1 / 0.13.0 |
| Jest / jest-expo | 29 / 57 | ~30.5.2 / ~58.0.16 |
| Android Gradle wrapper | 9.3.1 | 9.4.1 |

Các gói Expo, safe-area-context, screens, web và kiểu React/Jest đã đồng bộ theo compatibility check của Expo 58. Khai báo `react-test-renderer` chính xác 19.3.0 để tránh lệch renderer với React. Node đã dùng: 24.14.1; Java build: Temurin 21. Package và lockfile nằm tại `apps/mobile/`.

## Sửa tương thích

- Callback native RefreshControl trả `Promise<void>` thay vì trả object của TanStack Query. Callback đóng modal trả void và vẫn giữ guard khi đang submit.
- URL khởi động chấp nhận `undefined` như API mới; giá trị color scheme không xác định dùng giao diện sáng.
- Root layout khai báo `expo-status-bar` theo theme (`style="auto"`) để chữ/biểu tượng thanh trạng thái đọc được trên APK native; đã kiểm tra trực quan nền sáng sau restart.
- Hai bộ test modal điều chỉnh buổi tập và coaching chờ `act` bất đồng bộ; giữ nguyên các assertion về quyền, chống submit trùng và lịch sử.
- Android sinh lại từ template SDK 58; giữ nguyên application ID `com.anonymous.aifitnesscoaching`, manifest từ app config và tùy chỉnh CMake Windows qua config plugin có kiểm soát phiên bản. Thư mục native vẫn được Git ignore.
- Đã tái hiện lỗi prebuild với absolute Windows glob khi cwd là project root. Plugin `with-short-cmake-path` chuẩn hóa riêng absolute Windows patterns trước khi Expo native mods chạy, không sửa file trong `node_modules`; trên hệ điều hành khác không áp dụng workaround này. CMake staging ngắn được tái tạo sau mỗi prebuild.
- Cache Gradle của IDE bị giữ khóa, nên template được sinh trong thư mục tạm rồi đưa về dự án; native build dùng project cache riêng. Không đóng IDE hoặc dừng các tiến trình có sẵn của người dùng.
- Build C++ Reanimated gặp giới hạn đường dẫn của Ninja 1.10.2 đi kèm CMake 3.22.1. Plugin chỉ trên Windows đặt `android.cmakeVersion=3.31.6` (Ninja 1.12.1) theo [hướng dẫn Expo](https://docs.expo.dev/troubleshooting/windows-long-paths/). Máy đã có `LongPathsEnabled=1`; không sửa registry. Cấu hình Linux/iOS không bị áp dụng phiên bản CMake riêng này.

## Kiểm chứng đã đạt

| Kiểm tra | Kết quả |
|---|---|
| `expo install --check` | Dependencies are up to date |
| `expo-doctor` | 20/20 |
| `npm run typecheck` | PASS |
| Jest toàn bộ Mobile | 114 suite, 1.144 test PASS |
| `npm run lint` | 0 error, 12 warning trong test có sẵn |
| Metro/Hermes export Android | PASS, tạo bundle HBC ~6 MB |
| Android prebuild SDK 58 với plugin Windows | PASS |
| APK debug Android x86_64 | BUILD SUCCESSFUL, 309 task, exit 0 |
| Native runtime trên AVD Android 36 riêng | PASS: login, deep link, ASK history, photo picker, preview, multipart upload |
| Cold restart / SecureStore | Không cần login lại, tải lại được ASK và lượt ảnh từ API fixture |
| `git diff --check` | PASS |

APK đã tạo thành công tại `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (98.062.193 bytes, x86_64). Build dùng Gradle 9.4.1, Java 21, Build Tools 37, compileSdk 37 / targetSdk 36 / minSdk 24. Lượt thành công: 3m21s, 309 task (61 executed, 248 up-to-date), heap 1280 MB / metaspace 512 MB, `ActiveProcessorCount=2`, một Gradle worker. APK debug này dùng Metro, dành cho emulator x86_64; chưa phải bản release/ARM64 để cài trên điện thoại thật.

Runtime đã kiểm chứng trên AVD riêng `Pixel_8_SDK58`, Android API 36, RAM giới hạn 1536 MB. Giao tiếp API dùng HTTP fixture trên loopback, dữ liệu tài khoản tổng hợp và phản hồi đã lưu; không kết nối Backend thật, Docker hoặc OpenAI trong lượt UI này. Kiểm tra: đăng nhập, native deep link, đọc câu hỏi ASK, mở Android photo picker, preview, chọn ảnh và upload multipart. Fixture nhận **39.928 byte JPEG**, SHA-256 khớp ảnh đầu vào `e5f1bd93...02485`; request turn có operationKey. Sau force-stop/mở lại app, phiên SecureStore và lịch sử hai lượt vẫn được khôi phục, không login lần hai. Log app không có `FATAL EXCEPTION` trong các bước đã chạy. Đây là kiểm chứng tương thích client/native, không thay thế kiểm thử quyền Backend hay đánh giá model.

Các lượt lỗi trước được giữ để truy vết: tham số `-P` chưa quote trong PowerShell; subprocess fingerprint thoát `3221226505`; JVM báo thiếu native memory khi commit/pagefile chỉ còn khoảng 134 MB; Reanimated/Ninja báo đường dẫn quá dài. Đã sửa lệnh, dừng stack riêng để giảm tài nguyên và cập nhật CMake/Ninja, không coi các lượt lỗi là build thành công. AVD cũ cấu hình RAM 8192 MB được giữ nguyên; AVD mới kiểm tra với `-memory 1536`.

## Bằng chứng và giới hạn

[Thư mục kiểm chứng](../../reports/mobile/sdk58-20261203/) lưu kết quả và log sau khi hoàn tất. Bản sao package/lockfile, agent instructions và native SDK 57 gốc ở `D:/Projects/sdk58-upgrade-backup-20261203`, ngoài repository; không dùng Git stash/reset để bảo toàn thay đổi.

[Tổng hợp máy đọc](../../reports/mobile/sdk58-20261203/verification.json), [kết quả runtime](../../reports/mobile/sdk58-20261203/native-runtime-summary.json), [build log](../../reports/mobile/sdk58-20261203/native-build.log). Ảnh: [login](../../reports/mobile/sdk58-20261203/screenshots/02-native-login.png), [photo picker](../../reports/mobile/sdk58-20261203/screenshots/05-native-photo-picker.png), [preview](../../reports/mobile/sdk58-20261203/screenshots/06-native-image-preview.png), [sau restart và sửa status bar](../../reports/mobile/sdk58-20261203/screenshots/08-native-session-restored.png). Mã nguồn cuối cùng đã chạy lại đủ **114 suite / 1.144 test**, TypeScript, ESLint các file vừa sửa, `expo install --check`, `expo-doctor 20/20` và export Android/Hermes.

`npm audit --omit=dev` ghi nhận 3 dependency entries mức moderate trong chuỗi Expo → fingerprint → minimatch, 0 high/critical; toàn bộ dependency tree có 20 moderate. Đây là kết quả advisory của npm, chưa phải đánh giá khả năng khai thác trên ứng dụng. Không chạy `audit fix --force` hoặc tự đổi major ngoài SDK 58.

Kiểm tra iOS/Xcode, release/R8, ARM64/thiết bị vật lý, camera quét QR thật, push notification và web runtime chưa được nghiệm thu trong phiên nâng SDK trên Windows. Không gọi LLM trả phí. Thay đổi này không đóng gate phát hành tính năng hay xác nhận độ chính xác model. Stack fixture/Metro và AVD riêng đã dừng sau khi lưu bằng chứng; không thay `.env` hoặc trạng thái Docker trong lượt UI cuối.

Tham khảo chính thức: [Expo 58](https://docs.expo.dev/versions/v58.0.0/), [hướng dẫn nâng cấp](https://expo.dev/blog/how-to-upgrade-to-sdk-58), [Jest 30](https://docs.expo.dev/develop/unit-testing/), [Router 57→58](https://docs.expo.dev/router/migrate/sdk-57-to-58/).
