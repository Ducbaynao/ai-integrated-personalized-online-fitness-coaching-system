# GymStar implementation checkpoints — đọc theo thời điểm

> Điều hướng hiện hành03/12/2026: [GymStar canonical](../06-ui-ux/references/gymstar-prototype-reference.md) xác định prototype/import/coverage và quyết định visual mới. Các checkpoint, source SHA, audit, NOT RUN, API gap, “chưa QA duyệt”, “chỉ preview” và gate/Git instructions bên dưới là lịch sử tại mốc được ghi, không tự mô tả mọi checkout/runtime hiện tại hoặc ghi đè chỉ dẫn mới của owner. Giữ nguyên evidence; không coi phần đã code là VERIFIED. UI font system đã thay baseline Be Vietnam Pro, nhưng PDF font nhúng và audit cũ được giữ riêng.

## Tiếp tục sau nghiệm thu #203–#207 — 01/12/2026

### Phản hồi QA mobile sau #210: Back InBody / thước cân

Owner báo lỗi nút Back InBody và thước không giống mẫu; chưa mô tả đủ để chốt nguyên nhân iPhone. Tiếp nhận source sạch2840272 trên nhánh sửa riêng. Browser chính thức bị từ chối cả trước/sau reset phiên (`Local browser access is unavailable for this chat`); không dùng native Chrome/headless đi vòng. **Chưa tái hiện thao tác thật trên Web/iPhone/Android**, không có ảnh app/prototype360/390/430 và không coi regression là visual PASS.

Kiểm tra tự động: focused5suites/22PASS trước field-grid follow-up; fullMobile cuối167suites/1728PASS (134.9s), gồm geometry0.1kg, disabled-cycle cancellation, error1write/restoreunknown và InBody thực trên navigator; typecheckPASS, UXdocs18filesPASS, diffcheckPASS. Không tăng timeout/giảm assertions. Patch lint0errors/0warnings sau bỏ warning dependency bằng owner identity có dữ liệu thật. Runtime vẫn giữ nguyên trong lúc kiểm; không DB/migration/media/credentials/businesswrites.

| Phân loại | Bằng chứng / xử lý |
| --- | --- |
| Owner-observed defect | Back InBody: chưa xác nhận biểu hiện hoặc nguyên nhân trên thiết bị. Tách layout/hit testing (NOT RUN) khỏi route/draft regression. Đưa Back vào header cố định trong SafeAreaView, ngoài ScrollView; dismiss bàn phím rồi request rời form có guard trực tiếp. Native Back vẫn qua usePreventRemove; Continue giữ draft, Discard không save/export, old intent không replay lên form mới. |
| Sai khác thiết kế xác minh từ source | HTML index dòng24–25/371/393: thước70px/radius14, kim đỏ ở giữa, vạch0.5kg/major5kg và16px/kg. Bản cũ78px/kim tím,11số cách đều và làm tròn tâm nên hình không theo giá trị0.1kg. Dựng lại dải vạch di chuyển theo số thực dưới kim cố định, nền gradient và fade theo mẫu; readout bên phải bấm để nhập chính xác. Không thumb/range slider. |
| Defect cancellation | Bản cũ đã hủy release write khi disabled nhưng có thể hiện lại preview cũ sau enabled, trước khi release. Hủy timer/gesture theo owner(value/disabled/sessioncallback); preview dùng cùng owner identity nên không sống lại. Hold400ms không ghi khi release, cross-axis/cancel/unmount0write, drag chỉ preview và release1write; mất kết nối giữ reading server/unknown và chặn ghi trùng khi kết quả bất định. Regression bổ sung kiểm reading ngay sau re-enable, trước callback release. |
| Sai khác bổ sung | InBody field grid trong HTML2cột, app1cột. Dùng2cột co giãn cho numeric/text, ngày giờ/select rộng cả hàng; header luôn tới được, không thêm chức năng lưu phiếu. |
| Khác biệt có chủ đích | Dải lấy min/max metric catalog thật; không clamp250kg theo mẫu khi catalog cho giá trị lớn hơn. Unknown vẫn“—”, vị trí mặc định70 không thành measurement. All light kể cả QR/Chatbot thay dark HTML. Nguồn saved/authority/API/history giữ nguyên. |
| Gap Backend | Giữ backlog BE310 đã chốt, không thêm combined plan, social, avatar, SMM/forearm/calf, clear hoặc aggregate InBody persistence; Chatbot frontend only. QA JAR/V66 không mặc định có AgentV67–V69. |

Rà source bổ sung toàn nhóm Home/chart/timeline/day popup, planner/editor/library/proposal, inbox/composer/QR, Student/Trainer/application, body/rulers/measurement input và các detail/modal từ5tab dựa inventory96route của#210. Không tự sửa phần chưa có evidence sai khác; đối chiếu visual cùng viewport và hit testing/keyboard/native Back/swipe vẫn **NOT RUN** vì Browser bị chặn. Đây là giới hạn kiểm chứng, chưa có kết luận “y hệt mẫu”. Không ghi measurement lên tài khoản thật; mutation count/error dùng synthetic mocks.

Checkpoint tích hợp: #208 exacthead346ea234 đạt6/6CI run46664101197, merge commit b217882f5eafca840e9fefe77f166e6e0d060212; giữ branch nguồn. Final local Mobile của#208 gồm164suites/1711PASS sau regression403 ở trang tiếp theo: denied phải giấu toàn bộ số đo, lỗi mạng vẫn giữ trang đã tải. Preview vẫn a360e1f, không đổi dữ liệu QA.

#209 đã nhập mainb217882 và chuyển basemain. CI head006584c có1testFAIL/1713PASS: danh sách ngoại lệ system font cũ vẫn chờ5file đã chuyển sang font thật. Xóa đúng5ngoại lệ đã hết, giữ AST guard cấm synthetic face và kiểm mọi registeredface; không tắt test/rule hoặc khôi phục font cũ. Sau sửa: fontfocused2suites/7PASS, typecheckPASS, linttest0/0, fullMobile165suites/1714PASS (104s), chạy tuần tự. Chờ CI head mới trước Ready/merge; visual/native vẫn NOT RUN.

Chủ dự án đã QA và duyệt preview tích hợp `a360e1f`. Quyết định mới thay các gate tạm dừng và nhãn chưa duyệt #207 trong lịch sử bên dưới. Remote main đúng SHA này, CI `46642893539` completed SUCCESS 6/6; không có PR mở khi tiếp nhận. Preview vẫn giữ nguyên source được duyệt trong lúc code trên checkout riêng. Không sửa Backend/AI core/migrations hoặc dữ liệu QA.

