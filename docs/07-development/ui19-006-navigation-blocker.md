# UI19-006 — Bottom navigation không chuyển tab, người dùng bị kẹt ở Home.

Ngày: 30/11/2026. Worktree `devb-ui-v19-wave7a`, branch `codex/ui-v19-wave7a`.
Trạng thái: đã sửa source và regression tự động; CHƯA được người dùng duyệt QA. Không sang 7B; không stage/commit/push/PR/merge.

## Nguyên nhân và bằng chứng

SDK đang cài: Expo 58.1.0, expo-router 58.0.33, React Native 0.88.1. Đã đọc tài liệu version 58 và implementation TabRouter/Navigator thực tế trong node_modules.

SDK 58 tạo route instance khi điều hướng tới tab. `state.routes` chỉ chứa routes đã tạo, theo thứ tự ghé; `state.routeNames` chứa năm tab đã khai báo. `StudentTabViewport.navigateToTab` cũ tìm đích trong `state.routes`, gặp tab chưa ghé thì return trước dispatch. Đây là handler chạy nhưng không dispatch; không phải bằng chứng lỗi vùng click hoặc overlay.

Regression dùng ExpoRoot + layout `(app)/(tabs)/_layout.tsx` thật, Navigator/TabRouter thật, StudentTabPager, StudentTabShellContext và StudentBottomNav thật. Trước sửa: bấm Library từ Home vẫn ở `index`; bấm Profile vẫn ở `index`; mở `/profile` lạnh rồi bấm Home vẫn ở `profile`. Cả 4 regression ban đầu FAIL. Log `ui19-006-before.log` được giữ trong thư mục evidence.

Test cũ mock Navigator, dựng sẵn đủ năm routes rồi tự thay state sau dispatch mock. Vì vậy không phát hiện được route lazy hoặc chứng minh chuyển trang thực.

Regression tap nhanh còn phát hiện render-time active-tab guard làm rơi intent cuối khi queue chưa cập nhật state: Profile → Library → Coach → Chatbot → Profile có thể kết thúc ở Chatbot.

## Bản sửa

- `StudentTabPager.tsx`: kiểm destination theo routeNames; dispatch JUMP_TO qua navigator hiện tại để TabRouter tạo route mới. Active route/key lấy từ state.routes[state.index]; thứ tự swipe và animation lấy từ routeNames, không lấy thứ tự route instance. Các pane vẫn render descriptor thật, lazy mount, giữ state và disable pointerEvents khi inactive.
- `StudentBottomNav.tsx`: trong tab shell chuyển mọi tap cho TabRouter, kể cả tap vào tab đang render; router xử lý same-tab/no-op theo state đã commit và queue. Fallback ngoài shell vẫn giữ guard cũ. Không thêm state, timeout, navigator, toast hoặc router giả.
- `StudentTabShellContext.tsx` và các redirect/back link bị typecheck báo lỗi: dùng đường dẫn đầy đủ `/(app)/(tabs)` hoặc `/(app)/(tabs)/exercises` theo typed routes mới. Không đổi role predicates hoặc authority.
- Giữ swipe, khóa tương tác con và slide thuận/ngược. Nav nằm ngoài GestureDetector; swipeLocked chỉ disable pan, không disable nav. Không có thay đổi zIndex/pointerEvents để che lỗi.
- `jest.config.js`: cho phép transform ESM dependency `standard-navigation` của SDK 58; không mock navigator/router.

## Kiểm tra đã chạy

- 7 focused suites / 33 tests PASS: studentNavigationBlocker, studentTabsWave7a, routeGuard, dailyDiaryHome, exerciseNavigation, coachingNavigation, studentWorkoutPlanNavigation.
- UI19-006 có 6 integration tests: từng tab từ Home + quay Home; highlight/route/path/content/pane đồng bộ; tap lặp/nhanh; swipe sau jump xa; deep link lạnh; detail/back; khóa swipe vẫn bấm nav; modal filter Library thật mở/đóng; calendar Home thật giữ 400 ms và cancel; hướng animation với routes được tạo không theo thứ tự.
- Mock API/query, chart/nội dung nặng và host FlatList; giữ nguyên Library filter modal, Home calendar/useCalendarMove, navigator, pager và bottom nav. Jest gọi handler thật nhưng không chứng minh hit testing native/Web hoặc animation trên màn hình thật.
- Typecheck toàn apps/mobile PASS, sau khi cập nhật link nhóm tab. Lần đầu giới hạn 512 MB hết heap; lần cuối 1536 MB PASS. Không thay RAM preview.
- ESLint các file sửa: 0 errors, 6 warnings require() trong Jest factories (4 warning ở test Wave7A có sẵn, 2 ở harness mới).
- git diff --check PASS (chỉ cảnh báo Windows LF/CRLF).

## Runtime và bảo toàn

- Browser mở localhost:18781 bị origin approval gate từ chối. Không thử đường vòng. Chưa kiểm click/hit testing trên browser thực; chưa kiểm touch/swipe trên iPhone/Android. Không gọi tự động tests/bundle là QA PASS.
- Preview giữ Metro 18781 / proxy 18780 → backend 18782. Proxy/backend không restart (PID 12564/29148). Metro PID 19780 hết heap trong lúc kiểm bundle; đã khôi phục riêng Metro PID 16912 với đúng NODE_OPTIONS=--max-old-space-size=1536 và --max-workers 1, cùng source/API URL. Crash log được giữ. Không tăng RAM hay đổi DB.
- DB giữ `fitness_preview_wave6_20261129`; không gọi API mutation, reset/reseed/restore hoặc sửa dữ liệu Minh Hữu/QA.
- Worktree có nhiều thay đổi Wave6/SDK58/7A từ trước, được giữ nguyên; status đầy đủ lưu trong evidence. Các diff một dòng route group là bổ sung của UI19-006, không thay business guards.
- Web: http://localhost:18781 hoặc http://192.168.1.7:18781. Expo Go: `exp://192.168.1.7:18781`. QR: `qa-reports/ui-v19-wave7a-20261129/expo-qr-wave7a.png`.

Giữ preview chạy và chờ người dùng xác nhận navigation thực tế hoạt động. QA 7A chưa duyệt.

## Preview source cuối

- Metro sau khôi phục: `/status` chạy; Web HTML 200. Web dùng async route chunks: đã đọc URL chunk thật `(app)/(tabs)/_layout.bundle` do entry bundle phát ra, không chỉ kiểm entry chung.
- iOS live bundle 14,619,888 bytes SHA-256 `640e171ef5c890889cb918f3f7109567eaf6a7c1adfe864ae3b34e6e8761098b`.
- Web tab layout live chunk 7,733,582 bytes SHA-256 `cb15aff34c1fc00ddb00ff4f80bc6fc1193fcf7690d6bb386cc0dc8d11341581`.
- Cả hai kiểm được điều kiện `state.routeNames.includes(targetName)`, `tabOrder = state.routeNames`, bỏ guard routes.findIndex, và shell branch đứng trước active-tab guard. React Compiler đổi const thành var và loại comments; phép tìm chuỗi const/comment ban đầu không dùng làm kết luận stale bundle.
- `live-bundle-source-checks.json` lưu kết quả. Bundle/HTTP/source verification không phải kiểm click thực tế. QA vẫn chưa duyệt.
- Lần kiểm cuối: Metro 16912 / proxy 12564 / backend 29148 đều LISTEN đúng cổng 18781/18780/18782. Không đổi RAM, backend, proxy hoặc DB.
