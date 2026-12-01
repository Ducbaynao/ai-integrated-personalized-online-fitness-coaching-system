# GymStar 3.10 — khảo sát và kế hoạch triển khai

Ngày 01/12/2026. Nguồn duy nhất: `fitness-home-prototype (1)`, bàn giao 3.10 ngày 30/11. Không sửa prototype. Checkout `devb-ui-v19-wave7a`, branch `codex/ui-v19-wave7a`, HEAD `4d9314b5688e80fc18bb49fecd370b0366744144`. SDK cài thực tế Expo 58.1.0 / Router 58.0.33 / RN 0.88.1; giữ nguyên. Inventory/backup các thay đổi có sẵn nằm ngoài repo ở `qa-reports/gymstar-v310-20261201/`; chúng không phải patch mới của lượt này. Không thấy chat khác đang chạy công việc trên checkout này trong inventory chat lúc tiếp nhận.

## Quyết định hiện hành và xung đột lịch sử

### Tiếp nhận tiếp tục ngày 01/12/2026 — thay thế các gate cũ bên dưới

- Chủ dự án **đã QA và duyệt V310-01**, gồm cách giữ điểm vào nhật ký. Các câu “chờ chốt entry”, “chưa duyệt 01”, “dừng QA” trong checkpoint lịch sử bên dưới hết hiệu lực. Không cần duyệt lại từng đợt.
- Được tự triển khai 02–06, review, focused tests, QA Browser và tích hợp; được fetch/tạo nhánh/worktree/commit/push/PR/Ready/merge commit, giữ nhánh. Required checks phải đúng head cuối; theo dõi CI main đúng merge SHA. Không bypass protection, force-push hay thay đổi domain/authority/AI core.
- Source tiếp nhận được sao lưu ngoài Git theo SHA256 và giữ nguyên tại `devb-ui-v19-wave7a` (HEAD `4d9314b5688e80fc18bb49fecd370b0366744144`). Worktree tích hợp riêng `devb-gymstar-v310-integration`, nhánh `codex/gymstar-v310-foundation`, base `origin/main` mới `9cf17fc` (PR #202). 169 đường dẫn có thay đổi được đối chiếu ancestor/main/source; ba file tự merge là AiKnowledgeScreen, QR screen tests và navigation docs; không còn conflict marker. Không thay Backend/AI/migration.
- PR Wave6 #201 đang draft, chưa merge; nội dung dark cũ bị thay bởi quyết định light. Foundation sẽ bao gồm dependency SDK58, Wave6, fix 7A và V310-01 đã duyệt; các đợt 02–06 tách nhóm tiếp theo. Không coi source test cũ là kết quả của worktree mới.
- Browser chính thức vẫn báo `Local browser access is unavailable for this chat`; đã yêu cầu kết nối cho chính chat này. Chưa có visual PASS/screenshots, không dùng native Chrome/CDP/headless để đi vòng. Tiếp tục code/contract/test độc lập trong lúc chờ.
- `npm ci --prefix apps/mobile --no-audit --no-fund`: hoàn tất, 1342 packages. Typecheck foundation PASS; focused 6 suites / 69 tests PASS (Home, shell, UI19-006, Chatbot, QR, AiKnowledge trên main). Lint toàn Mobile lần đầu OOM ở heap1024; chạy tuần tự lại heap1536: 0 errors (warning require có sẵn/harness). Diff staged check PASS sau bỏ hai dòng trắng EOF. Browser vẫn blocked; native NOT RUN. Foundation chuẩn bị draft PR, chưa đủ điều kiện merge.

| Đợt | Trạng thái hiện hành |
|---|---|
| V310-01 / foundation | Chủ dự án đã duyệt; commit `1510f98`, draft PR #203 trên main `9cf17fc`; CI đang chạy, Browser blocked |
| V310-02 | Đã dựng editor bản soạn/ngày, bài từ catalog, hiệp/lần/giây/tạ, bữa dự kiến và library preview/rebase; lưu combined bị khóa do thiếu contract |
| V310-03 | Inbox search/initials/tên từ quan hệ thật, connection sheet, chat bubbles, chat → planner theo relationship; composer còn cần đối chiếu Browser |
| V310-04–06 | Đang triển khai; Browser QA chưa chạy; native NOT RUN |

Đây là tài liệu tiến độ chung. Evidence kỹ thuật nằm ngoài Git ở `qa-reports/gymstar-v310-20261201/continuation`; không tạo handoff riêng cho từng lỗi.

- Chủ dự án chốt trong chat ngày 01/12: **toàn app LIGHT MODE**, kể cả Chatbot, QR, navigation, composer và modal; không công tắc theme, không theo OS. Camera thật giữ ảnh thật. Nền tối trong HTML là lỗi thiết kế, không triển khai. Quyết định này thay các mô tả dark cũ của bàn giao và Wave6; không sửa nguồn mẫu.
- `index.html` là shell chung Student/Trainer. Cập nhật 3.8 ưu tiên hơn mục 18/`coach-dashboard.html` dashboard HLV riêng. Role demo/localStorage không phải session/capability thật.
- Home 3.10 là lịch **dự kiến chỉ đọc**; không kéo đổi lịch, không tự ghi đã ăn/đã tập theo đồng hồ. Home mới không dùng actual workouts làm planned rows.
- Điểm vào ghi tập tự do/ăn thực tế **CHỜ CHỐT**. Giữ màn nhật ký cũ và toàn bộ route/services/writers; không thêm CTA Home hoặc hub Cá nhân. Route tương thích `/diary` bảo toàn màn ngày cũ; chưa coi direct route là điểm vào đã được duyệt.
- Bản mẫu cho phép sửa/kéo kế hoạch HLV thành personal bằng đổi source. App không được port hành vi này qua authority HUMAN_COACH. Thiếu atomic command cho whole-day workout+meal không được ghép nhiều POST rồi báo lưu nguyên khối.
- `home-dashboard.js` cộng kcal kế hoạch qua giờ; đó không phải actual. Chưa thấy meal-plan contract: Home chỉ hiển thị workout dự kiến thật và trạng thái thiếu thực đơn; card kcal tiếp tục đọc actual Food Log và phải ghi rõ nguồn trong nhãn truy cập/popup. Khác biệt cột kcal kế hoạch được ghi nhận, không bù bằng fixture.

## Ma trận màn/nút — nguồn — contract — quyền

Phân loại: **A** có contract tái sử dụng; **B** một phần/adapter; **C** chưa thấy domain/API tương ứng trong checkout; **D** chỉ mock/hiệu ứng. Có source không chứng minh runtime/native đã hoạt động.

| Màn / nút | Nguồn mẫu | App / service thực tế | Quyền và lifecycle | Loại / đợt |
|---|---|---|---|---|
| Shell 5 tab, tiến/lùi/swipe | index nav, unified-role.js | TabRouter, StudentTabPager/Context, StudentBottomNav | Session + capability; routeNames là thứ tự, active route là nội dung | A; V310-01 |
| Home cân nặng nhỏ/lớn | index #weight-summary, home-dashboard.js | Measurements GET; useSevenDayWeight; chart read-only | Student của chính actor, VALID + đơn vị mass; thiếu giữ null | A; 01 |
| Home kcal nhỏ/lớn | index #calorie-summary, homeIntake | useSevenDayEnergy → Nutrition day GET | Actual có completeness; không lấy target/planned qua giờ làm actual | B; 01 đọc actual, meal-plan cần Dev A |
| Timeline, chọn ngày/tháng | index #home-agenda/#home-calendar-dialog, renderDayTimetable | workoutScheduleApi.list; workoutPlanApi.version; shared calendar | Chỉ đọc planned occurrence/version/session thật, bỏ CANCELLED/RESCHEDULED; không dùng Actual | B; 01 workout; C phần meal-plan |
| Ghi tập tự do / ghi ăn | form cũ còn trong index | /diary, /workouts/current, /workouts/history, /nutrition; DayDiaryModal/loggers | Giữ guards, command identity, dữ liệu lịch sử | A; giữ nguyên, entry chờ chốt |
| Cá nhân hóa / chọn ngày / editor | personal-planner.js/css | /personalize; workout plans/schedule/proposals hiện có | SELF_DIRECTED vs HUMAN_COACH do backend; Trainer theo subject/scope | B; 01 mapping + read-only, 02 editor |
| Lưu mẫu / nhiều ngày / rebase / áp dụng | plan-library.js/css, coach-planner.js | WorkoutPlan/version/schedule batch mới chỉ workout | Template snapshot khác assignment; actor/recipient riêng; atomicity thiếu cho workout+meal | C phần combined template/meal/day-command; 02 cần contract Dev A |
| Đề xuất nhận / preview / quyết định | personal-planner + student-messenger | schedule/change proposal APIs và NutritionProposal riêng | Student quyết định từng domain; không có combined accept whole-day meals+workouts | B/C; 02/03, không ghép quyết định |
| Tin nhắn inbox / hội thoại / composer | student-messenger.js/css | /messages → ChatInboxScreen; /chat/[id], chatApi, realtime | Coaching period Student/Trainer; historical read, current send; session/epoch guards | A cơ bản, B identity/preview inbox; 01 entry, 03 diện mạo |
| Chat → thiết kế cho học viên | unified-role.js, coach-planner.js | relationship workspace/program/schedule proposal routes | eligible Trainer + đúng Student/sharing/current period; draft actor/subject | B; 03, không chọn role demo |
| Bạn bè / nhóm / reaction / gọi / voice | messenger-connections.js, social handlers | Không thấy friendship/group/reaction/call APIs; attachment thật giới hạn MIME | QR coaching không tạo friendship; không fake send/success | C/D; ngoài tích hợp nếu chưa duyệt domain |
| QR / hồ sơ tối thiểu / invitation | index scanner, messenger-connections | /coaching/qr, /my-qr, /qr-profile; coachingQrApi/controller | Backend-issued capability code; invitation/acceptance riêng, không tự mở quyền | A hiện có F12 Dev A; chỉ entry ở 01/03, native QR chưa kiểm |
| Chatbot | index chat | StudentChatbotTabScreen/ChatbotSession; AiKnowledge API | F01 INFORMATION, không Apply; giữ capability/epoch/abort, không sửa AI/RAG | A light giữ bố cục; 01 dùng lại |
| Cá nhân / sửa thông tin / avatar/social | index student-profile, unified-role.css | StudentPersonalScreen/studentProfileApi; TrainerProfileScreen | identity/capability thật; avatar/social không thấy contract tương đương mọi field mẫu | B/C; 04, giữ màn hiện có |
| Nhãn/viền HLV | unified-role.js/css 3.10 | capabilities.canCoach + trainer verification/activity | Chỉ thông tin xác minh thật, không chỉ role name | B; 04 |
| Đăng ký HLV / upload / submit / pending | coach-application.js/css | trainerProfileApi/trainerApplicationApi; admin application decisions | Submit certificateIds/documentMediaIds/applicantNote; upload TRAINER; admin quyết định, không tự đổi role | B: mẫu name/DOB/gender/contact/achievements không đủ contract, không nhét vào note; 04 |
| Body map / thước / hold / nhập tay | index SVG + metric interaction | StudentPersonalScreen, measurementApi + /metrics | append-only record/correction; drag preview release once, cancel no write; thiếu unknown | B; 05; FOREARM/SMM không map bừa MUSCLE_MASS/upper arm |
| InBody form 92 trường/history/PDF | inbody-report.js, PDF/fonts/assets | Measurements có metric/time-series; chưa thấy report aggregate 92 fields | Không partial save im lặng; missing dash; PDF saved source, không DEMO | C report aggregate/atomic form/PDF adapter; 06 cần Dev A |
| Exercise catalog/detail | index library còn tương thích | /exercises, /exercises/[id], exerciseApi | Giữ deep links/catalog thật; chuyển ra Stack, không còn tab Thư viện | A; 01 giữ route, picker 02 |

Nguồn backend đã đối chiếu: ChatController/chatApi (conversation chứa period/student/trainer, chưa có peer profile/last-message trên list); WorkoutPlanController/workoutPlanApi/version + schedule calendar/batch/change; NutritionBasic/Strategy/FoodTextAnalysis (Food Log/target/proposal, không phải meal plan); MeasurementController/metric catalog/migrations; TrainerProfile/Application DTO/controller/upload/admin; CoachingQrController. Gap là kết luận trên checkout đã khảo sát, không tuyên bố chưa tồn tại ở branch khác.

## Chia đợt và gate

1. **V310-01**: shell 5 tab Home/Cá nhân hóa/Chatbot/Tin nhắn/Cá nhân chung hai capability, Home header/gradient/hai chart/popup/calendar/timeline chỉ đọc. Tái dùng màn inbox + lịch chỉ đọc làm điểm đến thật; chưa dựng editor/kho/social. Giữ route cũ, không nới quyền. Giữ fix lazy routes, queued taps, swipe click suppression, animation thứ tự. Dựng preview rồi dừng QA.
2. **V310-02**: Cá nhân hóa/editor/kho, sau gate 01 và contract gaps. Không áp dụng combined day bằng POST độc lập; tách actor/recipient draft và lịch sử actual.
3. **V310-03**: inbox/chat/Trainer recipient context dựa API thật; phần friendship/group/reaction/call chỉ sau domain được duyệt. Giữ F12 QR semantics.
4. **V310-04**: Cá nhân/application/upload dựa trường lưu được; giữ picker cancellation/session/late response và admin workflow; không đổi PT years thành training months.
5. **V310-05**: body map/rulers, catalog metric đúng nghĩa, history/cancel/one-write-release.
6. **V310-06**: InBody/PDF sau contract report/atomic form; adapters Web/iOS và các màn phụ còn nối. Không xóa route chỉ vì không có trong mẫu.

## Evidence và giới hạn lúc khảo sát

Browser supported `cua.getState()` trả **Local browser access is unavailable for this chat**. Không mở browser khác/native Chrome/CDP/headless để đi vòng. Vì vậy các trạng thái mẫu Student/Trainer, screenshots before/after, click/drag/keyboard/animation và đối chiếu 360/390/430 đều **NOT RUN — BLOCKED**. Đọc HTML/CSS/JS và test/source không thay visual PASS. Static server riêng nếu dựng chỉ bind localhost; không chiếm QA ports.

Bộ check*.cjs của prototype kiểm mock DOM/localStorage và có script ghi PDF output. Không chạy chúng trực tiếp trong thư mục nguồn chỉ đọc. PDF mẫu và assets chỉ phục vụ thiết kế, không import DB; licensing assets theo từng nguồn, không tự coi toàn bộ package là được phép copy. V310-01 dùng native vector/platform symbols và font Be Vietnam Pro đã có.

QA 7A trước chưa được chủ dự án duyệt. V310-01 cũng chưa duyệt. Không stage/commit/push/PR/merge và không sang 02 trước gate.

## Checkpoint V310-01 sau triển khai

- Đã có code shell/Home và các điểm đến thật thuộc ranh giới 01. Màn nhật ký cũ được giữ nguyên về nội dung/logic trong `LegacyDailyDiaryScreen` (chỉ đổi tên export), có route `/diary` Student-guarded; chưa tự chọn điểm vào UI thay chủ dự án.
- `PersonalizationTabScreen` hiện là lịch chỉ đọc, preview ngày và link đến giáo án/lịch/catalog thật. Editor/kho/move whole-day là 02, chưa triển khai. Messages dùng inbox coaching thật; QR/coaching nằm trong header. Chưa có friend/group/reaction/call UI giả thành công. Trainer Profile hiện có dùng trong shell chung, thêm lock khi nhập/edit/upload và nhả khi rời tab; chưa redesign/application 04.
- Focused 10 suites / 95 tests PASS; sau chỉnh icon lịch dấu cộng, chạy lại riêng Home/shell 3 suites / 18 tests PASS. Typecheck toàn Mobile PASS; lint các file đổi 0 lỗi/6 warning require() có sẵn trong harness; icon lint 0 lỗi. `git diff --check` PASS. Không chạy full Backend/Mobile, migration hoặc seed.
- Lượt Jest đầu heap 768 MB OOM chưa có PASS. Đã tách effect clock khỏi dependency QueryClient (harness cấp client mới mỗi render) và chạy focused tuần tự 1024 MB. Các lỗi type/lint/trailing whitespace và một kỳ vọng route Trainer cũ được sửa trước checkpoint; log các lần FAIL được giữ. Đây không phải finding browser.
- Preview Web `http://localhost:18781`; static mẫu `http://localhost:18790` chỉ bind `127.0.0.1`. Backend 18782/proxy 18780 được khôi phục khi thiếu, DB đang chạy được giữ nguyên. Backend tiếp tục dùng JAR preview có sẵn từ checkout Wave6, không build Backend mới. Metro CI=1, heap1536MB/1 worker; cần restart Metro sau sửa source vì tắt watch.
- Launcher riêng ngoài repo `qa-reports/gymstar-v310-20261201/start-v310-preview.ps1` sửa cách quote đường dẫn proxy có dấu cách; không đổi launcher/prototype gốc hoặc credentials. Dùng `-RestartMetro` để nạp thay đổi; kiểm PID/port trước khi chỉ dừng Metro của preview.
- Báo cáo, status trước/sau, backup 149 file dirty có sẵn, incremental diff riêng của task, source hashes, logs, PDF nguồn đã render và blocker tại `qa-reports/gymstar-v310-20261201/`. **Không có ảnh app before/after** vì Browser bị chặn. Native/iPhone/Android đều NOT RUN. HTTP/bundle/test không đóng gate visual; chưa được gọi V310-01 hoàn tất QA.

## Checkpoint tiếp tục V310-02/03 (chưa visual QA)

- Planner thêm Kho giáo án đúng vị trí trước calendar; chọn ngày đã qua chỉ đọc. Ngày hiện tại/tương lai mở bản soạn với catalog thật, hiệp/lần hoặc giây/tạ, giờ tập, ba bữa dự kiến, kcal chưa biết để trống, kiểm tra nội dung, xác nhận bỏ bản soạn. Draft tạm trong memory phân tách actor/capability/authEpoch/capabilityEpoch/recipient/date; không localStorage, không ghi actual.
- Kho có form tên/ngày bắt đầu và xem trước snapshot deep copy giữ khoảng cách ngày qua tháng/năm; chưa có mẫu giả. Lưu mẫu/áp dụng combined bị khóa, lý do cạnh nút. Lịch/workout plan/proposal hiện có vẫn mở bằng route thật, không đổi HUMAN_COACH thành personal. Chưa hỗ trợ kéo dời whole-day thiếu atomic command; không gọi nhiều POST giả nguyên khối.
- Trainer chọn từ quan hệ ACTIVE có trainerId đúng actor; query lịch đúng subject qua endpoint Trainer hiện có, backend giữ authority. relationshipId từ chat chỉ là lựa chọn; phải tìm lại trong list của actor. Không suy quyền từ avatar.
- Inbox search theo tên đã xác minh từ đúng studentId/trainerId/counterparty; không raw UUID, online/unread/last-message giả. Chỉ timestamp và sendAllowed từ API; tên không tải được dùng “Hội thoại huấn luyện”. Connection sheet giữ QR coaching, My QR và quan hệ thật; friend/group disabled. Chat giữ callback gửi/receipt/attachment/linked resource và toàn bộ session guards; thêm bubbles, avatar initials, nút vào planner chỉ Trainer đủ capability + relation ACTIVE + conversation sendAllowed.
- Typecheck PASS. Focused 3 suites / 22 tests PASS (chat screens, shared tabs, scope/rebase/validation/participant isolation). Focused lint 7 files PASS 0 warning/error; lần gọi đầu từ repo root thiếu ESLint config, đã gọi lại đúng cwd Mobile. Không chạy full test/build, migration hoặc ghi QA data.
- Browser 360/390/430, gesture/keyboard/modal thực, ảnh prototype/app và iOS/Android vẫn NOT RUN/BLOCKED. Chưa Ready/merge. Màn editor/kho này là UI có giới hạn tích hợp rõ ràng; không tuyên bố combined domain đã hoạt động.


## Ưu tiên sửa CI PR #204 — 01/12/2026

Theo chỉ dẫn chủ dự án, tạm chưa tạo PR phụ thuộc mới. PR #204 head `412a73bd06c11bbfff9d6d7a62719ec54757fe6b` thiếu commit foundation `17305e0b647dce7bb34f744c62557fab8c9bf926`; run `46602630599` có5suite/10test FAIL và1669PASS. Đã merge foundation vào **đúng nhánh** `codex/gymstar-v310-planner-messages` trong worktree CI riêng; phần 04–06 đang làm dở được giữ nguyên ở integration worktree, không lẫn vào patch CI.

- Xác minh bằng source + real ExpoRoot/Navigator regression: Stack chứa child `(tabs)`; các nút Profile/onboarding chủ đích vào `/(app)/(tabs)`, URL công khai vẫn `/`. Regression mới kiểm cả `/(app)` lẫn explicit `(tabs)` đều về Home, detail rồi Back đúng; cold `/profile` deep link và tab/route/highlight vẫn được bảo vệ. Các expectation route nội bộ trong8test lỗi được cập nhật; các assertion payload, refresh capability, duplicate submit, conflict, permission và lỗi giữ nguyên.
- Hai assertion timezone không bị bỏ/giảm: khôi phục nhãn ngắn cho tài khoản có múi giờ ngoài mặc định ngay dưới ngày Home. `resolveDiaryTimezone(user.timezone)` và query day/month bounds giữ timezone tài khoản; dữ liệu lịch đã lưu vẫn render timezone của record qua `formatRecordedScheduleTime`, missing timezone được đánh dấu rõ thay vì giả đoán. Không đổi nguồn actual/calories/completion.
- Focused cuối: **8 suites /67 tests PASS** gồm5suiteCIđỏ, routeGuard, shared tabs và real navigation/Back/deep link. Không nâng timeout/tắt rule/bỏ test/khôi phục dashboard cũ. Đã chạy đúng một full Mobile Jest tuần tự heap1536MB sau sửa source cuối: **155 suites /1680 tests PASS**. Lint toàn Mobile **0 errors/18 warnings require có sẵn** và typecheck **PASS**, chạy tuần tự. Diff check PASS. Fetch origin mới xác nhận main vẫn `9cf17fc`, foundation vẫn `17305e0`; không có main mới bị bỏ qua. Browser route/gesture/visual vẫn NOT RUN do quyền truy cập, không dùng Jest thay browser PASS.
- Foundation #203 run475 (`46605963804`) đã **PASS cả6jobs**, gồm Backend và Mobile full test/lint/typecheck trên head17305e0. #203/#204 vẫn draft, chưa merge; chỉ theo dependency khi CI đúng head cuối xanh và các điều kiện QA còn lại được đáp ứng.

## Chủ dự án duyệt preview và cho tích hợp theo nhóm — 01/12/2026

- Chủ dự án đã tự QA và duyệt bản Expo Go đang phục vụ: integration branchcodex/gymstar-v310-body-inbody HEAD3e7fa81 cộng31filelocal; kiểm lại toàn bộ SHA256 khớp manifest trước hành động. Không yêu cầu duyệt lại. Đây là nghiệm thu của chủ dự án; không biến các ca browser/native chưa tự chạy thành agent PASS.
- Workflow mới thay gate cũ: tự review/test/PR/CI/merge theo dependency; Browser bổ sung, không chặn Ready chỉ vì công cụ. Sau2–3PR hoặc một luồng lớn mới gửi checklist nhóm. Backend gaps và Chatbot frontend-only giữ nguyên.
- Foundation #203 merge commit21555acaae4cc8a79f5c87d6b1dba975b2e817b3 sau6/6CIgreen exacthead17305e0, main trướcmerge9cf17fc. Main CI đúngmergeSHA đang theo dõi. #204 được cập nhật main và base main, không dựa CI context cũ.
- Hai thay đổi đã nằm trong preview được duyệt: AI conversation unauthorized redirect về public Home `/` (không sửa AI core), legacy parent-group regression có Href cast có chú thích vì generated leaf routes Expo58 không khai báo alias cũ. Runtime regression vẫn chạy chính alias `/(app)` và kiểm content/Back; không giảm assertion. Typecheck với generated route declaration PASS, focused3suites/42PASS; fulltest cũ bị ngắt khi chủ dự án muốn tựQA, không tính PASS, chạy lại tuần tự trên source cuối trướcpush.