### Checklist rà phần còn lại

Danh mục kiểm kê: 96 route/layout tại `src/app` (kể cả auth/onboarding), ánh xạ tới screen thực; evidence `continuation/remaining-route-inventory.json` ở thư mục QA hiện hành. Đây là rà source, không thay visual/native acceptance. Mọi nhóm đều đối chiếu loading/empty/error/denied/unknown/pending/success và nội dung dài khi áp dụng; trạng thái không thuộc lifecycle không được dựng giả.

| Nhóm màn / trạng thái / thao tác | Kết quả rà source và regression (visual/native tách riêng) |
| --- | --- |
| Shell 5 tab, lazy/tap nhanh/swipe, highlight/route | Giữ bản đã duyệt #203–#207 và regression navigation thật; native swipe/animation agent NOT RUN |
| Home, 2 chart popup, timeline, chọn ngày/tháng | Giữ bản đã duyệt; planned/actual, null, account/record timezone không đổi |
| Cá nhân hóa, người nhận, calendar/day editor, exercise picker, kho mẫu/preview/rebase, proposal | Bản soạn tách actor/subject/session; combined write và kho mẫu server vẫn disabled theo backlog; giữ các API workout riêng |
| Chatbot, menu, hỏi đáp/detail/history, summary và preview AI | Đã rà typography/keyboard/modal, sửa font và nhãn kỹ thuật; chỉ frontend, F01/F02/F03/F04 presentation, không sửa orchestration/model hoặc payload |
| Inbox/conversation/composer/linked media, QR scan/my QR/minimal profile | Đã rà safe area/keyboard/light/Back; giữ chat/QR API thật, friendship/group/call/voice vẫn chưa hỗ trợ |
| Student/Trainer profile/editor/application/upload/confirm/status | Giữ guards và dữ liệu; sửa face font còn sót, giữ bản soạn mở rộng khác hồ sơ đã lưu |
| Body map/rulers/hold/manual input, lịch sử và correction | Rulers giữ nguồn/units; đồng bộ modal vào GymStarSheet, lịch sử phân trang, chặn callback/response cũ, prefill correction từ đúng số đo |
| InBody 92 trường/discard/validation/PDF confirm/export/cancel/error | Bổ sung xác nhận theo HTML; snapshot chỉ số đã lưu; Hủy vô hiệu callback, lỗi giữ popup để thử lại cùng snapshot; chưa có full aggregate persistence |
| Diary/workout execution/history/exercise catalog/detail/filter và Nutrition/food analysis | Đã rà và đồng bộ thiết kế bổ sung theo cùng tokens/cards; giữ route/writers, typography/keyboard/vùng bấm và trạng thái API |
| Plan/builder/version/history, schedule/batch, proposals/change/recurrence và appointments | Thiết kế bổ sung; đồng bộ component dùng chung/kích thước nội dung, không thay command/retry/authority |
| Goal/version/transition/proposal, progress/photos/attention | Thiết kế bổ sung; bổ sung safe area/keyboard cho popup cũ, giữ lịch sử và human confirmation |
| Redirect cũ/deep link/Back/notification và auth/onboarding | Đã đối chiếu caller, giữ entry tương thích; chat inbox chuyển về Messages, detail routes giữ nguyên; regression navigator thật/notification PASS trên source tích hợp; không xóa route chỉ vì prototype không vẽ |

Browser chính thức trả `Local browser access is unavailable for this chat` ở lần kiểm mới. Visual 360/390/430 px và native keyboard/swipe/PDF share của agent **NOT RUN**; không dùng callback/Jest/HTTP200 thay visual PASS. Chủ dự án nghiệm thu bản cũ không tự bao phủ các follow-up này.

### Rà cuối các entry, Back và bản nhập

Source tích hợp dependency#209 head5a60396: focused13suites/94PASS; fullMobile167suites/1724PASS (116.5s); typecheckPASS; lint toànMobile0errors/18warnings require có sẵn; UXdocs18requiredfilesPASS và diffcheckPASS. Không chạy song song các lượt local nặng. Hai lỗi lint component đã sửa, Jest setup khai báo import globals thật thay vì tắt no-undef. Không có warning gradient `.55` trong focused body/ruler sau sửa.

- Đã rà danh mục96route/layout và352module reachable bằng import/caller từ route. Sáu component cũ không có caller trong phép quét tĩnh được giữ nguyên; không xóa dựa riêng vào phép quét. `/chat` chuyển tới inbox `/messages` tương đương trong5tab; detail hội thoại và deep link vẫn giữ. Catalog exercise dùng header Back trong SafeAreaView của màn, bỏ nút trần bên ngoài. Đây là rà source và regression, không phải visual acceptance.
- Các màn bổ sung chưa có HTML (goal/progress/nutrition/appointment/plan/schedule/proposal/recurrence/execution/catalog) giữ cùng token/card/header và nút Back về stack thật; cold deep link có parent hợp ngữ cảnh. Không đẩy mọi Back về Home hoặc thêm hub dưới Đăng xuất. Notification cũ sau đổi actor/session/capability/unmount không ACK hoặc điều hướng; route từ payload không được tin cậy.
- Profile Student/Trainer và workout plan builder bảo vệ bản nhập khi Back bằng navigator Expo58 thực; Tiếp tục giữ nội dung, Bỏ chỉ bỏ bản nhập hiện tại. Khi chờ lưu không rời trước kết quả; chỉ authoritative save mới giải phóng guard cho điều hướng thành công. Giữ các diff PATCH, command/retry identity và tài liệu đã upload, không xóa media khi bỏ lựa chọn bản nhập.
- Body map: chạm InBody mở form, giữ400ms mở xác nhận PDF chung; nhả sau giữ không mở thêm form. Snapshot PDF chỉ từ số đo đã lưu; read/permission lỗi làm confirm cũ vô hiệu, không nhận bản nhập. Gradient `offset=".55"` bị react-native-svg15.16 coi không hợp lệ và trả0; đổi sang số0.55, giữ màu/path/11vùng metric.
- InBody bổ sung phần tóm tắt và accordion lịch sử tối đa8lần đo đúng bố cục, ghi rõ bản nhập chưa lưu/không PDF. Ngày giờ dùng date picker+giờ rõ ràng, kiểm ngày thật/số hữu hạn/đơn vị; không thêm aggregate persistence. Student hero hiển thị giới tính thật/unknown; đơn HLV tính tuổi từ ngày sinh theo ngày tài khoản và giữ đầy đủ giá trị giới tính API, kinh nghiệm PT vẫn tính bằng năm.
- Trước đồng bộ dependency cuối: typecheck PASS;21focused suites/275testsPASS. Lint phát hiện2lỗi (render prop mang ref và callback khai báo sau); sửa cấu trúc component/thứ tự khai báo, không tắt rule. Kiểm lại và full Mobile trên source tích hợp cuối được ghi tại checkpoint kế tiếp. Browser360/390/430 và native iPhone/Android vẫn NOT RUN; không tác động DB/API ghi thật.

### Nhóm InBody/số đo

- Presentation dùng sheet chung có keyboard avoidance, tiêu đề/đóng cố định, nội dung/nút cuộn; label truy cập và mục tiêu bấm >=44, hàng dài được wrap. Sửa số đo giữ nguyên append/correction, prefill cả số 0, lý do bắt buộc; không thêm xóa lịch sử.
- Lịch sử tải trang tiếp theo qua API sẵn có, giữ các trang đã đọc; lỗi trang sau cho thử tải lại, không thay lịch sử bằng empty. Request filter/refresh có sequence và actor/session/capability scope; unmount/đổi subject không nhận response cũ. Mutation dùng expected epochs, không replay POST qua refresh401.
- PDF có bước “Xuất phiếu InBody?” đúng mẫu, giải thích dữ liệu thiếu và bản nhập chưa lưu. Confirm chỉ xuất snapshot số đo đã lưu; cancel/unmount/duplicate không xuất thêm. Lỗi adapter giữ popup và cùng snapshot khi thử lại, không lộ diagnostic.
- Focused 5 suites/36 tests PASS; typecheck/lint/full đang chốt tuần tự. Không có API write lên QA thật trong lượt này.

---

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
| V310-01 / foundation | Chủ dự án đã duyệt; PR #203 head `17305e0` trên main `9cf17fc`, toàn bộ CI PASS; draft, Browser blocked |
| V310-02 | Đã dựng editor bản soạn/ngày, bài từ catalog, hiệp/lần/giây/tạ, bữa dự kiến và library preview/rebase; lưu combined bị khóa do thiếu contract |
| V310-03 | Inbox/peer identity thật, chat header/composer cố định, media/linked resources sau nút+, Trainer→planner, proposal cards pending/history dùng API thật; local candidate, visual NOT RUN |
| V310-04 | Profile gender/name/DOB/months và HLV hero/ring4màu, application draft đầy đủ + xác minh thật có confirm; chuẩn bị PR riêng |
| V310-05–06 | Body/rulers/92field/PDF đã có candidate local và regression; sẽ là PR riêng sau profile, chưa gồm trong PR profile; Browser/native NOT RUN |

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

- Kiểm lại Browser theo yêu cầu chủ dự án sau khi reset chính thức `cua_repl` và gọi `cua.getState()` trên phiên mới: vẫn `browsers: []`, lỗi chính xác `Browsers: Error: Local browser access is unavailable for this chat`. Không đọc được tab preview, không mở/điều khiển Chrome native thay thế; visual 360/390/430 tiếp tục NOT RUN. Tiếp tục công việc độc lập Browser.

## Quyết định bổ sung / backlog Backend tập trung — 01/12/2026

Chủ dự án xác nhận giữ ranh giới hiện tại: **không giao thiết kế/triển khai contract mới trong lượt UI 3.10**. UI đủ màn/nút, giới hạn giải thích ngắn cạnh thao tác; draft tạm khác dữ liệu server. Tái sử dụng API hiện có, không khóa chức năng đang hoạt động vì cấu trúc khác HTML. Chatbot chỉ frontend, Backend/RAG/model thuộc Dev A. Các mục dưới đây là đề xuất follow-up; **ưu tiên và người chủ trì đều cần thống nhất**, không tự giao toàn bộ cho Dev A.

| Backlog / ưu tiên đề xuất | Luồng thiếu và API hiện hỗ trợ | Contract / quyết định còn thiếu | Quyền, lifecycle, persistence, nghiệm thu | Chủ trì cần thống nhất |
|---|---|---|---|---|
| BE310-01 · P1 | Soạn thực đơn dự kiến bên cạnh workout. Nutrition hiện có actual Food Log, Target và proposal chiến lược; chưa là meal-plan. | Planned meal/day/version, giờ/kcal nullable, provenance; xác định món catalog/free text và timezone. | Student/self hoặc Trainer đúng relationship/sharing; version/history tách actual. Qua giờ không ghi intake/completion; unknown không thành0; lỗi lưu giữ draft. | Backend Nutrition + Mobile + chủ sản phẩm |
| BE310-02 · P1 | Kho mẫu ăn/tập, snapshot/rebase, áp dụng/dời nhiều ngày/duyệt combined. WorkoutPlan/version, batch và proposal workout hiện có; NutritionProposal riêng. | Template immutable snapshot, recipient draft, atomic apply/move/decision cho miền đã chốt; collision, DST, partial failure, command key và source-version guards. Chốt đơn vị giao dịch/hủy và việc giữ target/actual độc lập. | HUMAN_COACH không bị đổi source để bypass; Student quyết định proposal, Trainer đúng current period. Một lỗi rollback toàn intent; retry cùng body/key; concurrency, occupied-day và expired proposal có test; actual/history không di chuyển. | Backend Workout/Scheduling/Nutrition + Mobile + chủ sản phẩm |
| BE310-03 · P1 | Ghi forearm/calf/SMM và clear số đo/body map. Measurement append/correction + canonical metrics/units/methods hiện hoạt động; weight/height/circumference dùng lại được. | Catalog metric đúng nghĩa (SMM khác MUSCLE_MASS/lean), phương pháp/nguồn/đơn vị/bounds; semantics “clear” qua correction/exclusion thay vì xóa lịch sử; idempotency cho record nếu cần retry an toàn. | Student sở hữu hoặc Trainer có BODY_METRICS sharing; append-only/audit. Test metric identity, unit conversion, null/default thumb, one-write release, cancel/session/unmount trước dispatch, failed/uncertain save không tự replay. | Backend Measurements/Progress + Mobile; chuyên gia metric cần thống nhất |
| BE310-04 · P1 | Phiếu InBody 92 trường, lịch sử và lưu toàn form. Measurement time series hiện có, chưa report aggregate. | Report aggregate/version/source/device/measuredAt, atomic create/update/correct, liên kết common metrics và snapshot đã lưu; chốt identity, timezone, validation tham chiếu và nhập dữ liệu thiết bị. | Phiếu/lịch sử được giữ sau đổi Goal/Trainer; không partial silent save. SMM/protein kg/water L không alias percentage/muscle mass. PDF chỉ saved revision, missing dash; không tự sinh score/BMR/reference; roundtrip 92 fields, history và Web/iOS native acceptance riêng. | Backend Measurements + Mobile/PDF + chủ sản phẩm/chuyên gia; không tự mặc định Dev A |
| BE310-05 · P2 | Avatar/social trên Cá nhân. User name và Student profile PATCH hiện có; media progress/trainer docs không phải avatar. | Avatar media purpose/upload/scan/replace/delete retention; social link allowlist và visibility/contact consent; chốt public vs coaching-only fields. | Owner update, minimal public/coaching reads; media object store + metadata DB. Không dùng progress photo làm avatar hoặc xuất thông tin liên hệ chưa consent. Test revoked/session picker, safe URL, upload failures và history/reference retention. | Backend Identity/Media + Mobile + chủ sản phẩm |
| BE310-06 · P2 | Đăng ký HLV đủ trường, prefill/liên hệ/chuyên môn/thành tích/chứng chỉ có nhãn. Hiện Trainer Profile (bio/PT years/slug/accepting) và application note/document IDs/admin approval đã hoạt động. | Versioned application DTO đầy đủ, liên kết identity/contact, giới hạn tài liệu, pending edit/resubmit và receipt/idempotency. Chốt field nào public, chứng chỉ thuộc catalog hay free text; không nhét field thiếu vào note. | Submit không đổi role/canCoach; admin approval, audit và resubmit history; PT years khác training months. Picker/file/token guard xuyên callback, nguồn ảnh/tài liệu riêng; cancel confirm0POST, double confirm1POST và stale session0dispatch. | Backend Trainer Verification/Identity + Admin + Mobile + chủ sản phẩm |
| BE310-07 · P3 / mở rộng riêng | Bạn bè/nhóm/reaction/call/voice. Coaching chat text/JPEG/PNG/PDF/linked resources và receipts đã hoạt động; QR là coaching discovery. | Social graph, group membership/moderation, reactions, realtime/call consent và lifecycle cần thiết kế riêng; không reinterpret QR coaching làm friendship. | Không grant health/coaching authority từ friendship/group. Persistence, membership revocation, minimal identity, abuse/privacy và delivery/presence semantics có nghiệm thu riêng. Không chặn UI3.10/coaching chat. | Chủ sản phẩm + Backend Chat/Realtime/Security + Mobile; người phụ trách chưa giao |

## Checkpoint V310-04/05/06 đang triển khai (chưa Browser QA)

- Cá nhân giữ name/DOB/months và Goal lifecycle/writers, thêm nhãn HLV từ capability thật; không avatar/social giả. Trainer thêm hero/name/kinh nghiệm PT theo năm và logout riêng, giữ nguyên quản lý verification/activity/upload/application. Form đăng ký đủ trường theo mẫu tại `/coach-application`, prefill identity/DOB/gender; submit full form/upload draft bị khóa vì gap, nút rõ ràng mở quy trình xác minh thật. Không gửi các trường mới vào applicantNote.
- Application thật có bước xác nhận ghi chú/tài liệu, frozen body, synchronous submit lock, session-bound POST không tự replay401; component keyed actor/capability/epochs. Các guard upload trước picker, file/token read và dispatch vẫn được giữ; admin workflow không đổi.
- Body map native SVG từ hình mẫu; đúng metric anatomy, không thay forearm/calf bằng metric khác. Weight/height rulers kim cố định, preview khi kéo, one mutation lúc thả, hold mở nhập chính xác, cross-axis/cancel/unmount/stale scope không commit. Giá trị thiếu là dash, thumb mặc định không ghi. Saved measurements append với KG/CM, method và measuredAt, không patch profile; lỗi giữ giá trị server, kết quả bất định chặn ghi thêm trên surface và hướng sang history.
- Independent mutation review phát hiện ba lỗi trước QA: SVG map nhầm eo/hông/bắp tay thành chest; busy bị kẹt khi response đến sau rời tab; đọc trang tiếp theo bằng session mới. Đã sửa anatomy mapping, tách owner/active scope, bind epoch xuyên pagination/retry. Regression cụ thể cho mỗi lỗi; không có QA POST hoặc dữ liệu thật bị ghi trong quá trình này. Các loop đọc mới ở planner/inbox cũng được bind session.
- `/inbody`: đủ schema 92 fields/10 groups, accordion/draft/validation/discard; chưa lưu toàn phiếu. Export chỉ lấy accepted saved WEIGHT/HEIGHT/BODY_FAT_PERCENTAGE/BMI đúng units; không suy SMM/khối không mỡ/protein kg/water L từ metric khác; score/BMR/reference thiếu giữ dash. PDF A4 theo bố cục numbered supplied report và trang nguồn riêng để không ngụy tạo một lần đo đồng thời. Be Vietnam Pro regular/bold thật (OFL); pdf-lib/fontkit MIT qua dependency; không sửa/copy font/prototype gốc.
- Adapter Web download và native temporary File + Sharing MIME/UTI + cleanup riêng operation; unit tests không phải iOS PASS. PDF synthetic đã render 2 trang, kiểm chữ Việt bằng extraction và ảnh, sửa unit Ohm vì font không có glyph Omega; không dùng dữ liệu QA thật. Khác mẫu được ghi nhận: source page thứ hai, missing data/unsupported states, không dựng graph/score giả.
- Typecheck đã PASS trước chỉnh confirmation cuối; full Mobile lint 0 errors, đang bỏ warning duplicate import mới. Focused 6 suites/42 cases PASS; PDF/native adapter 2 suites/3 cases PASS; sau sửa confirmation + read scope, 6 suites/53 cases PASS. Final checks/PR và preview integration còn đang thực hiện. Browser mọi viewport/Student/Trainer/gesture/keyboard **NOT RUN**; native **NOT RUN**.

## CI / PR hiện hành

- Foundation draft PR #203: head `17305e0b647dce7bb34f744c62557fab8c9bf926`, có fix múi giờ Home + intended internal route assertions. CI mới run475 `46605963804`: Mobile full suite/lint/typecheck PASS, Admin/AI/Contracts/Migrations PASS; Backend đang chạy tại checkpoint. CI đầu run473 có 10 test Mobile fail đã phân tích/sửa, không rerun mù. Không bypass protections.
- Planner/Messages draft PR #204, head `412a73b`, base foundation branch để diff focused. Chưa Ready/merge; sau base merge phải retarget/latest-main và chạy exact head mới. Bản personal/body/PDF trên branch `codex/gymstar-v310-personal-body`, còn đang hoàn thiện; không stage các artifact ngoài repo.
- Browser đã reset/call inventory phiên mới theo chỉ dẫn chủ dự án và vẫn unavailable. Chủ dự án yêu cầu tiếp tục phần độc lập, không tuyên bố hoàn tất. Vì thiếu đối chiếu Browser nên **chưa merge bất kỳ PR nào, chưa có merge SHA/main CI để xác nhận**.


## CI #204 đã xử lý; tiếp tục nhóm profile/messages và body/report riêng

- Theo ưu tiên chủ dự án: #204 được sync từ foundation17305e0, commit regression `0b8ae49ae7b8c5946c3d3bc54b36d13021a2185a`; full Mobile local chạy đúng1lượt sau source cuối **155 suites/1680 tests PASS**, focused8/67PASS, lint0errors/18warnings có sẵn, typecheck/diff PASS. CI run476 `46610904070` đã **completed SUCCESS cả6jobs**, xác minh head PR vẫn0b8ae49. #203 cũng6jobsPASS. Không tạo PR phụ thuộc trong thời gian CI#204 còn đỏ/pending.
- Tiếp tục source local trên `codex/gymstar-v310-profile-messages`: bổ sung proposal cards từ API schedule proposal thật vào Cá nhân hóa; pending/history/count đọc đầy đủ các trang cùng actor, không quyết định ngay trên card, vẫn vào detail domain hiện có. Proposal change/cancel giữ link riêng; không cộng Nutrition Target vào planned meals. Bind session/AbortSignal xuyên các loop đọc planner/inbox/proposal; callback cũ không gọi trang kế tiếp bằng phiên mới.
- Conversation full có header tím, peer name/initials từ quan hệ thật, nút call/video hiện unsupported, composer ngoài vùng cuộn, SafeArea/KeyboardAvoidingView; nút+ mở media và linked resources. Không mở picker trước action, không xin camera/mic. Giữ send/receipt/attachment/link, MIME, file/key retry và epoch/period guards. Human coach modal tiếp tục dùng flow hiện có, màu chuyển qua shared tokens.
- Profile thêm gender qua Student PATCH hiện có (enum/null, chỉ field thay đổi); không ghi đè DOB/months hoặc Goal. HLV đủ canCoach có nhãn và viền4màu native theo mẫu (khác CSS conic gradient; cần visual kiểm). Trainer có lối chuyển Student/khởi tạo profile Student bằng onboarding thật, không tự cấp profile/quyền. Avatar/social contract chưa có nên UI readonly.
- Review độc lập mutation phát hiện thêm2lỗi trước tích hợp: confirm đã cancel vẫn có thể dùng closure cũ POST; picker callback của instance cũ vẫn có thể mở OS picker. Đã dùng ref identity cho intent, cancel/backdrop clear đồng bộ, confirm so khớp đúng snapshot, lock upload/submit bằng ref, guard trước picker. Regression cancel→oldConfirm0POST, reopen→oldConfirm0POST/newConfirm1POST và unmount→oldPicker0call; giữ toàn bộ upload race tests. Không có QA data thật bị ghi.
- Focused mới: profile/upload31PASS; gender/InBody validation7PASS; PDF/native adapter3PASS; InBody Screen1PASS xác nhận draft10% không đi vào PDF (saved17.2%); chat/proposal panel17PASS sau sửa harness commit-effect timing và đếm đúng TextInput composite. Không nâng timeout, không bỏ assertion nghiệp vụ. Source tests/HTTP/PDF render chưa thay Browser acceptance.
- Phân nhóm commit/PR: profile/messages/proposal read safeguards trước; BodyMap integration, SVG dependency, measurement writer,92field schema/PDF dependencies/adapters là patch riêng sau đó. Source body/report đã có trong working tree nhưng **chưa thuộc PR profile** khi tách patch. Snapshot tách stage được lưu ngoài Git, không stash/reset/restore hoặc bỏ dữ liệu.
- Browser sau reset vẫn unavailable theo thông báo đã ghi; không hỏi lại QA V310-01, không tự coi các màn hoàn tất visual. Nhóm màn cũ ngoài prototype (profile details, measurement history/correction, legacy diary, domain proposal/workout/nutrition flows) giữ route và writer, dùng theme/token mới; đó là thiết kế bổ sung, không gọi1:1.

## Ưu tiên sửa CI PR #204 — 01/12/2026

Theo chỉ dẫn chủ dự án, tạm chưa tạo PR phụ thuộc mới. PR #204 head `412a73bd06c11bbfff9d6d7a62719ec54757fe6b` thiếu commit foundation `17305e0b647dce7bb34f744c62557fab8c9bf926`; run `46602630599` có5suite/10test FAIL và1669PASS. Đã merge foundation vào **đúng nhánh** `codex/gymstar-v310-planner-messages` trong worktree CI riêng; phần 04–06 đang làm dở được giữ nguyên ở integration worktree, không lẫn vào patch CI.

- Xác minh bằng source + real ExpoRoot/Navigator regression: Stack chứa child `(tabs)`; các nút Profile/onboarding chủ đích vào `/(app)/(tabs)`, URL công khai vẫn `/`. Regression mới kiểm cả `/(app)` lẫn explicit `(tabs)` đều về Home, detail rồi Back đúng; cold `/profile` deep link và tab/route/highlight vẫn được bảo vệ. Các expectation route nội bộ trong8test lỗi được cập nhật; các assertion payload, refresh capability, duplicate submit, conflict, permission và lỗi giữ nguyên.
- Hai assertion timezone không bị bỏ/giảm: khôi phục nhãn ngắn cho tài khoản có múi giờ ngoài mặc định ngay dưới ngày Home. `resolveDiaryTimezone(user.timezone)` và query day/month bounds giữ timezone tài khoản; dữ liệu lịch đã lưu vẫn render timezone của record qua `formatRecordedScheduleTime`, missing timezone được đánh dấu rõ thay vì giả đoán. Không đổi nguồn actual/calories/completion.
- Focused cuối: **8 suites /67 tests PASS** gồm5suiteCIđỏ, routeGuard, shared tabs và real navigation/Back/deep link. Không nâng timeout/tắt rule/bỏ test/khôi phục dashboard cũ. Đã chạy đúng một full Mobile Jest tuần tự heap1536MB sau sửa source cuối: **155 suites /1680 tests PASS**. Lint toàn Mobile **0 errors/18 warnings require có sẵn** và typecheck **PASS**, chạy tuần tự. Diff check PASS. Fetch origin mới xác nhận main vẫn `9cf17fc`, foundation vẫn `17305e0`; không có main mới bị bỏ qua. Browser route/gesture/visual vẫn NOT RUN do quyền truy cập, không dùng Jest thay browser PASS.
- Foundation #203 run475 (`46605963804`) đã **PASS cả6jobs**, gồm Backend và Mobile full test/lint/typecheck trên head17305e0. #203/#204 vẫn draft, chưa merge; chỉ theo dependency khi CI đúng head cuối xanh và các điều kiện QA còn lại được đáp ứng.

## Checkpoint profile/messages sau đồng bộ #204

- Patch profile/messages tách khỏi BodyMap/InBody; focused cuối trên profile-only source: **6 suites/69 tests PASS**. Source tách đã lưu manifest SHA256 bên ngoài Git để khôi phục đúng phần body integration, không mất thay đổi. Đồng bộ regression navigation của #204; main origin vẫn9cf17fc. CI mới của profile sẽ được theo dõi đúng head; chưa merge, Browser/native NOT RUN.

## CI #205 và Browser tiếp tục

- PR #205 head4d1b444 run46618192761:1test personalDraft còn kỳ vọng object chưa có gender;1685test PASS. Đã cập nhật expectation có gender:null theo form mới và thêm regression chỉ PATCH gender thay đổi, explicit null, undefined không xóa field, giữ DOB/months và no-op. Không giảm assertion hay đổi nghiệp vụ. Focused4suites/43tests PASS; full Mobile sau sửa cuối **156 suites/1687tests PASS**, typecheck PASS, lint0errors/18warnings có sẵn. Theo dõi CI head mới, không rerun mù.
- Browser đã kết nối lại qua API hỗ trợ. App preview đang chạy checkout integration (có body/InBody candidate), cùng backend/proxy/DB QA cũ. Đã thao tác Home/Cá nhân hóa/Chatbot/Tin nhắn/Cá nhân, QR light và Back; chưa hoàn thành toàn matrix. Web reload reset session là security constraint có sẵn của tokenStorage (memory-only), không chuyển token sang browser persistence. Native vẫn NOT RUN.

## Tạm dừng triển khai để chủ dự án tự QA — 01/12/2026

- Theo yêu cầu mới: giữ nguyên UI từ lúc bàn giao; không merge các PR còn mở, không tiếp tục full tests/build nặng trong lúc chủ dự án QA. Lượt full Mobile bổ sung ở worktree CI sau navigation typing fix đã bị ngắt theo yêu cầu; **không tính PASS**. Focused trước đó3suites/42tests PASS và typecheck với generated routes PASS. Hai thay đổi navigation typing chưa commit được đưa cùng vào preview; không đổi logic AI/backend.
- Preview thực tế: `devb-gymstar-v310-integration`, branch `codex/gymstar-v310-body-inbody`, HEAD `3e7fa81636a05d162fd9b24d2849098636dcdabe` + patch local BodyMap/InBody/PDF và hai navigation typing fixes. Gồm source #203→#204→#205; body/report chưa PR/merge. Hash manifest ngoài repo định danh phần local. Typecheck toàn candidate PASS sau cập nhật generated-route compatibility. SVG Web dùng pointer hold400ms/cancel; regression2suites/7tests PASS, targeted lint PASS. Bản preview mới đã mở profile và không còn console error SVG; chưa kết luận visual QA PASS.
- #203 head17305e0 và #204 head0b8ae49 đều draft/open,6/6CI PASS. #205 head3e7fa81 Mobile và4checks khác PASS, Backend pending tại checkpoint. Không Ready/merge, không hoàn tác PR nào. Main remote9cf17fc.
- Một Metro PID7432,18781,1536MB/1worker,CI1/no watch. Launcher đã thoát nhưng Metro vẫn sống qua các lệnh kiểm độc lập; không cần giữ terminal cho phiên hiện tại. Prototype18790 origin riêng, nguồn mẫu không đổi. Backend43356/proxy42552 giữ nguyên JAR wave6 SHA25629c512abcbb8d08ffc3f919708e57ffa7521468de7db810d36563160f9f9534a, DBfitness_preview_wave6_20261129 ởV66. Source V67–V69 Agent/search chưa áp dụng; Agent conversation backend mới không thuộc khả năng preview này. Không tác động migration/DB/credentials/media.
- Môi trường: appHTTP200,entrybundle4088450bytes/200 có APIbase http://192.168.1.7:18780/api/v1; proxy/backend health200; CORS OPTIONS200 Allow-Origin http://localhost:18781. Đăng nhập QA qua Browser và đọc Home/profile/measurements thành công. SQL transactionREAD ONLY xác nhận dữ liệu hiện có17workout/108food/43measurement (không ép số lượng), food/measurement31/10–29/11/2026. Không business POST/PATCH trong lượt dựng môi trường; chỉ login và API/SQL đọc. Web reload mất phiên theo memory-only token storage có sẵn.
- Đường dẫn và cách vận hành: `qa-reports/gymstar-v310-20261201/QA-SERVING.md`. Dừng ở trạng thái phục vụ QA, chờ phản hồi của chủ dự án; không sửa tiếp UI khi chưa báo trước.

- Chủ dự án xác nhận tự QA trên **Expo Go điện thoại**, không phải Web: app exp://192.168.1.7:18781; prototype http://192.168.1.7:18790/index.html (static server đã bindLAN, file mẫu không đổi). Manifest iOS/Android200 runtimeexposdk:58.0.0, đúng source integration/API LAN; QR mở app đã tạo/đối chiếu decode ngoài Git. Chưa cấp quyền hoặc tự coi native PASS. Helpers start/stop riêng kiểm đúng owner; giữ Backend/proxy/DB.

## Chốt source body/report đã được chủ dự án duyệt

- Quyết định mới của chủ dự án: đã QA/duyệt preview hiện tại và cho tự tích hợp theo nhóm. Trước tách patch,31filelocal khớp toàn bộ manifest SHA256. BodyMap/InBody/PDF giữ đúng source được xem, không đổi UI ở checkpoint commit này; hai navigation typing changes thuộc #204 được để riêng. Body/report là frontend/measurement adapter hiện có, không thêm domain/contract/migration/AI core.
- #203 đã merge21555ac, mainCI46625887905 đang theo dõi. #201 được đối chiếu đầy đủ và đóng vì superseded #203; không xóa branch. #204 đang cập nhật main/base/CI cuối; #205 sẽ theo sau. Body/report mở PR phụ thuộc rõbase, không merge vượt chuỗi.
- Chưa tự chạy native device; nghiệm thu vừa nêu là của chủ dự án cho đúng bản preview. Các thay đổi tiếp theo cần ghi riêng, không tự suy đã được duyệt. Giữ preview Expo Go cũ ổn định trong lúc phát triển ở checkout khác.

## Follow-up detail safety (chưa nằm trong bản preview đã duyệt)

- Checkout tách biệt `devb-gymstar-v310-detail-safety`, base9f4b9f9/#206; không đổi Metro đang phục vụ. Rà phát hiện Back/stack gesture có thể bỏ bản nhập InBody/Coach application mà không đi qua nút Hủy của UI. Dùng native API Expo58 usePreventRemove, xác nhận theo identity intent+session; cancel giữ nhập, double/retained confirm không replay, auth invalidation vẫn thoát được. Cold deep link sạch fallback/profile. GymStarSheet hỗ trợ iOS keyboard avoidance, hai form bật native scroll keyboard insets. Không sửa Backend/AI/contracts/QAdata.
- Regression đang chạy với ExpoRoot/Stack thật và các test InBody saved-PDF hiện có. Browser/native cho source follow-up chưa chạy; không suy nghiệm thu cũ bao phủ patch mới.

- Follow-up checks:6focused suites/42tests PASS, gồm real ExpoRoot coldInBody→edit→Back→continue giữ giá trị→Back→discard về Profile, dirty/clean Back, cancel retained confirm, double confirm1replay, auth epoch stale không replay/không kẹt auth gate, và toàn Trainer upload/confirmation guards + planner/proposal. Harness ban đầu đếm rootHome trùng và chưa đi xuống Expo __root đã sửa để assert leaf route đúng; không giảm assertion mất draft/oldconfirm. Typecheck PASS, targetedlintPASS, UXdocsPASS/diffPASS. Chưa sửa source preview và chưa tuyên bố native keyboard/swipe PASS.

- Rà source96routes phát hiện AiAgentConversationScreen của main mới còn importuseColorScheme từreact-native. Follow-up chỉ đổi import sanghooklightchung; không sửa aiAgentApi/AI state/payload/authority. Regression OSdark vẫncanvaslight và0create/send khi mount. Agent conversation/API + Back/InBody4suites17testsPASS, typecheck/targetedlintPASS. FullMobile tuần tự đang chạy trước finalpush.

- Follow-up fullMobile163suites/1704testsPASS (165.8s) sau Back/keyboard + Agent light import. Sau đó thay nhãn rawsubjectID bằng nhãn ngữ cảnh học viên được chọn, giữ nguyên request subject/actor/filter;4focused17PASS và typecheckPASS trên source cuối. Agent core/API không thay. Không nâng timeout/skip test để xanh; CI full sẽ xác minh exacthead mới. #204 mainCI46629392093 đã completedSUCCESS trênmerge9e1a128.
## Chủ dự án duyệt preview và cho tích hợp theo nhóm — 01/12/2026

- Chủ dự án đã tự QA và duyệt bản Expo Go đang phục vụ: integration branchcodex/gymstar-v310-body-inbody HEAD3e7fa81 cộng31filelocal; kiểm lại toàn bộ SHA256 khớp manifest trước hành động. Không yêu cầu duyệt lại. Đây là nghiệm thu của chủ dự án; không biến các ca browser/native chưa tự chạy thành agent PASS.
- Workflow mới thay gate cũ: tự review/test/PR/CI/merge theo dependency; Browser bổ sung, không chặn Ready chỉ vì công cụ. Sau2–3PR hoặc một luồng lớn mới gửi checklist nhóm. Backend gaps và Chatbot frontend-only giữ nguyên.
- Foundation #203 merge commit21555acaae4cc8a79f5c87d6b1dba975b2e817b3 sau6/6CIgreen exacthead17305e0, main trướcmerge9cf17fc. Main CI đúngmergeSHA đang theo dõi. #204 được cập nhật main và base main, không dựa CI context cũ.
- Hai thay đổi đã nằm trong preview được duyệt: AI conversation unauthorized redirect về public Home `/` (không sửa AI core), legacy parent-group regression có Href cast có chú thích vì generated leaf routes Expo58 không khai báo alias cũ. Runtime regression vẫn chạy chính alias `/(app)` và kiểm content/Back; không giảm assertion. Typecheck với generated route declaration PASS, focused3suites/42PASS; fulltest cũ bị ngắt khi chủ dự án muốn tựQA, không tính PASS, chạy lại tuần tự trên source cuối trướcpush.

- Sau đồng bộ main21555ac, #204 final source17125c4: fullMobile155suites/1680PASS, typecheckgeneratedroutesPASS, lint0errors/18warnings. #205 đã merge source này local, chờ #204 merge rồi cập nhật main/base trước push CI context cuối.

## Tích hợp profile sau #204

- #204 đã đạt6/6CI run46626999275 trên17125c4/base21555ac và merge9e1a128afc084adf9c6d07db129595d0cdcb349d. MainCI46629392093 đang theo dõi exactmergeSHA. Nhánh #205 đã merge main9e1a128; diff còn đúng29file profile/messages/proposal read safeguards, không lẫn body/PDF. Chuỗi #203→#204→#205→#206 được giữ; branch nguồn không xóa. #203 mainCI46625887905 completedSUCCESS.
- #206 source9f4b9f9 đã6/6CIgreen trên baseprofilecũ; sẽ cập nhật main/base sau #205 rồi chạy CI head cuối, không dùng kết quả cũ thay context tích hợp. Focused body/profile mới9suites/49testsPASS.

- Body branch đã bảo toàn hai file local navigation được duyệt bằng commit029393b sau kiểm hash bằng manifest và nội dung bằng dependency #205; merge dependency giữ source UI giống preview. Hai file này không tạo diff độc lập sau khi dependency tích hợp. Chỉ conflict tài liệu tiến độ, giữ cả lịch sử và checkpoint mới; không sửa prototype/DB/runtime.

## #205 đã tích hợp; chốt #206 theo main cuối

- #205 exacthead926196b/base9e1a128 đạt6/6CI run46630867549; merge commit e895236754bb131731a6dfe6e3de8eb7eac59719, giữbranch. MainCI exactmergeSHA đang theo dõi. #206 đã merge main này, diff chỉ29file body/report/dependencies/documentation; không đổi code đã được chủ dự án xem. Hai navigation compatibility files đã nằm main nên không còn diff độc lập. #203 và#204 mainCI đềuSUCCESS.
- #206 validation trước main sync:49focusedtests/9suitesPASS; source UI/dependency/test30file khớp approvedmanifest, chỉdocstiếnđộthay. Finalchecks sau main sync chạy tuần tự trướcpush. Không cập nhật Metro, Backend hay dữ liệu QA trong lúc tích hợp. Browser bổ sung hiệnunavailable saufreshreset; theo workflow mới không giữDraft vìBrowser, nghiệmthuowner và agentchecks ghi riêng.

- Follow-up #207 đã merge source dependency #206 bf2c940 local; không thay source preview. Conflict chỉ tài liệu, giữ cả checkpoint ownerapproved và follow-up. #205 đã6/6CImergee895236; #206 chốtCI contextmain cuối trước tích hợp; #207 vẫn kiểm CI lại sau cập nhậtbase cuối.

## Khoảng thiếu tên trong màn bổ sung AI proposal (không mở rộng contract)

| Backlog | Luồng / API hiện có | Contract / quyết định còn thiếu | Quyền / persistence / nghiệm thu | Ưu tiên / người phụ trách cần thống nhất |
| --- | --- | --- | --- | --- |
| BE310-08 | Người dùng cần nhận diện tên bài khi xem/sửa đề xuất tập AI. WorkoutProposalPrescription chỉ có exerciseVariationId; Exercise GET detail cần exerciseId, chưa có read lookup variationId→canonical exercise/variation names. Một số nhãn legacy dùng ID rút gọn để tham chiếu, không được tính đối chiếu1:1. | Bổ sung read projection/lookup tên theo variationId từ nguồn catalog hợp lệ hoặc snapshot tên có provenance; chốt xử lý archived/missing/renamed variations. Không suy tên bằng model hoặc scan toàn catalog/detail hàng loạt từ frontend, không inventendpoint. | Read-only không đổi Accept/Apply authority, commandKey/revision hoặc payload. Tên phải đúng identityvariation và không bỏ prescription chưaresolve; giữ lịch sử snapshots, kiểm unknown/archive/permission và stale response. Màn/chức năng hiện có không bị vô hiệu hóa chỉ vì thiếu nameprojection. | P2; Backend Content/Workout + AI Assistance projection + Mobile/chủ sản phẩm cần thống nhất, không tự giao mới cho Dev A. |

- Nhãn Agent ngữ cảnh đã bỏ rawsubjectID trong follow-up; requestsubject/actor giữ nguyên. Missing-name fallback trong màn chọn học viên và legacy AIworkout được ghi rõ là hạn chế bổ sung; không gọi UI toàn bộ1:1 hoặc tên được resolve khi contract chưa có. Không triển khai core/contract mới trong lượt này.

## #206 đã merge; final context #207

- #206 headbf2c940/basee895236 đạt6/6CI run46633860390 và merge11c6b5fce925efc577b6f3c1ca7a48168df83582; không xóa branch. MainCI46640077117 đang theo dõi đúngmergeSHA. #205 mainCI46633286927 đãSUCCESS. #207 đã nhập main11c6b5f, retargetmain; diff11file đúngBack/keyboard/lightpresentation/docs, khôngBackend/API/domain/migration.
- Ownerapproval chỉ đúngpreview trước; follow-up#207 chưa coi đãđượcduyệt. Agent Browser hiệnkhôngcóquyền saureset; ghiNOTRUN và khôngbypass, khônggiữDraftvìBrowser theo workflow mới. SaufinalCI/merge sẽ cập nhậtpreview mộtlần và gửichecklistBack/keyboard/light ởExpoGo.

### Kết quả chốt nhóm số đo / PR #208

Sau focused36PASS, lint phát hiện setState đồng bộ trong effect của lịch sử. Đã đưa reset/filter/loading vào event handler, giữ sequence và session guard; không tắt rule. Targeted lint cuối toàn patch 0 errors/0 warnings, typecheck PASS, full Mobile tuần tự164suites/1710testsPASS (142.3s). Lint toàn Mobile trước sửa có18warnings require có sẵn và lỗi đã nêu; CI full sẽ xác minh head cuối. Không đổi source preview/DB. Browser/native vẫn NOT RUN.

### Nhóm màn nghiệp vụ bổ sung — presentation

- Đã rà entry tới Goal/version/transition/proposal, ảnh tiến độ, bộ lọc bài tập, preview/điều chỉnh/đổi lịch AI và các màn nghiệp vụ còn dùng. Thêm ModalSurface/KeyboardSafeOverlay để giữ safe area, keyboard và cột handset440; giữ nguyên onRequestClose, busy guards, API và payload. Đây là thiết kế bổ sung theo pattern chung cho màn không có HTML riêng.
- Hoàn tất Be Vietnam Pro face thật trong preview đề xuất tập, session gate, label món ăn, dấu kiểm và thao tác hồ sơ HLV; không dùng fontWeight/fontStyle giả trên face đã nạp. Các hàng nút/chips wrap, mục tiêu bấm44; shared Coaching/Workout/Execution buttons khóa cả callback khi busy.
- Bỏ mã kỹ thuật chỉ dùng làm presentation ở ngữ cảnh học viên, readback, kết quả apply và biên lai. Tên biến thể chưa có projection vẫn ghi chưa có tên theo thứ tự bài, không suy tên hoặc bỏ prescription. Giữ lookup mã nâng cao khi đó là đầu vào thật cần thiết của chức năng cũ; API/subject/revision/receipt/commandKey không đổi.
- Focused12suites/252testsPASS, giữ các guards và bổ sung assert hai lượt xác nhận món vẫn gửi đúng từng item/revision dù không hiện mã biên lai. Hai assertion UI đợi rawID cũ được thay bởi nhãn lịch sử/lượt cùng negative assertion không lộ mã; request ID/payload vẫn kiểm đúng. Typecheck PASS; lint/docs đang chốt. Backend gaps BE310-01..08 giữ nguyên; agent visual/native NOT RUN do Browser bị từ chối.
Chốt nhóm presentation: typecheck sau đồng bộ #208 PASS; targeted lint toàn patch 0 errors/0 warnings; UX docs/diff PASS. Focused12suites/252PASS, không thay assertions về quyền, lifecycle hoặc command body.
