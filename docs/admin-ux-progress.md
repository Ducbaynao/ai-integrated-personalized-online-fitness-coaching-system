# Tiến độ cải thiện GymStar Admin

## Khắc phục hai finding QA độc lập (OBS-03 & tràn ngang 390/1024) — 06/12/2026

Xử lý tiếp trên PR #221 (`codex/gymstar-admin-followup-218-20261206`) sau báo cáo QA độc lập `qa-reports/20261206-admin218-qa-independent/QA_REPORT.md`; giữ nguyên backend/migration/F06/Mobile và các flow đã PASS.

- **Finding 1 — Link trong bảng `/exercises` (`ExerciseListPage.tsx`, `index.css`):**
  - *Root cause đã chứng minh (Chrome + Edge CDP):* `<Link>` trong bảng là `display: inline`; vì `index.css` target `[aria-label="Danh sách bài tập quản trị"]` không khớp `<caption className="sr-only">`, bảng không có `min-width` cho cột 1 và cột `Thao tác`, khiến tên bài tập và `Chỉnh sửa` bị xuống dòng (`2` dòng ở `1440px`, `4` dòng ở `390px`). Tâm `getBoundingClientRect()` rơi vào khoảng trống `~2px` giữa hai line-box (hoặc khoảng trống bên phải dòng cuối), nơi `elementFromPoint` trúng `<td>` thay vì `<a>`; `click` với `target=TD`, `defaultPrevented=false` nổi lên làm focus chuyển sang `div.table-scroll[tabIndex=0]` mà không điều hướng. Khi click trúng `getClientRects()[0]` thì điều hướng ngay lần đầu — chứng minh không có overlay, `pointer-events` hoặc listener chặn event.
  - *Bản sửa:* Thêm `.table-scroll td a:not(.button-link):not(.button-secondary) { display: inline-block; max-width: 100%; padding: 2px 0; }` để mỗi link bảng là một hộp hit-test liên tục (`getClientRects().length === 1`), thêm `white-space: nowrap` cho `td .button-link`, gắn class `exercise-catalog-table` trên `ExerciseListPage.tsx` (`min-width: 220px` cho cột đầu, `white-space: nowrap` cho cột `Thao tác`).
- **Finding 2 — Tràn ngang `/trainer-applications` (390px) và `/users` (1024px) (`index.css`, `TrainerApplicationListPage.tsx`):**
  - *Root cause đã chứng minh (Chrome + Edge CDP):* `.page-stack, .page-container` dùng `display: grid` nhưng thiếu `grid-template-columns: minmax(0, 1fr)` và `> * { min-width: 0 }`; `.table-responsive:has(> .table-scroll)` đặt `overflow: visible` mà thiếu `min-width: 0`, khiến `table` (`846.86px` / `976.83px`) kéo giãn track grid, `.toolbar` (`848.86px` / `978.83px`) và `#status-filter` (`806.86px`). Ngoài ra ô tìm kiếm `TrainerApplicationListPage` dùng `.form-field` chưa gắn `.toolbar-group`.
  - *Bản sửa:* Đặt `grid-template-columns: minmax(0, 1fr)` và `> * { min-width: 0 }` cho `.page-stack, .page-container`; thêm `min-width: 0` cho `.table-scroll, .table-responsive, .table-container`; chỉnh `.toolbar-group` dùng `flex: 1 1 180px` (`:first-child` `flex: 2 1 240px`) và gắn `toolbar-group` cho ô tìm kiếm `/trainer-applications`.
- **Kiểm chứng sau sửa cuối:**
  - *Browser (Chrome + Edge CDP trên Vite `http://127.0.0.1:5176` → backend `http://127.0.0.1:18787`, không đổi JAR SHA256 `8E8AC73F757F59B27D52BA34AACF3064C0CC370119C24AB7BDC53407B8FE3850`):* `/exercises` `1440x900` và `390x844` (trước/sau focus bảng, trước/sau cuộn ngang/dọc, link tên hàng 1/2, `Chỉnh sửa`, `Tab → Enter`, `<summary>Thông tin kỹ thuật</summary>`, `Tạo bài tập`) đều `PASS` ngay lần click đầu; `/trainer-applications` `390x844` & `1440x900` (`docOverflowPx: 0`, search/reset/link `PASS`), `/users` `1024x768` & `390x844` (`docOverflowPx: 0`), `/knowledge`, `/ai/operations`, `/data-corrections`, `/nutrition/catalog` `390x844` (`docOverflowPx: 0`), 0 console/runtime exception.
  - *Tự động & tĩnh:* Admin Web `38` suites / `240` tests PASS (`0` skip); `lint:admin` (`0` warning/error); `typecheck` PASS; `build:admin` PASS (chunk `597.50 kB` warning sẵn có); `validate:ux-docs` PASS; `git diff --check` PASS.
  - *Gap giữ nguyên:* Các ca Browser cần `page.route` (response correction đến muộn, readback error sau commit, upload mất mạng trước/sau 204) vẫn `NOT RUN` trên Browser theo giới hạn công cụ, đã có HTTP/unit evidence trước đó.
  - *Evidence lưu tại:* `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\qa-reports\20261206-admin218-followup-fix`.

- **Merge `origin/main` (`6be872c2`) — 07/12/2026:**
  - Hợp nhất `origin/main` vào `codex/gymstar-admin-followup-218-20261206` bằng merge có chọn lọc (không rebase/force-push), giữ nguyên `apps/mobile`, `services/ai-service`, F06/chatbot/image-viewer của `main` và toàn bộ sửa đổi PR #221. Giải quyết conflict duy nhất tại [component-specifications.md](06-ui-ux/component-specifications.md) bằng cách giữ cả phần integration `07/12/2026` và phần follow-up `06/12/2026`.
  - Sau merge: Admin Web `38` suites / `242` tests PASS (`0` skip); `lint:admin`, `typecheck`, `build:admin`, OpenAPI/14 AI schemas/22 contract tests, `validate:ux-docs` (18 files) và `git diff --check` đều PASS; backend compile + `TrainerApplicationControllerUnitTest`/`TrainerApplicationServiceUnitTest` (`49` tests) PASS. Browser Chrome + Edge CDP trên Vite `http://127.0.0.1:5176` (với CDP fixture API do `18787`/Docker `55432`/`19000`/`19310` đang tắt sau restart máy) xác nhận `/exercises` `1440/390`, `/trainer-applications` `1440/390` (`fullName` + search + `overflow: 0`), `/users` `1024` (`overflow: 0`) và `/data-corrections/new` đều PASS. Các ca Browser fault injection (`page.route`) giữ `NOT RUN`.

## Follow-up issue218 và đối soát164 — 06/12/2026

Đợt được owner giao riêng: OBS01–04, QA còn thiếu và audit F06; không mở rộng toàn bộ Admin/Mobile. Fetch main `62edfac881f902b1355a9d8b331458df64bd78b2`, worktree mới `C:\Users\ADMIN\.codex\worktrees\gymstar-admin-followup-218-20261206\gymstar`, branch `codex/gymstar-admin-followup-218-20261206`. Bảo toàn checkout217 và nguồn dirty83tracked+39untracked ở HEAD6a9e3618; manifest hash/status/index trước/sau trong evidence. Danh mục31route/lịch sử bên dưới giữ nguyên.

| Mục / route | Thay đổi hoặc kết luận | Tự động / HTTP mới | Browser/native mới |
|---|---|---|---|
| OBS01 / R05 `/trainer-applications` list/filter/page | Search submit/Enter tên/email, trim, blank=no search; status kết hợp trên server trước pagination; reset clears q/status/page. q≤200, literal substring case-insensitive; không coi `%_` là wildcard. Query key gồm q/status/page, AbortSignal; response cũ không đè kết quả mới. Default status/page size/permission giữ nguyên; batch attachment/display queries, không N+1 |55backend HLV/search PASS; test18application bắt target ngoài trang15. HTTP size1/name/email/empty/literal/nonadmin403 PASS. Unit search race/reset/page PASS | NOT RUN1440/390, keyboard/empty/error trực tiếp; frontend bị chặn |
| OBS02 / R22 correction form | Case→loại dữ liệu→subject/resource→grant; disabled trước khi đủ scope, giải thích chọn lại. Đổi context xóa grant/preview/password; grant expiry/revoke/error invalidates selection,500ms local deadline +15s/focus recheck. Actor/permission gate remounts draft; mounted/revision guards bỏ callback cũ; busy khóa fields. Commit thành công tách lỗi readback và chỉ cho GET refresh | Regression RED2ca trước fix, sau sửa PASS; full Admin237PASS trước race-fix cuối;20ca liên quan PASS sau fix. HTTP preview no-write;2session apply201/409, đúng1correction; grant1phút hết hạn thật, preview/apply403, active list loại bỏ. Không đổi system clock | Open-form expiry, two Browser correctors và actual session switch NOT RUN; unit không thay Browser |
| OBS03 / R07 exercise table link | Chưa có root cause. Read source thấy Link bên trong vùng cuộn keyboard-focusable, không nested interactive wrapper. Không sửa link/CSS suy đoán | Source review only | BLOCKED: chưa thực hiện pointer/keyboard1440/390 trước/sau horizontal scroll; không gọi “đã sửa” hoặc “không tái hiện” |
| OBS04 Knowledge limited ADMIN | Giữ chính sách đọc Knowledge và guard import/config/operations; không thêm/cắt quyền | HTTP route đúng: limited Knowledge200/config403/operations403; nonadmin đều403; source/unit giữ nguyên | Browser mới NOT RUN |
| A5 ảnh upload transport / R08–R10 | Retry giữ expectedVersion cũ khi kết quả network/5xx chưa rõ, không tự đổi identity theo detail mới. Commit/readback lỗi tách nhau, refresh không lặp mutation; variation không đổi trong retry chưa rõ. New file selection là ý định mới có chủ ý | Proxy HTTP socket thật cắt trước forward→0write; retry204→1media. Cắt sau upstream204 trước client response→commit; retry expectedVersion cũ409, rows/link/version không đổi. Real Clam/private storage/readback bytes. Shared reference còn đọc được sau replace/detach.2unit recovery PASS | Browser transport fault/UI readback-error NOT RUN; HTTP proxy không phải Browser |
| A5 HLV race / R06 | Không đổi server decision guards |2actor HTTP race đúng1success/1conflict,1terminal history; backend race/audit/rollback PASS |2Browser reviewer NOT RUN |
| A5 Mobile/native exercise consumer | Shared catalog availability/permission có thật; Mobile source hiện nói player unavailable, chưa render ảnh. Không mở Admin binary cho Student | HTTP Student metadata/unauth401/Admin binary403; shared reference retained PASS. Category/association synthetic seed có audit vì DB mới chưa có category | Native visual NOT RUN. Consumer feature lớn tách [#219](https://github.com/Ducbaynao/ai-integrated-personalized-online-fitness-coaching-system/issues/219) |
| Issue164 / F06 P2-M5 / T06,T14,T15,T24,T26,T27 | Đã có backend165 + Mobile169 trên main; không viết lại. [Bảng đối soát](07-development/f06-issue164-reconciliation-20261206.md) theo contract/backend/schema/AI/client/ownership/recovery/atomic confirm/review |87backend regression (có45F06) PASS;114Mobile F06 PASS;5AI PASS; HTTP newDB generate/recover/correct/preview/confirm/replay1food item/null0/dayPARTIAL PASS | Không có Browser/native mới; release/quality/recovery gates tách [#220](https://github.com/Ducbaynao/ai-integrated-personalized-online-fitness-coaching-system/issues/220) |

Checks source mới: Admin38suite/237PASS0skip trước race-fix cuối (`admin-full-final.log`); focused28PASS, rồi3suite/20PASS0skip sau fix response apply đến muộn (`race-selfreview-tests.log`); HLV/search55PASS; backend regression package87PASS0skip (không cộng overlap với lượt55); Mobile2suite/114PASS0skip; AI5PASS. Lint/typecheck/build/OpenAPI/AI schemas/22contract tests/UXdocs18files PASS (`checks-final.log`); chunk597.45kB warning. Lượt full trước2FAIL (timeout test fixture dưới memory pressure + mock assertion thiếu signal) giữ log; đã sửa test và full cuối237PASS. Lượt build/lint/typecheck cuối sau race-fix PASS (`selfreview-checks.log`). Lượt lint OOM giữ `checks.log`, chạy lại tuần tự PASS. Python mặc định3.11 không đúng constraint, môi trường3.12 riêng chạy5PASS. Không upgrade dependency lock hoặc sửa code chỉ để né check.

Runtime mới: backend `http://127.0.0.1:18787`, PID21940, JAR build đầy đủ SHA256 `8e8ac73f757f59b27d52ba34aacf3064c0cc370119c24ab7bdc53407b8fe3850`; DB mới `gymstar_admin218_e2e_20261206_a1`, canonical Flyway79entry/maxV77/validate bật; bucket private riêng `gymstar-admin218-e2e-20261206-a1`, real Clam19310/RustFS19000. No migration mới/repair/oldQA reset, paidAI hoặc Word. Không đổi runtime owner5173/5174/5175/18782/18785/18786/18781/18780. Tám account synthetic mới, local mail capture; roles/bootstrap và category/shared-media setup ghi audit. Không mở lại application terminal/grant revoked.

Frontend **dự kiến**5176→18787 nhưng Start-Process Vite bị automatic approval review từ chối `blocked by policy`, chưa chạy. Không thử launcher/shell/port khác hoặc dùng5175cũ thay exact-source Browser. Không có ảnh Browser mới; ảnh/report independent217 chỉ là lịch sử. Evidence `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\qa-reports\20261206-admin218-f06` gồm manifests, logs, `trainer-search-http.json`, `upload-transport-http.json`, `correction-http.json`, `mobile-consumer-http.json`, `f06-http.json`, `RESULT.json`/CI đúng head cuối. Giữ Draft, không merge/force push; trạng thái issue/PR/head/CI cuối ở RESULT/chat.

Owner QA khi frontend mới được phép chạy: login fixture full→HLV search tên/email +status/page/reset/Enter ở1440/390→correction case/subject/type rồi grant/preview; đổi context, chờ grant hết hạn và kiểm che preview→exercise table pointer/keyboard trước/sau cuộn→upload uncertain/readback-only retry→2session reviewer/corrector trên fixture pending mới. Limited Knowledge read giữ nguyên; nonadmin denied. Không dùng hồ sơ terminal/grant cũ để tiện test. Giữ DB/bucket/backend cho owner, container Testcontainers disposable đã được tự dọn.

Hồ sơ checklist duy nhất cho các đợt UX Admin do owner giao. Cập nhật trong tệp này; không tạo checklist tiến độ song song. Các báo cáo/ảnh cũ chỉ là bằng chứng tham chiếu, không phải hồ sơ tiến độ thay thế.

## Tích hợp UX local lên main mới — 05/12/2026 (lượt hiện tại)

**Trạng thái: SOURCE ĐÃ TÍCH HỢP; HTTP/DB/storage đã kiểm; Browser trên bản tích hợp BỊ CHẶN. Giữ PR Draft, chưa merge; chưa nghiệm thu toàn Admin.** Kết quả các đợt bên dưới là lịch sử, không được dùng thay kiểm trên bản tích hợp.

### Bảo toàn và baseline

- Worktree gốc giữ nguyên tại `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\gymstar-admin-redesign-20261203`, branch `codex/gymstar-admin-redesign-20261203`, HEAD `6a9e36187296de36311a6ce448c42e3ca5d03338`. Không reset/clean/stash/pull/checkout hoặc sửa index/source của worktree gốc. Vite owner đang đọc worktree này; không dừng process/chat khác.
- Snapshot nhất quán ngoài worktree: `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\qa-reports\20261205-admin-ux-integration\snapshot`. Có binary-capable `tracked.patch`, `index.patch` rỗng, status porcelain NUL, manifest/hash và bản sao byte của83tracked+39untracked cần thiết. Source1.826MB, patch334kB; không node_modules/target/log/credentials/dataset QA. Đã đọc/so hash trước và sau copy; đủ122tệp để phục hồi cả untracked, không chỉ có git diff. Index SHA256 `e3a564e75c55a859bce73b934636911e74732a28895ad45d9be0a60d888bcf13` giữ nguyên. `preservation-check.json` ghi delta nguồn sau snapshot; hiện không có delta.
- Đã fetch và kiểm remote main, không mặc định mốc bàn giao. Baseline xác nhận `c567092e6a433e7dfe9e896eece702dcee724ba5`; kiểm ls-remote trước PR vẫn cùng SHA.
- Worktree mới: `C:\Users\ADMIN\.codex\worktrees\gymstar-admin-ux-integration-20261205\gymstar`, branch `codex/gymstar-admin-ux-integration-20261205`. Đã liên kết worktree với chat. Git mutation/commit/push/PR chỉ trên branch tích hợp theo ủy quyền mới; không sửa PR212/213/214/216 đã merge.

### Port theo ý định và tự review

| Nhóm | Kết quả port / quyết định tương thích |
|---|---|
| Shared states/formatter/picker/dialog/technical, Người dùng/HLV | Port đầy đủ; giữ quyền, guard race/session,0khác thiếu, lịch sử và nguồn danh tính tối thiểu |
| Ảnh bài tập | Port private catalog media qua implementation scanner/S3 đã tách từ storage HLV; facade HLV giữ API. Không đổi Student-owned AI exercise-image pipeline đã có trên main hoặc nhầm với ảnh demo catalog |
| Thực phẩm/correction | Port assessment, snapshot normalization/clear intent, reason liên kết correctionId, case/grant selection; không sửa enum hoặc lịch sử cũ |
| AI/operations/nhóm Admin còn lại | Port nhãn/trạng thái/ngữ nghĩa retry/subject metadata; giữ allowlist riêng tư, không paid AI/Apply/retry giả |
| OpenAPI conflict | Giữ cả InBody/planner mới của main và4path Admin bổ sung; tất cả path của main vẫn tồn tại; Redocly/schema checks PASS |
| Component-specifications conflict | Giữ canonical GymStar notice/recorder/prerequisite của main và các extension Admin local; không lấy cả ours/theirs để ghi đè |
| App/chat/InBody/planner/AI/migrations/instructions | Không port file cũ đè main; các path này không có diff so với main; V70AI và V71–V77chat canonical giữ nguyên byte |

Lượt áp dụng ban đầu120tệp trùng snapshot,2tệp conflict được ghép theo cấu trúc. Sau tự review có thêm điều chỉnh trong các tệp đã port: Food getter read-only + test strict JSON, AdminOperations test chạy cấu hình JSON giống production,2ca picker sau cache401/403. Tự review bổ sung phát hiện grant cùng subject/case nhưng sai loại dữ liệu vẫn được đưa vào bộ chọn; đã lọc theo domains/targetTypes/targetType đúng ngữ nghĩa server (giao của các ràng buộc, wildcard/legacy hợp lệ; loại scope lỗi). Caller truyền loại dữ liệu đang sửa; server vẫn là guard cuối.12ca hành vi mới có RED6fail trước sửa và full231PASS sau sửa; không sửa authority/API. Một tệp test mới ngoài122tệp snapshot, không bỏ port tệp nguồn nào. `port-inventory.json` ghi quyết định theo từng tệp (ported/adapted/equivalent/unported); không dùng số lượng tệp làm bằng chứng duy nhất. Không có nhóm UX chủ động bỏ port.

**Lỗi thực tế đã sửa:** lần tạo food đầu đã commit thành công; lần retry đọc receipt trả500 vì `sourceAssessment` là getter mới trong JSON, còn receipt dùng `FAIL_ON_UNKNOWN_PROPERTIES=true`. Test mapper cũ mặc định lỏng và test resources thay application.yml nên chưa bắt lỗi. Đã có RED với mapper strict, rồi đánh dấu duy nhất getter này `JsonProperty.Access.READ_ONLY`; không tắt validation/unknown-property toàn cục. AdminOperationsIntegrationTest dùng strict config;28ca liên quan PASS. Trên JAR rebuild, retry cùng commandKey trả đúng food/revision đã commit và tạo mới/retry cũng201/201, không reset hoặc tạo trùng. Evidence `food-strict-red.log`, `food-strict-package.log`, `food-http-e2e.json`, log runtime trước/sau giữ nguyên.

### Runtime/DB/media đúng source

- Backend mới `http://127.0.0.1:18786`, bind loopback, PID9824 tại thời điểm ghi. JAR build đầy đủ bằng Maven từ source tích hợp; không overlay class vào artifact cũ. SHA256 sau fix `a85a3181b1baec7b55e2f5485faa98c8162dd0e1c6a6757e780ffc704df5beee`. Base build c567092e + delta được hash trong `source-manifest-final.json`; `backend-runtime.json`/`RESULT.json` ghi provenance và head cuối. Chỉ dừng PID1384 do chính task tạo để rebuild lỗi receipt; không dừng backend owner.
- DB E2E **mới** `gymstar_admin_ux_e2e_20261205_uxi1`, PostgreSQL local55432. Migration từ đầu/validate thành công79entry, maxV77; disposable migration check cũng PASS và dọn container riêng. **Không migration mới**, không repair/xóa history/đổi số migration/tắt validation, không chạy JAR này lên DB QA cũ.
- Bucket riêng `gymstar-admin-ux-e2e-20261205-uxi1`, RustFS S3-compatible19000 có Docker volume `/data`; policy private mặc định, không public. Clam thật19310, không mock/giả CLEAN. Cùng pipeline auth/content validation/hash/scan/store. Worker tri thức/scheduling/orphan/push của runtime này tắt; provider simulated, không paid call. JWT issuer/secret riêng; credentials ngoài Git/evidence. Mail xác minh chỉ local Mailpit11025, địa chỉ synthetic example.test.
- CORS kiểm HTTP: Origin127.0.0.1:5175 được cho phép đúng origin, origin5174 bị403; không wildcard hoặc bỏ Origin. Frontend **dự kiến** `http://127.0.0.1:5175`, proxy18786, nhưng lệnh Start-Process Vite bị automatic approval review từ chối `blocked by policy`. Không thử shell/port/launcher/cơ chế khác. **5175 chưa chạy; Browser E2E trên source tích hợp NOT RUN**. Không dùng5173/5174owner thay thế, không đổi proxy/runtime đang phục vụ owner.

### E2E theo lớp — kết quả thực tế

| Flow | HTTP/DB/storage trên bản tích hợp | Browser / gap còn lại |
|---|---|---|
| Ảnh bài tập | Tạo draft/variation → upload PNG → Clam CLEAN → DB/link/private bucket → GET bytes/hash → GET lại/version → thay → gỡ PASS. Empty/fake PNG/real GIF/oversize bị400; nonadmin403; wrong exercise/variation404; exact retry version cũ409 không thêm media. Ảnh còn tham chiếu bởi bài khác vẫn đọc được sau thay; detach không xóa object/metadata. MetadataPENDING fixture riêng trả404, không đánh dấu CLEAN | BỊ CHẶN: chọn file/preview/upload/reload trong Browser; busy/error/retry UI; mất response ở tầng transport thật chưa mô phỏng. Đã kiểm replay cùng command sau bỏ qua response, không gọi đó là network-drop PASS. GIF thực không hỗ trợ. Mobile image display NOT RUN; contract app không đổi |
| Correction | Case/grant thật mới, own-active endpoint đúng actor. Preview không domain-write hoặc tạo correction. Apply/readback/history/reason/actor/audit PASS. PATCH vắng/null giữ phone; blank xóa vềnull. Saiactor/subject/scope/revoked/expired thật403; thiếu step-up403; đổi source sau preview409;2POSTcạnh tranh201/409, replay409, mỗi correction đúng1admin_action | BỊ CHẶN: presentation/modal/JSONclosed/keyboard trên runtime mới; GET-denied cache và client normalization được kiểm tự động, không thay Browser |
| HLV/Người dùng |8account synthetic; profile tạo API,0năm. Upload tài liệu quaClam/S3 thật; detail đúng tên, certificate/document list/download bytes PASS; nonadmin403. Reject reason rỗng400; approve/reject readback history/reason/note/actor/time thật. Race200/409; retry quyết định409, đúng1terminal history+1audit/app. VERIFIED khácactivity và0coaching relationships | BỊ CHẶN: viewer/tải file/decision/race từ Browser mới. Chứng chỉ là metadata synthetic seed có audit vì không có API tạo certificate; không giả bằng cấp thật. Không tuyên bố toàn query matrix/screenreader đã kiểm UI |
| Food/provenance | Sau fix, sourceAssessment SYNTHETIC dù raw sourceName khai báoUSDA; giữ metadata gốc. Nutrient0khácnull. Receipt cũ phục hồi và fresh create/retry cùng food/revision, không trùng | Browser form-reset và source disclosure trên runtime mới NOT RUN; test unit/integration cho MISSING/CONFLICT/DECLARED và form reset PASS |
| Main regression/operations | Import một tài liệu đã có owner-approved registry, hash/bytes/path/lineage thật → review/publish/archive trả200empty → GET ACTIVE/ARCHIVED; nonadmin403. Job QUEUED giữ đúngstate, subjectName/documentId thực. F01flag baseline true, không gọi AI. CORS allow/deny thật | Browser readback-error-only/no-repeat mutation, mất quyền che cache, actor switch, moderation transitions/controls được suite231 kiểm; Browser mới NOT RUN. Main app/chat/native không mất source; native NOT RUN |

Fixture pending media là setup trạng thái âm tính được ghi audit, không phải kết quả scanner giả; đối tượng này không có binary ready. Fixture ảnh ghi rõ synthetic, gắn bài test riêng, không gán vào bài tập thật. Không seed dữ liệu UI giả để chụp ảnh nghiệm thu.

### Checks trên source tích hợp

| Lệnh / phạm vi | Kết quả | Evidence trong thư mục lượt này |
|---|---|---|
| `npm ci --no-audit --no-fund` |121package riêng worktree; không dùng node_modules/cache của owner | `npm-ci.log` |
| Admin full `npm test --workspace apps/admin-web -- --maxWorkers=1 --reporter=dot` |36suite/**231PASS**,0skip; gồm2ca cache401/403 và12ca grant scope mới | `admin-tests-final-scope.log` (lượt219 trước sửa scope giữ ở `admin-tests-final.log`) |
| `npm run lint:admin`; `npm run typecheck --workspace apps/admin-web`; `npm run build:admin` |PASS; build chunk593.38kB warning; React act/jsdom warning được giữ, không phải Browser acceptance | `lint-admin.log`, `admin-build.log`, `final-checks.log` |
| Maven package scope Admin/media/correction/HLV/nutrition/content/AI-image/CORS/architecture |**222PASS**,0failure/error/skip trước fix receipt; không cộng với lượt sau | `backend-package.log` |
| Maven package sau fix: NutritionCatalogProvenanceTest + AdminOperationsIntegrationTest(strict) + FoodAnalysisConfirmationIntegrationTest |**28PASS**,0failure/error/skip; strict RED trước sửa được giữ | `food-strict-package.log` |
| `npm run validate:contracts` |OpenAPI +14schema/52fixture PASS | `contracts.log` |
| `npm run test:contracts`; `validate:ux-docs`; `validate:knowledge`; `test:knowledge` |PASS; không dùng số test lịch sử | các log tên tương ứng |
| `npm run test:migrations` |Fresh canonical migration PASS, dọn disposable project riêng | `migrations.log` |
| Main path/migration/app preservation; source snapshot delta; secret/file manifest; `git diff --check` |Ghi kết quả cuối trong handoff validation | `main-preservation.json`, `preservation-check.json`, `handoff-validation.json` |

Danh mục31route và5cặp ảnh bên dưới vẫn được giữ. **Toàn bộ Browser check mới** ở1440/1280/1024/768/390 (và360/430) chưa chạy vì frontend launch bị chặn; các ảnh/metrics cũ không được nâng thành PASS của runtime mới. Route nào chỉ có HTTP/test ở lượt này phải đọc cùng bảng lớp trên. CI phải kiểm đúng PR head cuối; kết quả được chốt ở `RESULT.json` và bàn giao chat, không lấy run của main hoặc SHA cũ.

### Evidence, preservation, cleanup và owner QA

Thư mục evidence hiện tại: `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\qa-reports\20261205-admin-ux-integration`. Hai thư mục lịch sử `20261204-admin-ux-batch1-20261204` và `20261204-admin-ux-abcd` vẫn ở project qa-reports cũ. Các link relative lịch sử bên dưới được hiểu theo worktree gốc; không giả rằng chúng tồn tại cạnh checkout mới. Source snapshot/manifest không chứa credentials; không commit artifact/log/cache/fixtures cá nhân.

- Giữ DB/bucket/8account synthetic và backend18786 cho owner QA; runtime metadata là nguồn PID hiện tại. Tài khoản/password synthetic app nằm riêng tại `C:\Users\ADMIN\.codex\tmp\gymstar-admin-ux-e2e-accounts.private.json`, ngoài Git/evidence; không in vào chat/PR. Không chia sẻ private runtime config chứa key hạ tầng.
- Không business-write vào các DB QA/clone cũ, không production/paidAI/Word. Không đổi password/quyền tài khoản thật. Không dọn Mailpit/S3/CVAT dùng chung; chỉ project Testcontainers/migration disposable được tự dọn. Owner runtime5173/5174/18782/18785/18781/18780 giữ nguyên nếu đang chạy.
- Chỉ có frontend bị chặn; backend mới đã chạy và kiểm HTTP thật, khác blocker backend lịch sử. PR giữ Draft; không merge/auto-merge. Còn thiếu Browser integrated toàn bộ ba flow trọng yếu, thực tế mất mạng khi upload, native/app consumer visual và mọi tổ hợp accessibility/viewport.
- Owner QA: trước tiên xác nhận backend18786 healthUP và runtime metadata đúngDB mới. Khi frontend source mới được phép chạy tại5175, đăng nhập full/limited fixture → exerciseUXI1_MEDIA upload/reload/thay/gỡ → correction caseUXI1/chọn đúnggrant USER_PROFILE/preview/step-up/apply → HLV A/B xemdocument/history, tạo fixture mới nếu cần quyết định → foodSYNTHETIC/null0 → knowledge/operations/denied config. Không dùng runtime5174cũ hoặc dữ liệu owner để thay ca này.

## Đợt gộp 2–4 — A → B → C → D (04–05/12/2026)

Owner giao toàn bộ A/B/C/D, không mở thêm phạm vi; giữ toàn bộ đợt 1. Baseline branch `codex/gymstar-admin-redesign-20261203`, HEAD `6a9e36187296de36311a6ce448c42e3ca5d03338`, 48 tệp đã thay đổi trước lượt này. Snapshot hash và checklist ở `../../qa-reports/20261204-admin-ux-abcd/source-before.json` / `checklist-before.md`. Không commit/push/deploy, không sửa Word, không gọi AI trả phí, không business write production.

| Phần | Route / bề mặt | Triển khai | Tự động | Browser / tích hợp thật |
|---|---|---|---|---|
| A | R07–R10, ảnh theo biến thể; create/edit/detail/list | SOURCE ĐÃ SỬA | Admin 70 PASS; backend 51 PASS; 0 skip | UI hiện có đọc source mới; endpoint ảnh backend cũ trả 404; chưa nghiệm thu lưu bền vững trên storage thật |
| B1 | R11 nguồn, revision, dinh dưỡng/đơn vị | SOURCE ĐÃ SỬA | 217 Admin full + backend B/C59 PASS; xem log riêng | UI nguồn/null/0 đã kiểm; chưa gửi revision/công bố trên UI lượt này |
| B2 | R21/R22 correction list/filter/form/detail/diff | SOURCE ĐÃ SỬA | Diff/PATCH/receipt/quyền/concurrency PASS | UI lịch sử, modal, picker đã kiểm; form apply mới BỊ CHẶN bởi API grant404 của backend cũ |
| C1 | R14/R15/R24–R29 AI/jobs/delivery/media/health | SOURCE ĐÃ SỬA | Backend B/C59 + boundary/migration7 PASS | Đã mở cả4tab, AI list/detail; tên job mới chưa có trên backend cũ |
| C2 | R01/R02/R12/R13/R16–R20/R23/R30/S01 | SOURCE ĐÃ SỬA | Admin217 full PASS,0skip | UI đại diện tất cả nhóm; quyền thật, modal/cancel/Escape; chưa toàn bộ command/tổ hợp lỗi |
| D | Toàn bộ inventory + hồi quy R03–R06 | KIỂM ĐƯỢC MỘT PHẦN, CÒN BLOCKER E2E | Lint/typecheck/build/OpenAPI/docs PASS; Admin217+39 sau chỉnh cuối | Đã đối chiếu5ảnh + desktop/hẹp; KHÔNG nghiệm thu toàn Admin |

### A — source, API, storage và lifecycle

- Tái sử dụng schema `exercise_media` theo variation + `media_files`; không migration. Module media sở hữu port đăng ký metadata; module exercise sở hữu liên kết. Tách implementation scanner/S3 của TrainerDocumentStorageService thành common BinaryMediaStorage; facade HLV giữ API và cấu hình hiện hữu, không tạo pipeline/quét/storage song song.
- API mới Admin list/POST multipart/DELETE detach/GET content tại `/admin/exercises/{exerciseId}/media`; kiểm ACTIVE account, ADMIN + CATALOG_MANAGE trước đọc metadata; chỉ DRAFT được mutate, lock exercise và kiểm expectedVersion, version tăng, audit ghi cùng transaction. Scanner fail closed; metadata CLEAN chỉ ghi sau decode/scan/storage; rollback dọn object mới.
- PNG/JPEG tối đa 10 MiB (cùng multipart/storage hiện hữu), decode thật và chặn trên 16 megapixel để giới hạn bộ nhớ; GIF chưa hỗ trợ, không giả preview động. Header content no-store/nosniff, không public/base64 URL. Blob chỉ là preview từ private API, không là lưu bền vững.
- Thay/gỡ chỉ detach, không xóa tệp cũ còn có thể được tham chiếu. Sửa bản nháp giữ liên kết ảnh cho code variation còn tồn tại; removed variation không xóa asset. Thumbnail ID lấy trong query trang, không query identity/media metadata từng dòng.
- Mobile catalog hợp đồng cũ giữ nguyên: media reference + available chỉ khi CLEAN; Mobile hiện chỉ báo có tư liệu, chưa hỗ trợ phát, không tuyên bố đã xem ảnh Mobile. Admin additive API không thay consumer contract.
- Browser Chrome 5174 → backend cũ18785: đã mở list và Bird-dog detail; source UI mới hiện panel ảnh, backend cũ trả404 rõ ràng (không thành empty). [Ảnh thực tế](../../qa-reports/20261204-admin-ux-abcd/a-existing-runtime.jpg). Không gọi đây là API/storage E2E. Lần khởi động runtime riêng trước đã bị automatic review chặn `blocked by policy`; không dùng phương thức khác để vượt chặn.
- `a-accepted-tests.log`: 6 suite / 70 PASS, 0 skip; có React act warning cũ. `a-backend-pass.log`: 51 PASS, 0 failure/error/skip, PostgreSQL Testcontainers; API image persistence/association/private read/detach/version0/stale409/403 + decoder + 20 ca hồi quy storage/scanner HLV. `a-openapi.log`: PASS. Các log lượt lỗi giữ nguyên, không đổi thành PASS. `a-typecheck.log`: PASS. Backend lượt đầu 27 PASS +2 lỗi setup fixture (DRAFT chưa có variation), đã sửa setup riêng test; lượt cuối51 PASS như trên, không coi lượt lỗi là PASS. Storage/scanner trong test API dùng mock rõ ràng, PostgreSQL Testcontainers thật; không thay bằng chứng storage thật.
- Owner đã gửi đủ 5 ảnh gốc, lưu nguyên bản `original-1.png`…`original-5.png` trong evidence: (1) correction JSON → B2; (2) jobs enum/UUID/retry → C1; (3) synthetic gán USDA → B1; (4) exercise enum/cột mã/thiếu ảnh → A; (5) HLV UUID/empty/khoảng trống/actions → hồi quy đợt1 trong D. Ảnh dùng làm finding, không là chỉ dẫn thực thi.
- Self-review: giữ version0 theo contract hiện hữu (test mới phát hiện Min1 sai); uploader nhớ version mới sau mỗi lần thành công; guard mounted tránh callback upload sau rời trang/logout làm lại cache; request/preview objectURL được abort/revoke. Test từ chối quyền dùng actor không có ADMIN trong DB, không chỉ đổi role claim của một Admin thật.

### B — nguồn và hiệu chỉnh (tiếp tục 05/12)

- Nguồn gốc lỗi được xác nhận bằng metadata fixture QA216: source_name mặc định USDA trong khi release/name ghi SYNTHETIC/NOT USDA. Thêm sourceAssessment ở phản hồi backend, giữ nguyên metadata gốc và DB; client có cùng kiểm tra tương thích runtime cũ. SYNTHETIC/MISSING/CONFLICT/DECLARED tách biệt; khai báo nguồn không là đã xác minh. Null dinh dưỡng giữ riêng với0; cơ sở100g, đơn vị và bản sửa đổi tiếng Việt. FDC/URL/declaration ở disclosure nguồn; không xóa/đổi tên fixture.
- CorrectionComparison chỉ chuẩn hóa allowlist hồ sơ/số đo: wrapper DB, snake_case→camelCase, số thập phân và thời gian. So sánh appliedData khi có; PATCH vắng/null phone giữ nguyên theo API; empty string là intent gỡ và backend chuẩn hóa thành null. Không đối chiếu code đơn vị với numeric ID khi thiếu mapping. JSON và mã có vùng kỹ thuật đóng; quyền correction hiện hữu vẫn bắt buộc.
- Lý do mới liên kết chính xác bằng correctionId trong metadata admin_actions, DTO reason nullable; không đoán lý do cho lịch sử cũ. Không migration. SupportCaseSelect tìm theo tiêu đề/mã nghiệp vụ với10 kết quả/trang và một lookup cho lựa chọn sẵn; grant picker chỉ đọc quyền active DATA_CORRECTION của chính Admin, kiểm target/case. API additive `/admin/privileged-access/active/data-correction`; không mở rộng authority. Bản ghi số đo vẫn cần reference khi không có API chọn số đo theo grant; ghi là gap UX.
- `b-admin-final.log`: 11 PASS/5 suite,0 skip; nguồn/diff/ẩn JSON/preview/conflict. `b-backend.log`:41 PASS,0 skip; `b-receipt-regression.log`:3 PASS gồm Food receipt serialize/readback. Lượt `b-verified.log` bị gián đoạn (code cache warning), không tính pass; kiểm lại trong bc-backend.log. `b-openapi.log`, `b-typecheck.log` PASS trước sửa C; sẽ kiểm lại hợp đồng cuối.
- Browser runtime cũ5174→18785: food synthetic không hiển thị là nguồn USDA, [ảnh nguồn](../../qa-reports/20261204-admin-ux-abcd/b-food-source-desktop.jpg). Modal trước/sau đúng tên cũ/mới và null giữ nguyên, JSON đóng, Escape trả focus; ảnh b-correction-1440.jpg là lượt phát hiện modal520px gây scroll, đã sửa lên960px và cần kiểm lại. API grant/reason mới chưa có trong runtime này; không gọi đây là exact-source E2E.

### C — vận hành và các bề mặt còn lại

- F09/F10/P2-M2+M6: giữ quyền quản trị nền tảng, không có AI Apply/replay trả phí. Job query joins tài liệu/phiên bản một lần để lấy tên/documentId/timestamp thật, không query danh tính từng dòng. Chỉ đưa boolean có lỗi, không lộ raw error/private content; giữ lịch sử backend. OperationalRecord additive, constructor cũ giữ tương thích; không migration.
- QUEUED là chờ, RUNNING là xử lý; null retry tách chưa lên lịch/không áp dụng; không nút retry/cancel khi API chưa hỗ trợ. Mã/traces vào TechnicalDetails có sao chép. AI danh tính tiếp tục bị ẩn theo allowlist hiện hữu; không suy luận non-evaluation là model thật/production. Validation, citations, token0/null và lỗi được giữ.
- Support/moderation/access/audit dùng nhãn tiếng Việt và lỗi chung; tên thiếu không thay bằng UUID/Hệ thống giả. Quyền thu hồi dùng dialog/reason/busy/error thay prompt/alert. Food publish/retire/revision dùng dialog với command/idempotency payload cố định. Knowledge giữ hash/history/readback guard, dịch trạng thái/technical readiness,0byte không thành thiếu; lọc rõ trong trang hiện tại. Config giữ version/step-up/audit, metadata kỹ thuật đóng. Dashboard nguồn nghiệp vụ tiếng Việt. Unknown route có trạng thái404 và link về tổng quan.
- Lượt full cuối35suite/217 PASS,0skip (`d-admin-accepted.log`); sau chỉnh riêng form/bảng bài tập chạy lại3suite/39 PASS (`d-exercise-accepted.log`), không cộng dồn. Backend B/C59 và boundary/migration7 PASS. Browser hoạt động; đã dọn riêng phiên/tab QA và reset viewport, không thao tác tab app học viên hoặc tab khác.


### D — bàn giao thực tế 05/12/2026

**Kết luận:** A/B/C đã có source; D đã thực hiện các kiểm tra độc lập khả dụng. **Chưa nghiệm thu toàn bộ**: backend QA đang chạy không chứa source mới; API ảnh và quyền correction mới trả404, lịch sử HLV chưa có. Khởi động runtime riêng trước đó bị automatic approval review từ chối với lý do `blocked by policy`; không thử cơ chế khác để vượt chặn. Không coi mock storage trong integration test hoặc UI tương thích backend cũ là E2E mới.

- HEAD cuối vẫn `6a9e36187296de36311a6ce448c42e3ca5d03338`, branch `codex/gymstar-admin-redesign-20261203`. Toàn bộ thay đổi chưa stage/commit/push. Giữ48tệp baseline; các tệp dùng chung được mở rộng trong phạm vi A–D, không rollback đợt1. Danh mục/hash đầy đủ ở `d-source-manifest.json`, đối chiếu baseline ở `d-handoff-validation.json` trong evidence.
- Runtime UI thật: `http://127.0.0.1:5174`, Vite PID9220; backend18785 PID24056, DB clone `gymstar_followup_candidate_20261202`, Flyway77. Backend QA18782 PID16856, DB `fitness_preview_wave6_20261129`, Flyway76. App học viên18781 PID29080 do owner bật, không thay đổi/tắt. Không dùng một backend dựng từ base cũ thay các runtime chứa prerequisite app/chat.
- Backend clone JAR SHA256 `0fd6e35de7abee646866c29bb992979920f1e49d85de9f930c9b0321c7eeaf54`; backend QA JAR SHA256 `9ddb9da64460e08cb461dae3c9132443be365543dc7db78ab51518b6bec8c5a9`. Đây là artifact cũ, **không** hash source A–D.
- Actor UI full16quyền: Minh Hữu Admin QA; actor ít quyền11: QA Admin28-11. Login/logout riêng phiên Browser, không force logout. Actor ít quyền không thấy link cấu hình/vận hành hệ thống và mở URL cấu hình nhận denied thật, không lộ nội dung. Bản ghi AI detail tạo audit đọc theo nghiệp vụ hiện hữu; không gọi model/provider.
- Chrome từng giữ cache module rỗng do HMR nhận file giữa lúc ghi. Đã xác nhận source có export và build được; invalidation mtime đúng3module rồi reload đã phục hồi. Không khởi động lại backend hoặc xóa cache/working tree hàng loạt. UI cuối dùng bản nạp mới, không dựa vào trang còn chạy module cũ.

#### Kiểm tra cuối và giới hạn từng lớp

| Lệnh / phạm vi | Kết quả thực tế | Log trong evidence |
|---|---|---|
| `npm run lint:admin` | PASS, không warning | `d-lint-accepted.log` |
| `npm run typecheck --workspace apps/admin-web` | PASS sau chỉnh cuối | `d-typecheck-handoff.log` |
| `npm run build:admin` | PASS, có cảnh báo chunk592.93kB >500kB; build cũng chạy tsc | `d-build-handoff.log` |
| `npm test --workspace apps/admin-web -- --maxWorkers=1 --reporter=dot` | **35suite/217 PASS,0skip**; trước thay đổi cuối chỉ ở exercise/form/copy404 | `d-admin-accepted.log` |
| Test lại3suite exercise sau thay đổi cuối: `… src/features/exercise/ExerciseCatalog.test.tsx src/features/exercise/ExerciseDraftForm.test.tsx src/features/exercise/ExerciseDraftPages.test.tsx` | **39 PASS,0skip**; không cộng vào217 vì trùng ca | `d-exercise-accepted.log` |
| Backend A: AdminExerciseCatalogIntegrationTest, AdminExerciseCatalogServiceUnitTest, ExerciseImageValidationTest, TrainerDocumentStorageServiceTest | **51 PASS,0failure/error/skip**; PG Testcontainers thật; scanner/objectstorage mock trong ca API,20ca storage hồi quy riêng | `a-backend-pass.log` |
| Backend B/C: provenance, support/correction/auth/audit, nutrition receipt, content, operations, AI allowlist | **59 PASS,0failure/error/skip**, PG Testcontainers | `bc-backend.log` |
| Backend SupportModuleArchitectureTest, UserModuleArchitectureTest, WorkoutModuleBoundaryTest, AdminOperationsRoleMigrationIntegrationTest | **7 PASS,0failure/error/skip**; migration quyền hiện hữu, không thêm migration | `d-backend-boundary.log` |
| Redocly lint `contracts/openapi/openapi.yaml` dùng CLI đã cài ở integration | PASS; không copy source integration | `d-openapi.log` |
| `npm run validate:ux-docs` | PASS,18tệp bắt buộc | `d-ux-docs.log` |
| `git diff --check`, đủ31ID, link ảnh/log tồn tại, SHA manifest, giữ file baseline | Kiểm cuối ghi riêng JSON | `d-handoff-validation.json` |

Các log RED/lỗi cũ được giữ: nhãn test cũ sau dịch, lỗi callback TypeScript khi thêm fallback formatter, lượt đo khi bảng còn loading, lỗi cache HMR, modal520px và cuộn kép. Đã sửa source/expectation phù hợp rồi kiểm lại như trên; không xóa evidence lỗi để tạo kết quả đẹp. Test có React act warning ở ExerciseDraft và jsdom không điều hướng Document thật; không phải skip hoặc bằng chứng Browser.

Hồi quy đợt1: full Admin gồm test người dùng, HLV, preview, focus và race;20ca storage HLV đi qua implementation đã tách.91backend đợt1 là kết quả trước, không nói đã chạy lại91ca trong lượt D. UI tìm `QA UX1` → mở A cho thấy0năm, chưa có hồ sơ học viên/phone tách biệt; PENDING HLV đúng người, nút cách nhau; mở từ chối, nút xác nhận rỗng khóa, Escape trả focus. Tài liệu PDF/upload/approve/reject/409/retry đã có evidence đợt1; lượt D chỉ xem lại hồ sơ, không gửi quyết định hoặc upload mới.

#### Checklist toàn route hiện tại (thay cho trạng thái lịch sử bên dưới)

“Tự động PASS” là suite liên quan đã chạy; không chứng minh mọi tổ hợp UI hoặc runtime mới. “UI một phần” ghi đúng thao tác đã làm; command chưa bấm vẫn chưa nghiệm thu. Bảng phủ31ID, gồm các form/modal được kiểm kê từ đợt1.

| ID / route | Source và phần sửa | UI thực tế / phần chưa kiểm |
|---|---|---|
| R01 `/login` | Giữ auth/refresh/guard; shared state/focus | Đã login2actor/logout; chưa cưỡng bức hết hạn phiên ở lượt D |
| R02 `/` | Nhãn nguồn/KPI,0khác thiếu | Đã xem queue/KPI thật0/5/1; chưa mọi partial failure |
| R03 `/users` | Đợt1: danh tính/liên hệ/enum/tìm/lọc | Tìm QA UX1 ra2người; mở đúngA; empty/filter trước có evidence đợt1 |
| R04 `/users/:userId` | Đợt1: hồ sơ/0/technical/dialog | UI0năm/hồ sơ/vai trò; chưa gửi sanction/role/logout-all |
| R05 `/trainer-applications` | Đợt1: tên/trạng thái/ngày/filter | Đã lọc PENDING và mở đúng người; paging xét duyệt chưa lặp lại |
| R06 `/trainer-applications/:applicationId` | Đợt1: tài liệu/cert/history/decision | Cùng hồ sơ ảnh5: tên ở đầu, empty gọn, hủy/Escape đúng; history DTO mới BỊ CHẶN; file/decision E2E kế thừa evidence đợt1 |
| R07 `/exercises` | A: thumbnail/name/taxonomy/technical/cột; D bỏ wrapper cuộn thừa | Tìm không khớp→empty, DRAFT, trang2/3; chỉ1vùng cuộn ở360/390/430; thumbnail mới chưa có trong API cũ, hiển thị “Chưa có dữ liệu ảnh” |
| R08 `/exercises/new` | A: chọn ảnh + save draft rồi upload; taxonomy dịch | Đã mở form, thấy ô chọn tệp/giới hạn, kiểu vận động tiếng Việt và Hủy; chưa chọn tệp thật; chưa tạo/upload UI thật |
| R09 `/exercises/:exerciseId/edit` | A: giữ association khi lưu variation; hướng dẫn media tại detail | Đã mở draft fixture, version/form/Hủy; chưa gửi sửa cạnh tranh trong Browser; tự động có kiểm |
| R10 `/exercises/:exerciseId` | A: private media/manage replace/detach/lifecycle | Bird-dog metadata hiển thị, media404 thật có lỗi/retry; upload/lưu/reload/thay/gỡ storage thật **BỊ CHẶN** |
| R11 `/nutrition/catalog` | B1: provenance/null/0/100g/revisions; C dialog xác nhận | Đã xem9bản ghi, nguồn synthetic đúng, savedsummary đạm0g khác kcal thiếu, mở revision; chưa gửi revision/publish/retire UI lượt D |
| R12 `/knowledge` | C2: tiếngViệt/lọc trong trang/source/JSON import có mục đích | Đã xem list và form nhập; chưa submit import Browser; validation/lifecycle tự động |
| R13 `/knowledge/:documentId` | C2: loại/ngôn ngữ/readiness/filesize/hash technical; giữ readback | Đã mở tài liệu thật/phiên bản ARCHIVED, loại Bài viết, TiếngViệt, technical; chưa gửi review/publish/archive ở UI lượt D |
| R14 `/ai/operations` | C1: công việc/mục đích/private subject/metrics/link theo quyền | Đã xem6yêu cầu, link vào detail; chưa mọi filter/status/paging UI |
| R15 `/ai/runs/:runId` | C1: tiến trình/validation/citation/privacy/technical | Đã mở run thực,300token/58ms, mode chưa xác định thật/mô phỏng, không nút Apply/replay; narrow390 không tràn |
| R16 `/support-cases` | C2: nhãn/errors/identity; shared picker | Đã xem2phiếu; modal/picker đợt1 có evidence; chưa tạo phiếu mới lượt D |
| R17 `/support-cases/:caseId` | C2: namefirst/technical/timeline/semantic form label | Đã xem SUP100002/lịch sử, trạng thái tiếngViệt không rawenum, nhãn form; chưa submit phân công/status/note |
| R18 `/moderation-cases` | C2: loại/name/priority/status/technical | Đã xem list, Đã đóng không lặp nhãn; chưa submit tạo/selector các loại |
| R19 `/moderation-cases/:caseId` | C2: lịch sử/action/actor fallback/technical/errors; giữ lifecycle | Đã mở closedcase, terminal status khóa, lịch sử đúngactor; không gửi chế tài/quyết định; toàn bộ quyền/race kiểm tự động |
| R20 `/privileged-access` | C2: đúng requestedByName, link phiếu, picker, revoke dialog | Đã thấy MinhHữu thay missing do mapping sai; modal390 chọn SUP100002, hủy/Escape/focus đúng; chưa kích hoạt/revoke quyền thật |
| R21 `/data-corrections` | B2: schema-normalized history/filter/diff | Đã xem đúng tên trước/sau, nullgiữnguyên, JSONđóng; modal960 desktop và390; Escape trả opener |
| R22 `/data-corrections/new` | B2: case/user/grant selection, preview,clear intent,receipt | Đã mở form/pickers; activegrant endpoint404 của backend cũ khóa preview: **BỊ CHẶN** Browser apply mới, không điền UUID bypass |
| R23 `/audit-logs` | C2: nhãn/actor/technical,JSON modal đóng | Đã xem log thật/mở-hủy modal; chưa mọi filter/paging. Actor/target ID lookup kỹ thuật vẫn còn, không tải rộng danh tính khi thiếu quyền directory |
| R24 `/operations` | Redirect hiện hữu sang jobs | Đã điều hướng đúng jobs, không tạo tác vụ |
| R25 `/operations/health` | C1: nhãn kết nối/missing/update | Đã đọc3dịch vụ UP thật, có thời điểm; chưa chủ động tắt dịch vụ để tạo DOWN |
| R26 `/operations/jobs` | C1: tên tài liệu từ joinedDTO/state/retry/nextstep/technical | Đã thấy6QUEUED=chờ,0/3, chưa lên lịch; RUNNING lọc ra0; tên mới/link backend **chưa có runtime**, integration đã kiểm |
| R27 `/operations/deliveries` | C1: kênh/ẩn recipient/null/0/N/A | Đã xem71bản ghi,0lần thử khácmissing,lastattempt thiếu; chưa mọi trang/lỗi kênh |
| R28 `/operations/media` | C1: tổng hợp kết quả quét/technical | Đã đọc154CLEAN ở metadata thật; không suy quyền đọc binary; không tạo tệp nhiễm thật |
| R29 `/configuration` | C2: metadata/version/reason/stepup và errors | Fullactor mở/hủy dialog F01; Admin11 denied thật và menu ẩn; không đổi cấu hình/gọiAI |
| R30 `*`, `/operations/:kind` sai | C2:404 + quay lại, nguồn không hợp lệ | Đã mở2URL không tồn tại; state/link rõ; không gửi query source vô hiệu |
| S01 shell/shared | A–D: formatter/state/technical/picker/modal/overflow | Drawer390 khóa body, Escape trả nút; config denied; copy/focus đợt1; font computed SegoeUI/Arial. Chưa mọi tổ hợp screenreader/zoom/contrast |

#### Đối chiếu5ảnh gốc và responsive

| Finding gốc | Sau sửa trên runtime đang có | Bằng chứng |
|---|---|---|
| 1: JSON correction mặc định | Bảng trước/sau, chỉ tên đổi; nullphone giữ nguyên; actor/case/time; reason cũ ghi chưa liên kết; JSON đóng | [Gốc1](../../qa-reports/20261204-admin-ux-abcd/original-1.png) · [Sau1](../../qa-reports/20261204-admin-ux-abcd/d-correction-1440.jpg) |
| 2: REINDEX/QUEUED/UUID/retry | Nhãn công việc, chờ đúngstate,0/3/chưa lên lịch, nextstep; tên chưa có báo thiếu trung thực | [Gốc2](../../qa-reports/20261204-admin-ux-abcd/original-2.png) · [Sau2](../../qa-reports/20261204-admin-ux-abcd/d-jobs-1440.jpg) |
| 3: SYNTHETIC bị gán USDA | Dữ liệu kiểm thử — không phải nguồn USDA; metadata khai báo cũ giữ trong disclosure | [Gốc3](../../qa-reports/20261204-admin-ux-abcd/original-3.png) · [Sau3](../../qa-reports/20261204-admin-ux-abcd/d-food-final-1440.jpg) |
| 4: bài tập rawcode/enum/thiếu ảnh | Tên/nhóm cơ/dụng cụ/độ khó tiếngViệt; mã thu gọn; dữ liệu ảnh API cũ không suy thành noimage | [Gốc4](../../qa-reports/20261204-admin-ux-abcd/original-4.png) · [Sau4](../../qa-reports/20261204-admin-ux-abcd/d-exercises-final-1440.jpg) |
| 5: HLV UUID/empty/card cao/actions dính | Cùng hồ sơ cc9b38fd: tên đầu trang,2cột,empty gọn,button cách nhau; history mới còn backendblocker | [Gốc5](../../qa-reports/20261204-admin-ux-abcd/original-5.png) · [Sau5](../../qa-reports/20261204-admin-ux-abcd/d-trainer-1440.jpg) |

Metrics thật: `d-user-metrics.json` tại360/390/430 không pageoverflow; bảng exercise cuối `d-exercise-metrics-accepted.json` có đúng1table-scroll,client/scroll trang345/345,375/375,415/415. Lượt `d-exercise-metrics-final.json` đo lúc loading, **không dùng làm pass**. Modal correction desktop960,table910 và page1425/1425; ở390panel343,scrollHeight1166,panel812/top16 (cuộn nội dung), comparison600 cuộn ngang trong vùng bảng. Modal privileged390panel328 rộng/scroll328,cao812/top16, dài1155cuộn; Escape trả opener. AI390page375/375. Font UI computed `"Segoe UI", Arial, sans-serif`; không đổi font PDF hoặc bản Word.

Ảnh bổ sung: [AI390](../../qa-reports/20261204-admin-ux-abcd/d-ai-detail-390.jpg), [modal quyền390](../../qa-reports/20261204-admin-ux-abcd/d-access-modal-390.jpg), [denied thật390](../../qa-reports/20261204-admin-ux-abcd/d-permission-390.jpg), [API grant404](../../qa-reports/20261204-admin-ux-abcd/d-correction-runtime-blocker.jpg). Ảnh modal quyền ghi một frame trước khi kết quả chọn cập nhật; xác nhận chọn đúngphiếu và focus có trong thao tác Browser, không lấy ảnh này chứng minh submit.

#### API / DB / media và bảo toàn

- Additive: exercise metadata/private upload/detach/content + thumbnailMediaId; ownactive DATA_CORRECTION grant query; correction reason nullable; Food sourceAssessment; jobs subjectName/documentId/updatedAt/errorPresent. Đã cập nhật OpenAPI. Giữ DTO history đợt1. Không đổi enum, không schema migration, không nới guard/APIquyền.
- Metadata ở PostgreSQL; binary qua scanner/S3 common; thẩm quyền catalog và DRAFT/version khóa transaction/audit,10MiB/16MP,PNG/JPEG. Không public/base64 file; detach không xóa asset còn tham chiếu. Scanner failclosed, không coi pending là ready. Mobile hợp đồng media hiện hữu giữ nguyên; hiển thị ảnh mới trên app **NOT RUN**.
- Không HTTP business write vào2DB đang chạy ở lượt A–D; Browser chỉ đọc/login/logout (audit đọc có thể tăng). Các write kiểm tự động ở Testcontainers cô lập. Không tạo/xóa/đổi tên dữ liệu QA cũ; không production, paidAI, Word hoặc Git mutation. Không tắt runtime owner/student/CVAT.
- Read-only kiểm cuối `d-preservation-final.json`: clone17workout/58measurement/108food/15plannedworkout/60plannedmeal/2period/0trainer khớp baseline đợt1. QA DB hiện61measurement so với58ởbaseline cũ; không suy nguyên nhân hoặc rollback khi owner đang QA app. Daily nutrition intake là **view112dòng**, không phải metric intake0của hồ sơ cũ; không dùng2metric khác nghĩa để kết luận tăng/xóa dữ liệu. Không tuyên bố toàn bộ2DB bất biến chỉ từ tổng số.


<details>
<summary>Tệp thay đổi cuối (gồm48tệp baseline đã có; không tách thành commit)</summary>

```text
apps/admin-web/src/App.tsx
apps/admin-web/src/components/AdminActionDialog.tsx
apps/admin-web/src/components/AdminFoundation.test.tsx
apps/admin-web/src/components/AdminLayout.tsx
apps/admin-web/src/components/ConfirmationDialog.tsx
apps/admin-web/src/components/ManagedDialog.tsx
apps/admin-web/src/components/QueryErrorPanel.tsx
apps/admin-web/src/components/README.md
apps/admin-web/src/components/StatePanel.tsx
apps/admin-web/src/components/SupportCaseSelect.tsx
apps/admin-web/src/components/TechnicalDetails.tsx
apps/admin-web/src/components/UserSelect.tsx
apps/admin-web/src/components/adminErrors.ts
apps/admin-web/src/components/adminPresentation.ts
apps/admin-web/src/components/dialogFocus.ts
apps/admin-web/src/features/ai/AiOperationsPage.test.tsx
apps/admin-web/src/features/ai/AiOperationsPage.tsx
apps/admin-web/src/features/ai/AiRunDetailPage.tsx
apps/admin-web/src/features/ai/ConfigurationPage.tsx
apps/admin-web/src/features/ai/aiPresentation.ts
apps/admin-web/src/features/audit/AuditLogListPage.tsx
apps/admin-web/src/features/auth/ProtectedRoute.tsx
apps/admin-web/src/features/dashboard/DashboardPage.tsx
apps/admin-web/src/features/data-correction/CorrectionComparison.test.tsx
apps/admin-web/src/features/data-correction/CorrectionComparison.tsx
apps/admin-web/src/features/data-correction/CorrectionGrantSelect.tsx
apps/admin-web/src/features/data-correction/DataCorrectionEditorPage.test.tsx
apps/admin-web/src/features/data-correction/DataCorrectionEditorPage.tsx
apps/admin-web/src/features/data-correction/DataCorrectionListPage.tsx
apps/admin-web/src/features/data-correction/correctionComparison.test.ts
apps/admin-web/src/features/data-correction/correctionComparison.ts
apps/admin-web/src/features/exercise/ExerciseCatalog.test.tsx
apps/admin-web/src/features/exercise/ExerciseDetailPage.test.tsx
apps/admin-web/src/features/exercise/ExerciseDetailPage.tsx
apps/admin-web/src/features/exercise/ExerciseDraftForm.test.tsx
apps/admin-web/src/features/exercise/ExerciseDraftForm.tsx
apps/admin-web/src/features/exercise/ExerciseDraftPages.tsx
apps/admin-web/src/features/exercise/ExerciseListPage.tsx
apps/admin-web/src/features/exercise/ExerciseMediaPanel.test.tsx
apps/admin-web/src/features/exercise/ExerciseMediaPanel.tsx
apps/admin-web/src/features/exercise/exerciseImageValidation.ts
apps/admin-web/src/features/exercise/exercisePresentation.ts
apps/admin-web/src/features/knowledge/KnowledgeDetailPage.tsx
apps/admin-web/src/features/knowledge/KnowledgeImportPanel.tsx
apps/admin-web/src/features/knowledge/KnowledgeListPage.tsx
apps/admin-web/src/features/knowledge/KnowledgePages.test.tsx
apps/admin-web/src/features/knowledge/KnowledgeReconciliation.test.tsx
apps/admin-web/src/features/moderation/ModerationCaseDetailPage.test.tsx
apps/admin-web/src/features/moderation/ModerationCaseDetailPage.tsx
apps/admin-web/src/features/moderation/ModerationCaseListPage.tsx
apps/admin-web/src/features/moderation/ModerationControls.test.tsx
apps/admin-web/src/features/nutrition/NutritionCatalogPage.test.tsx
apps/admin-web/src/features/nutrition/NutritionCatalogPage.tsx
apps/admin-web/src/features/nutrition/foodSourcePresentation.test.ts
apps/admin-web/src/features/nutrition/foodSourcePresentation.ts
apps/admin-web/src/features/operations/OperationsPage.tsx
apps/admin-web/src/features/operations/operationsPresentation.test.ts
apps/admin-web/src/features/operations/operationsPresentation.ts
apps/admin-web/src/features/privileged-access/PrivilegedAccessBanner.tsx
apps/admin-web/src/features/privileged-access/PrivilegedAccessPage.tsx
apps/admin-web/src/features/support/SupportCaseDetailPage.tsx
apps/admin-web/src/features/support/SupportCaseListPage.tsx
apps/admin-web/src/features/support/SupportModerationAuditPages.test.tsx
apps/admin-web/src/features/trainer-applications/TrainerApplicationDetailPage.tsx
apps/admin-web/src/features/trainer-applications/TrainerApplicationListPage.tsx
apps/admin-web/src/features/trainer-applications/TrainerApplicationPages.test.tsx
apps/admin-web/src/features/trainer-applications/TrainerApplicationResilience.test.tsx
apps/admin-web/src/features/trainer-applications/TrainerDocumentPreview.test.tsx
apps/admin-web/src/features/trainer-applications/TrainerDocumentPreview.tsx
apps/admin-web/src/features/users/UserDetailPage.tsx
apps/admin-web/src/features/users/UserListPage.tsx
apps/admin-web/src/features/users/UserPages.test.tsx
apps/admin-web/src/index.css
apps/admin-web/src/services/apiClient.ts
apps/admin-web/src/services/exerciseApi.ts
apps/admin-web/src/services/nutritionCatalogApi.ts
apps/admin-web/src/services/operationsApi.ts
apps/admin-web/src/services/supportModerationAuditApi.ts
apps/admin-web/src/services/trainerApplicationApi.ts
apps/admin-web/src/types/exercise.ts
apps/admin-web/src/types/supportModerationAudit.ts
apps/admin-web/src/types/trainerApplication.ts
contracts/openapi/openapi.yaml
docs/06-ui-ux/component-specifications.md
docs/admin-ux-progress.md
services/backend/src/main/java/com/fitnesscoaching/platform/common/operations/OperationalRecord.java
services/backend/src/main/java/com/fitnesscoaching/platform/common/storage/BinaryMediaStorage.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/administration/privileged/adapter/in/web/AdminPrivilegedAccessController.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/content/adapter/out/persistence/JdbcKnowledgeOperationsQuery.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/adapter/in/web/AdminExerciseMediaController.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/adapter/in/web/dto/AdminExercisePageResponse.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/adapter/out/persistence/JdbcAdminExerciseRepository.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/adapter/out/persistence/JdbcExerciseMediaRepository.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/application/port/out/ExerciseMediaRepository.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/application/service/AdminExerciseMediaService.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/application/service/ExerciseImageValidation.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/domain/AdminExerciseMedia.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/exercise/domain/AdminExerciseSummary.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/media/adapter/out/persistence/JdbcCatalogMediaStore.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/media/application/port/in/CatalogMediaStore.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/nutrition/NutritionCatalogProvenance.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/nutrition/NutritionCatalogService.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/support/correction/adapter/in/web/dto/DataCorrectionResponse.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/support/correction/adapter/out/persistence/DataCorrectionPersistenceAdapter.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/support/correction/application/model/DataCorrectionModel.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/support/correction/application/service/DataCorrectionService.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/AdminTrainerApplicationController.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/dto/AdminTrainerApplicationHistoryResponse.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/dto/AdminTrainerApplicationResponse.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/out/persistence/TrainerApplicationPersistenceAdapter.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/port/in/GetAdminTrainerApplicationDetailUseCase.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/port/out/TrainerApplicationPort.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/service/AdminTrainerVerificationService.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/service/TrainerDocumentStorageService.java
services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/domain/TrainerApplicationHistory.java
services/backend/src/test/java/com/fitnesscoaching/platform/AdminExerciseCatalogIntegrationTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/AdminOperationsIntegrationTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/AdminSupportModerationAuditIntegrationTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/AdminTrainerApplicationIntegrationTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/modules/exercise/application/service/ExerciseImageValidationTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/modules/nutrition/NutritionCatalogProvenanceTest.java
services/backend/src/test/java/com/fitnesscoaching/platform/modules/trainer/application/service/AdminTrainerVerificationServiceUnitTest.java
```

</details>

#### Gap còn mở và hướng dẫn owner kiểm

1. **Runtime mới / storage E2E là blocker:** cần môi trường local được phép chạy source mới cùng prerequisite hiện có. Chưa kiểm Browser upload→lưu→reload→thay/gỡ trên S3/Clam thật; correction grant/preview/apply mới; HLVhistoryDTO và job subject/link mới. Các phần này chỉ source + tự động PASS; không được đổi thành E2EPASS.
2. UI command matrix chưa đủ: food revision/publish/retire, knowledge import/review/publish/archive, mọi role/sanction/support/moderation/grant/revoke; lỗi mạng/403 riêng từng subresource và mọi keyboard/screenreader/contrast. Tự động hiện có phủ quyền/validation/concurrency/idempotency; không thay kiểm UI còn thiếu. Nghiệm thu native/ảnh Mobile NOTRUN.
3. Measurement correction chưa có selector theo grant do không có authorizedquery dùng lại; audit target/actor filter vẫn là tham chiếu kỹ thuật. Không tải rộng private data để tự giải mã ID. Tên thiếu/modelmode không rõ/lịch sử chưaliênkết giữ là unknown; các note lịch sử backend cũ giữ nguyên văn, không rewrite audit hoặc dịch tùy tiện dữ liệu người dùng.
4. Full217 đạt trước chỉnh cuối exercise wrappers/taxonomy/copy404;39test ảnh hưởng đạt sau. Cảnh báo chunk592.93kB và act/jsdom vẫn được ghi. Workingtree chưacommit/push nên **CI remote chưa chạy cho thay đổi này**.

Owner kiểm ngắn tại `http://127.0.0.1:5174/login` bằng tài khoản Admin test:

1. Bài tập → tìm/lọc/phân trang → Tạo/Hủy, mở draft/sửa, kiểm chỉ1vùng cuộn khi thu hẹp. Panel ảnh trên backend cũ hiện lỗi404 là blocker đã biết; không coi đó là không có ảnh.
2. Thực phẩm → mở bản ghi SYNTHETIC → nhãn nguồn kiểm thử, mở Thông tin nguồn → xem savednutrient0g khác thiếu. Chỉ gửi revision/công bố trên fixturelocal riêng khi chủ động QA.
3. Hiệu chỉnh → Xem trước/sau lịch sử: tên đổi/phonegiữ; Tab/Escape → focus về nút. Tạo hiệu chỉnh mới đang bị chặn activegrantAPI trên backend cũ.
4. Hạ tầng →4tab và lọc đang xử lý để xem empty thật; AI → chi tiết xemmetrics/citations/metadata, không chạyAI. Tri thức/hỗ trợ/kiểmduyệt/audit/quyền/cấu hình → xemchi tiết, mở/hủyform.
5. Người dùng tìm QA UX1, mởA thấy0năm; Hồ sơHLV lọcPENDING → profileđúngtên, mở/hủytừchối. DùngAdmin11 thử `/configuration` → denied. Kiểm390px/drawer/Escape. Không thay dữ liệu owner để demo.

Các mục dưới là **lịch sử đợt1/baseline**, gồm nhãn “chưa giao/dừngđợt1” tại thời điểm cũ; không thay thế checklist A–D hiện tại phía trên.

## Đợt 1 — phạm vi và inventory chi tiết

Baseline 04/12/2026: HEAD `6a9e36187296de36311a6ce448c42e3ca5d03338`; chỉ có checklist chưa được theo dõi. Snapshot checklist lưu ngoài Git trong `../../qa-reports/20261204-admin-ux-batch1-20261204/checklist-before.md`. Đọc AGENTS → core → UI → Admin web/governance → testing cùng flows/screens/component/state/accessibility. Giữ font hệ thống và tokens GymStar theo chỉ dẫn owner; không áp font cũ từ skill.

Source inventory: router, toàn bộ page/form/dialog, shell. Không có tab Admin độc lập ngoài các section/filter trong bảng. Các mục chưa giao chỉ kiểm kê, không tự bắt đầu đợt mới. `surface-inventory.txt` trong evidence lưu vị trí source.

| Route ID | Tab / section / form / modal | Finding hoặc nhóm theo dõi | Đợt |
|---|---|---|---|
| R01 | Email/mật khẩu; lỗi; bootstrap/refresh/session expired; logout shell | G-Auth: state/quyền/focus, chưa kết luận lỗi | Chưa giao |
| R02 | KPI; hàng đợi user/HLV/support/moderation/AI; partial/denied widgets | G-Dashboard: count/source/missing | Chưa giao; hồi quy chung |
| R03 | Search tên/email/điện thoại; status/role; reset; phân trang; mở user | B1-01: raw enum, min-width1080, thiếu contact dùng dấu gạch | 1 |
| R04 | Tài khoản; vai trò/quyền; hồ sơ học viên; hồ sơ HLV; status history | B1-02: UUID ở đầu, raw enum, 0 thành thiếu, min320 tràn hẹp, cuộn quyền riêng | 1 |
| R04 | 6 dialog suspend/restore/disable/force logout/assign role/revoke role; reason + step-up | B1-03: nhãn/focus/error/busy; giữ self/last-admin guard | 1 |
| R05 | Status filter; danh tính/tham chiếu/ngày/lý do; pagination | B1-04: enum kèm mã, ID trong danh tính, ALL bị mô tả như có filter | 1 |
| R06 | Danh tính; trạng thái; applicant note; review notes; rejection reason | B1-05: ID subtitle, thiếu CSS chi tiết cân đối | 1 |
| R06 | Chứng chỉ tên/issuer/số hiệu/ngày/status; tài liệu tên/type/size/scan/view/download | B1-06: query lỗi thành rỗng, null expiry thành vô thời hạn, UUID fallback, nested scroll | 1 |
| R06 | Approve/reject dialog: notes/reason/busy/error/conflict; lịch sử | B1-07: error ngoài modal, stale decision, success copy suy diễn coaching authority | 1 |
| R07 | Search; muscle/equipment/difficulty/status; table/page | G-Catalog: mật độ/nhãn/thiếu dữ liệu | Chưa giao |
| R08/R09 | Tên/alias/description/instruction; metadata; biến thể/canonical; submit/reset; dirty-leave/version conflict | G-Catalog: form/validation/version | Chưa giao |
| R10 | Detail/usage; activate/archive/replacement dialogs; reason/version; edit link | G-Catalog: tên và technical data | Chưa giao; hồi quy dialog |
| R11 | Search/select food; draft/revision; nutrient/portion; publish/retire/edit published native confirm | G-Nutrition: null/0, revision/provenance, confirm | Chưa giao |
| R12 | List/status/page; import bundle/title/source/version/license/notes | G-Knowledge: provenance/readiness/error/permission | Chưa giao |
| R13 | Source/version history; review/publish/archive reason/step-up; committed/readback pending | G-Knowledge; bảo toàn ADM216-01 | Chưa giao; hồi quy dialog |
| R14/R15 | AI status/type/feature/page; model/prompt/token/latency/validation/citations | G-AI: nhãn/technical/missing, chỉ đọc | Chưa giao |
| R16/R17 | Search/filter support; create requester/title/body/priority; detail/status/resolution/note; assign Admin; history/correction link | B1-08: chọn người bắt UUID; còn lại G-Cases | 1 chỉ caller user picker |
| R18/R19 | Filter status/priority; create USER/reason/priority; detail/resolution/history; sanction/reason/step-up/status | B1-08: chọn người bắt UUID; G-Cases; giữ ADM216-02/03 | 1 chỉ caller user picker |
| R20 | Status/page; request target/purpose/scope/reason/case/duration/step-up; revoke native prompt; banner | B1-08; G-Access: scope/expiry/technical | 1 chỉ caller user picker |
| R21/R22 | Filter; before/after/validation/audit modal; editor case/grant/type/target; profile/measurement; preview/step-up/apply | B1-08 USER_PROFILE; G-Correction case/grant/measurement pickers | 1 chỉ caller user picker |
| R23 | Audit target/action/actor/time/page; immutable before/after/metadata JSON modal | G-Audit: identity/technical/read-only | Chưa giao |
| R24–R28 | Redirect jobs; health/jobs/deliveries/media query/table/state/page | G-Operations: nguồn/unknown/labels; không control giả | Chưa giao |
| R29 | F01 state; toggle dialog reason/password/expected state/busy/error/conflict | G-Config: authority/audit/AI control | Chưa giao; hồi quy dialog |
| R30 | 404/invalid operations route; return link | G-Auth navigation | Chưa giao |
| S01 | Shell/header/drawer/nav/account/denied; StatePanel; ManagedDialog; ConfirmationDialog; AdminActionDialog; table-scroll; formatters | B1-09: state padding48, nested scroll, focus recovery | 1 |

Nhóm theo dõi các đợt sau: G-Auth/Dashboard; G-Catalog/Nutrition; G-Knowledge/AI/Config; G-Cases/Access/Correction/Audit; G-Operations. Đây là nhóm cần khảo sát, không khẳng định lỗi chưa quan sát và không tự gán thứ tự đợt 2. Giữ mã nghiệp vụ caseNumber/credentialNumber. Không thay lifecycle/permission/version/provenance để cải thiện hiển thị.

Trạng thái đợt 1: **Đã triển khai; tự động PASS; UI MỘT PHẦN**. Phần lịch sử DTO mới chưa kiểm Browser vì bị chặn khởi động runtime riêng. Không đánh dấu nghiệm thu toàn bộ. Dừng ở đợt 1, không mở đợt tiếp theo.

## Đợt 1 — kết quả thực tế, 04/12/2026

### Source và giới hạn thực hiện

- Branch `codex/gymstar-admin-redesign-20261203`, HEAD vẫn `6a9e36187296de36311a6ce448c42e3ca5d03338`; thay đổi chỉ trong working tree. Trước đợt chỉ có checklist chưa được Git theo dõi; đã giữ log lịch sử và snapshot checklist trước sửa.
- Không stage/commit/push/deploy/merge, không đổi branch hoặc reset. Không sửa Word. Không thay enum/endpoint/lifecycle hiện hữu; DTO chi tiết HLV bổ sung trường lịch sử tùy chọn, tương thích máy chủ cũ chưa trả trường này.
- Nền tảng: formatter tiếng Việt, ngày/nullable number/file size; trạng thái quét có nhãn riêng theo ngữ cảnh. UUID/mã API vào disclosure có copy; giữ số hiệu chứng chỉ và mã nghiệp vụ. Error/403/404/409 khác empty; null expiry không bị gọi là vô thời hạn; 0 vẫn là 0.
- Người dùng: tên/liên hệ theo DTO có quyền, vai trò/trạng thái tiếng Việt, hồ sơ và lịch sử rõ hơn, grid hẹp không tràn. Bộ chọn người dùng tìm tên/email/điện thoại, debounce/phân trang/chọn rõ ràng; chỉ gửi ID đã chọn cho lệnh cũ. Dùng lại ở support, phân công Admin, moderation, privileged access và USER_PROFILE correction; không thiết kế lại nghiệp vụ các nhóm đó.
- HLV: danh tính ở đầu; trạng thái/ghi chú/chứng chỉ/tài liệu/lịch sử tách nhóm. Xem PDF/ảnh bằng blob từ endpoint được xác thực/audit, kiểm MIME allowlist; không embed HTML/SVG, không dùng URL công khai. Đóng/đổi trang hủy request và thu hồi blob URL; focus về nút mở.
- Xét duyệt: giữ nguyên `TRAINER_VERIFY`, điều kiện server, audit và guard cạnh tranh. Lỗi nằm trong dialog; reason không mất khi retry; khóa lệnh bằng ref và busy; 409 đóng dialog, đọc lại dữ liệu và không cho quyết định tiếp trên bản cũ. Không suy luận coaching authority chỉ từ kết quả phê duyệt.
- Backend lịch sử: đọc `trainer_application_status_history` sau kiểm quyền và tồn tại; một query lịch sử, một batch User directory cho tên các actor, không N+1 và không thêm contact/private-domain data. Không sửa/xóa lịch sử. Actor null được ghi là thiếu thông tin, không bịa là Hệ thống.

### Kiểm tra tự động

Các lượt lặp không cộng dồn số test. Lượt cuối là 207 Admin + 91 backend; không test bị skip.

| Kiểm tra | Lệnh / phạm vi | Kết quả cuối | Evidence |
|---|---|---|---|
| Lint Admin | `npm run lint:admin` | PASS, không warning ở lượt cuối | `lint-final.log` |
| Typecheck Admin | `npm run typecheck --workspace apps/admin-web`; build cũng chạy `tsc -b` | PASS | `typecheck-final.log`, `build-final.log` |
| Build Admin | `npm run build:admin` | PASS; Vite có cảnh báo chunk JS 566.20 kB > 500 kB, không mở tối ưu bundle sang đợt khác | `build-final.log` |
| Test Admin | `npm test --workspace apps/admin-web -- --maxWorkers=1 --reporter=dot` | **30 suite / 207 PASS**, 0 skip | `admin-handoff.log` |
| Backend | JDK21; `./mvnw.cmd -B '-DargLine=-Xmx384m -XX:+UseSerialGC' '-Dtest=AdminTrainerApplicationIntegrationTest,AdminTrainerApplicationControllerUnitTest,AdminTrainerVerificationServiceUnitTest,TrainerApplicationIntegrationTest' test` | **91 PASS**, 0 failure/error/skip, PostgreSQL Testcontainers | `backend-final.log` |
| OpenAPI | `node ../devb-gymstar-v310-integration/node_modules/@redocly/cli/bin/cli.js lint contracts/openapi/openapi.yaml` | PASS; chỉ dùng CLI sẵn có, không copy source integration | `openapi.log` |
| Tài liệu UX | `npm run validate:ux-docs` | PASS, 18 tệp bắt buộc | `ux-docs-handoff.log` |
| Whitespace / inventory / link ảnh | `git diff --check`; kiểm checklist UTF-8, đủ 31 route/shell ID và link evidence tồn tại | PASS | `handoff-validation.json` |

Test Admin có thông báo React `act` ở bài ExerciseDraft và jsdom không điều hướng document thật. Đây không phải SKIP; ca tải file đã được đối chiếu bằng file Browser tải xuống. Không dùng các thông báo này để thay bằng chứng UI.

### Kiểm UI — runtime và actor

- Browser Chrome, frontend `http://127.0.0.1:5174`, Vite HMR đọc source working tree. Backend **đang có sẵn** `18785`, DB clone `gymstar_followup_candidate_20261202`. Actor UI `85625c0c-9f4c-49be-bcf6-05712c8ad4a7` (Admin test 11 quyền); reviewer cạnh tranh `a43849ca-e0f1-4cb9-93a1-3621da29ab7c` có `TRAINER_VERIFY`.
- Runtime backend cũ giữ các prerequisite app/chat và **chưa chứa DTO lịch sử mới**. Vì vậy Browser + backend mới không được gọi là exact-source E2E. Backend mới được kiểm riêng bằng 91 test.
- Chuẩn bị artifact overlay 8 class vào một tệp mới, không ghi đè JAR đang chạy; hash/provenance trong `runtime-overlay.json`. Thao tác khởi động backend `18786` và frontend `5175` riêng bị kiểm duyệt tự động từ chối với lý do chung `blocked by policy`; không thử cách khác để vượt chặn. Không có runtime mới được chạy.
- Các kích thước là CSS `innerWidth` thực. Với 360/390/430/1440, `clientWidth` và `scrollWidth` lần lượt 345/375/415/1425 (scrollbar 15px); không tràn ngang toàn trang. Hai card desktop 1440 cùng rộng 542.5px. Font computed UI: `Segoe UI, Arial, sans-serif`; không thay font PDF xuất báo cáo.

| Route / ca | Cách kiểm và kết quả thực tế | Trạng thái | Ảnh |
|---|---|---|---|
| R03 danh sách/tìm kiếm | Tìm HLV theo tên, mở đúng tài khoản; không yêu cầu UUID; tìm không khớp và xóa bộ lọc | UI PASS | `user-search.jpg`, `user-empty-390-final.jpg` |
| R04 chi tiết | Danh tính/liên hệ, missing phone, chưa có hồ sơ; fixture mới có **0 năm** vẫn hiển thị 0; mở/hủy dialog suspend, textarea/password full width, Escape trả focus | UI PASS, không gửi sanction/role/logout-all | `user-detail-360.jpg`; số 0/focus có trong `ui-checks.json` |
| R05/R06 HLV | Lọc PENDING, danh tính, ngày, ghi chú, chứng chỉ tên/issuer/số hiệu; ngày cấp/hết hạn thiếu không suy diễn | UI PASS | `trainer-detail-390.jpg`, `trainer-final-1440.jpg` |
| R06 tài liệu | PDF synthetic hợp lệ được upload qua kiểm type/scan/storage của server; mở trình xem PDF thật | UI PASS | `pdf-preview.jpg` |
| R06 tải tài liệu | Bấm Tải xuống; tool chờ download bị timeout/reset, sau đó xác nhận file Downloads 626 bytes có SHA-256 khớp byte với file đã upload | UI + file PASS | `preservation-final.json` |
| R06 lỗi tài liệu | Chặn riêng request documents bằng CDP để mô phỏng lỗi mạng; lỗi không thành empty; bỏ chặn và Thử lại tải thành công | UI PASS — lỗi mạng mô phỏng, không giả 403 | `document-error.jpg` |
| R06 duyệt | UI phê duyệt fixture UX1 A; readback VERIFIED, không còn nút quyết định; đúng 1 terminal history + 1 decision audit | UI PASS | `trainer-approved.jpg` |
| R06 xung đột | UI mở dialog trên B PENDING; Admin khác từ chối qua API; UI gửi bản cũ nhận 409, readback REJECTED, không cho duyệt lại | UI PASS — xung đột server thật | `trainer-conflict.jpg` |
| R06 từ chối/retry | B nộp lại bằng API có kiểm quyền; UI từ chối: reason rỗng khóa nút; mô phỏng lỗi POST, giữ reason; bỏ chặn và retry thành công, đúng 1 audit/history | UI PASS | `reject-error-fixed-430.jpg`, `trainer-rejected-360.jpg` |
| S01 copy mã | Mở Thông tin kỹ thuật, copy mã hồ sơ, so clipboard đúng UUID và có thông báo | UI PASS | `ui-checks.json` |
| S01 thiếu quyền | Admin11 mở configuration: không hiện dữ liệu, có Về trang tổng quan và Đăng xuất; link quay lại hoạt động | UI PASS đại diện guard/state | `permission-denied-final-390.jpg` |
| S01/R07 bảng | Bài tập ở 390px: một vùng cuộn hữu hiệu; mã nghiệp vụ không vỡ từng ký tự; trang không tràn | UI PASS đại diện CSS/formatter | `exercise-regression-fixed-390.jpg` |
| S01/R16 modal/picker | 10 kết quả/44 matches, phân trang từ server; modal ở 390 cao 812/844, nội dung 1926px cuộn bên trong, top16/bottom828; chọn B → focus Chọn lại, chọn lại → focus search, Escape trả về opener | UI PASS đại diện ManagedDialog/UserSelect | `user-picker-selected-390.jpg`, `ui-checks.json` |
| R06 lịch sử DTO mới | Testcontainers kiểm 2 bản ghi, thứ tự, actor thật/actor null, reason và quyền; Browser runtime cũ chỉ hiện thông báo chưa có dữ liệu lịch sử | TỰ ĐỘNG PASS / Browser BỊ CHẶN | `backend-final.log`, `trainer-final-1440.jpg` |
| Các caller picker khác và dialog khác | Full tests hiện có + test mới; chưa thao tác UI từng form trên mọi viewport/quyền | TỰ ĐỘNG PASS / UI CHƯA KIỂM toàn bộ | `admin-handoff.log` |

### Self-review và lỗi sửa trước bàn giao

- B1-10: sandbox rỗng chặn native PDF viewer của Chrome. Chỉ PDF blob có MIME trong allowlist đi vào trình xem native; giữ xác thực, validation/quét, private storage và audit. HTML/SVG không embed. Kiểm lại PDF thật thành công.
- B1-11: focus rơi ra body khi chọn người; bổ sung focus về Chọn lại/search; test và thao tác UI đều PASS.
- B1-12: CSS label/textarea của dialog bị inline; sửa shared style, kiểm lại desktop/hẹp 360/430; reason còn nguyên khi HMR/retry.
- B1-13: `overflow-wrap:anywhere` toàn bộ td làm mã bài tập vỡ từng ký tự. Thu hẹp vào cột danh tính/tên tệp; kiểm lại mã nghiệp vụ và scroll.
- B1-17: response quyết định về sau unmount/logout có thể tạo lại cache vừa xóa. Thêm guard vòng đời cho callback, giữ lệnh server và audit; test RED trước sửa, không cache lại dữ liệu sau unmount.
- B1-16: focus phải bỏ qua control bị khóa qua fieldset và phần copy trong details đóng. Dùng chung dialogFocusables cho ba loại dialog; summary vẫn có focus, không có control hợp lệ thì giữ focus tại dialog. Ca fieldset có RED trước sửa; hồi quy focus PASS.
- B1-15: mở lại form có ID đã chọn nhưng mất tên trong state cục bộ. Bổ sung cache identity và tối đa một query có quyền cho lựa chọn hiện hữu; không query từng hàng kết quả. Test RED trước sửa và UI mở lại form xác nhận đúng tên; ảnh picker-reopened-identity.jpg.
- B1-14: kết quả tìm cũ còn chọn được trong lúc gõ tên khác. Có test RED trước sửa; ẩn kết quả tới khi query khớp input, lỗi không giữ hàng cũ. Lượt cuối 207 test PASS.
- Có test RED cho lịch sử chưa có trong DTO và focus preview; logs giữ nguyên trong evidence, không ghi đè thành PASS. Các lượt lỗi nhãn/ô UUID cũ đã được cập nhật theo hành vi tìm/chọn mới và kiểm lại cả suite.

### Dữ liệu test, bảo toàn và cleanup

- Chỉ tạo **2 tài khoản QA UX1**, **2 chứng chỉ test**, 2 tài liệu đã quét, 3 hồ sơ (B có một lần nộp lại) trên clone local. Tên/ghi chú/tài liệu ghi rõ synthetic, không giả hồ sơ nghề nghiệp thật. Chứng chỉ được seed riêng cho fixture vì chưa có API tạo chứng chỉ; submit/upload/decision vẫn qua validation/guard thật. Không đổi tên/xóa fixture QA cũ.
- A `eefc0221-b90c-4d9a-acc2-2e76f45c4b66`: VERIFIED. B `4ac32527-8f0b-4100-bbbc-3847975fdf42`: REJECTED do reviewer khác. B nộp lại `9516de4b-72e0-42b1-b88b-2867fb4f0a18`: REJECTED sau UI retry. **Mỗi hồ sơ đúng 1 terminal history và 1 decision audit**, kể cả ca 409/retry.
- Owner bảo vệ `77d191fe-32bd-520e-90f8-bd1b16620900` trước/sau: 17 workout logs, 58 measurements, 108 food items, 15 planned workouts, 60 planned meals, 2 periods, 0 trainer profile, 0 intake. Không thay đổi. Không business write vào QA DB/production, không gọi AI trả phí.
- File tải xuống: `qa-ux1-synthetic.pdf`, 626 bytes, SHA-256 `d2fdd2f3e0b1f7180bd39c1e3bae2857f662cc36bde350bc77216dd70fc031c2`.
- Đã logout riêng các phiên setup/reviewer và phiên Browser cuối (HTTP204); bỏ mọi fault pattern, reset viewport và đóng tab cuối. Phiên Browser trước khi tool timeout/reset: không xác nhận được logout, claim tab báo không tìm thấy; không force-logout toàn tài khoản để dọn.
- Giữ các backend/frontend đang có; không sửa schema hoặc hạ Flyway, không tắt guard để chạy UI. `runtime-final.json`, `preservation-final.json`, `changed-files.json` và `source-manifest.json` ghi provenance cuối.

### Phần còn thiếu và cách owner kiểm

1. **Chưa kiểm Browser với backend DTO lịch sử mới** do lệnh tạo runtime riêng bị chặn. Cần runtime local được phép chứa source mới, rồi kiểm lịch sử/actor/reason và quyền trực tiếp. Không lấy 91 test hoặc UI fallback trên backend cũ làm bằng chứng E2E cho phần này.
2. Chưa UI toàn bộ tổ hợp quyền/trạng thái của từng caller dùng chung. 403 riêng của documents/certificates đã kiểm tự động; UI lỗi query dùng lỗi mạng mô phỏng. First-use empty được kiểm tự động; local có dữ liệu nên không giả máy chủ rỗng để chụp ảnh.
3. Các nhóm G-* ngoài đợt 1 vẫn CHƯA GIAO, không tính là đã cải thiện chỉ vì hồi quy chung PASS. CI remote chưa chạy cho working tree chưa commit/push.

Owner kiểm ngắn: mở `http://127.0.0.1:5174/login` bằng tài khoản Admin test → Người dùng, tìm `QA UX1`, xem chi tiết/0 năm/Thông tin kỹ thuật và copy → Hồ sơ HLV, lọc Đã phê duyệt hoặc Đã từ chối để xem A/B, mở PDF/tải → thu hẹp cửa sổ để kiểm layout. Muốn xem form xét duyệt, mở hồ sơ PENDING rồi Hủy; chỉ gửi quyết định trên fixture test riêng. Lịch sử mới chưa có trên backend hiện tại như đã nêu.

Evidence gốc của đợt: [thư mục evidence](../../qa-reports/20261204-admin-ux-batch1-20261204/). Ảnh chính: [desktop](../../qa-reports/20261204-admin-ux-batch1-20261204/trainer-final-1440.jpg), [PDF](../../qa-reports/20261204-admin-ux-batch1-20261204/pdf-preview.jpg), [retry 430px](../../qa-reports/20261204-admin-ux-batch1-20261204/reject-error-fixed-430.jpg), [xung đột](../../qa-reports/20261204-admin-ux-batch1-20261204/trainer-conflict.jpg), [picker 390px](../../qa-reports/20261204-admin-ux-batch1-20261204/user-picker-selected-390.jpg).

**Dừng sau đợt 1. Không tự bắt đầu đợt tiếp theo.**

## Phạm vi hiện tại

- Ngày khởi tạo: **04/12/2026**, múi giờ Asia/Bangkok.
- Worktree: `C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\gymstar-admin-redesign-20261203`.
- Branch đã đọc: `codex/gymstar-admin-redesign-20261203`.
- HEAD đã đọc: `6a9e36187296de36311a6ce448c42e3ca5d03338`.
- Trước khi lập hồ sơ: working tree sạch.
- **Đang thực hiện đợt 1:** nền tảng dùng chung, Người dùng và hồ sơ HLV. Nhóm khác chỉ điều chỉnh caller của component chung; không triển khai đợt tiếp theo.
- Nguồn inventory: `apps/admin-web/src/App.tsx`, component/form/modal thực tế và `docs/06-ui-ux/admin/admin-inventory-20261203.md`. Đã đối chiếu source, chưa thao tác UI trong lượt khởi tạo này.

## Nguyên tắc áp dụng cho mọi đợt

- [ ] Đọc lại `AGENTS.md`, skill/hướng dẫn liên quan; ghi branch, HEAD và thay đổi có sẵn trước khi sửa.
- [ ] Chỉ sửa phạm vi đợt owner giao. Giữ công việc người dùng; không reset về snapshot báo cáo cũ.
- [ ] Không tự stage/commit/push/deploy; chỉ kiểm local/test và bảo toàn runtime đang dùng. Ủy quyền Git trước không áp dụng mặc định cho các đợt mới.
- [ ] Không sửa bản Word báo cáo; không đổi tên/xóa hàng loạt dữ liệu QA.
- [ ] Giữ nhận diện GymStar hiện tại. Không thay font/palette/layout ngoài phạm vi đợt.
- [ ] Ưu tiên tên và thông tin nghiệp vụ có thật. Giữ mã nghiệp vụ hữu ích; mã nội bộ đưa vào vùng “Thông tin kỹ thuật” có sao chép khi cần. Không bịa tên, dữ liệu, nguồn hoặc trạng thái.
- [ ] Bảo toàn permission, step-up, audit, version/revision, lịch sử, provenance và kiểm soát AI. UI không thay quyền quyết định nghiệp vụ.
- [ ] Chỉ dùng local/test. Không sửa production, gọi AI trả phí hoặc tắt security để kiểm tra.
- [ ] Chạy kiểm tra phù hợp; không tạo test chỉ lặp implementation, không tính SKIP là PASS.
- [ ] Ghi source/runtime/actor, lệnh, kết quả và ảnh đúng layer. Build được không đồng nghĩa nghiệm thu UX.
- [ ] Cuối đợt báo đã sửa, cách kiểm/kết quả thật, phần chưa kiểm, hướng dẫn owner kiểm ngắn gọn; dừng sau đợt đó.

Đây là checklist lặp lại cho từng đợt; các ô trên không tự được đánh dấu bởi bằng chứng của đợt trước.

## Cách ghi trạng thái

| Trạng thái | Ý nghĩa |
|---|---|
| CHƯA GIAO | Chưa có phạm vi owner giao; không tự triển khai |
| CHƯA KIỂM | Chưa thực hiện kiểm tra ở layer/HEAD đang ghi |
| TỰ ĐỘNG PASS / FAIL | Có lệnh, kết quả và HEAD tương ứng; không suy ra UI PASS |
| SKIP | Test bị bỏ qua; ghi riêng, không tính PASS |
| UI PASS / FAIL / MỘT PHẦN | Đã thao tác thật trên UI; ghi route/state, runtime, actor và ảnh |
| BỊ CHẶN | Có blocker cụ thể; ghi khả năng chưa chạy và phần vẫn tiếp tục được |
| XONG ĐỢT | Phạm vi đã giao được xử lý, kiểm theo tiêu chí và bàn giao rõ; không chỉ dựa vào build |

`U0` trong inventory nghĩa là **chưa có kết luận UX cho bề mặt đó trong quy trình mới**; không có nghĩa là không có lỗi. `H1` là bằng chứng ADM216 lịch sử ở mục riêng bên dưới. Cột kiểm tra sau đây là trạng thái của quy trình mới, không xóa bằng chứng cũ.

## Inventory route và bề mặt quan trọng

| ID | Route / bề mặt | Màn con, form, modal hoặc state cần theo dõi | Vấn đề | Đợt | Tự động / UI trong đợt mới |
|---|---|---|---|---|---|
| R01 | `/login` | Đăng nhập, lỗi xác thực, bootstrap/refresh/logout | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R02 | `/` | Tổng quan, hàng đợi, partial/error, quyền từng widget | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R03 | `/users` | Danh sách, tìm/lọc/phân trang, mở người dùng | B1-01: đã sửa nhãn/danh tính/empty và mật độ bảng | 1 | TỰ ĐỘNG PASS / UI PASS danh sách, search, empty |
| R04 | `/users/:userId` | Hồ sơ/lịch sử; dialog tạm đình chỉ, khôi phục, vô hiệu hóa, force logout, gán/gỡ vai trò; reason/step-up | B1-02/03: đã sửa hiển thị/0/technical/grid/dialog | 1 | TỰ ĐỘNG PASS / UI MỘT PHẦN: xem, mở-hủy dialog; không gửi sanction |
| R05 | `/trainer-applications` | Hàng đợi/lọc/phân trang hồ sơ HLV | B1-04: đã sửa danh tính/enum/filter copy | 1 | TỰ ĐỘNG PASS / UI PASS danh sách/lọc |
| R06 | `/trainer-applications/:applicationId` | Hồ sơ/chứng chỉ; mở tài liệu được phép; dialog chấp thuận/từ chối, lý do/lịch sử | B1-05/06/07: đã sửa layout/docs/decision; history DTO mới | 1 | TỰ ĐỘNG PASS / UI MỘT PHẦN: history mới BỊ CHẶN |
| R07 | `/exercises` | Danh mục, tìm/lọc/phân trang, mở bài tập | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R08 | `/exercises/new` | Form tạo bài/biến thể; validation; xác nhận rời form chưa lưu | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R09 | `/exercises/:exerciseId/edit` | Form sửa, version/conflict, xác nhận thay đổi/rời form | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R10 | `/exercises/:exerciseId` | Chi tiết/usage; dialog kích hoạt, lưu trữ, quản lý bài thay thế chuẩn | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R11 | `/nutrition/catalog` | Danh sách/tìm kiếm; form thực phẩm/revision/dinh dưỡng/khẩu phần; xác nhận native khi công bố/retire/sửa published; reset/null-vs-zero | U0; blocker native-confirm cũ cần kiểm lại khả năng khi được giao | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R12 | `/knowledge` | Danh sách/phân trang; form import bundle; provenance/readiness | U0; tham chiếu H1 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R13 | `/knowledge/:documentId` | Nguồn/phiên bản; dialog review/publish/archive, step-up; committed/readback-pending, denied cache | ADM216-01: đã sửa source; H1 tách các phần đã kiểm/chưa kiểm | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R14 | `/ai/operations` | Danh sách lượt AI, bộ lọc/phân trang, link cấu hình | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R15 | `/ai/runs/:runId` | Trạng thái thực thi, model/prompt, token/telemetry, validation, nguồn trích dẫn; chỉ đọc | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R16 | `/support-cases` | Danh sách/lọc; modal tạo phiếu hỗ trợ | B1-08: chỉ thay caller UserSelect; redesign G-Cases chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI PASS picker |
| R17 | `/support-cases/:caseId` | Chi tiết, phân công, đổi trạng thái, note/timestamp/lịch sử; điều hướng correction | B1-08: chỉ thay caller chọn Admin; redesign G-Cases chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI CHƯA KIỂM caller riêng |
| R18 | `/moderation-cases` | Danh sách/filter trạng thái; modal tạo case USER | ADM216-02 giữ nguyên; B1-08 caller UserSelect; redesign chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI CHƯA KIỂM caller riêng |
| R19 | `/moderation-cases/:caseId` | Lịch sử actor/target; form quyết định/step-up, NO_ACTION; trạng thái/resolution, terminal/error/focus | ADM216-02/03: xem H1; computed contrast/focus còn thiếu bằng chứng UI | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R20 | `/privileged-access` | Danh sách/quyền hiệu lực; modal yêu cầu quyền, scope/expiry/reason; thu hồi | B1-08: chỉ caller UserSelect/ManagedDialog; redesign chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI CHƯA KIỂM caller riêng |
| R21 | `/data-corrections` | Danh sách/filter; modal chi tiết before/after/validation/audit | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R22 | `/data-corrections/new` | Form correction, preview, before/after, apply/step-up/result/error/conflict | B1-08: chỉ USER_PROFILE UserSelect, giữ preview/apply; G-Correction chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI CHƯA KIỂM caller riêng |
| R23 | `/audit-logs` | Danh sách/filter/phân trang; modal chi tiết audit chỉ đọc | Chỉ aria-label + ManagedDialog shared; redesign G-Audit chưa giao | 1 — caller chung | TỰ ĐỘNG PASS / UI CHƯA KIỂM caller riêng |
| R24 | `/operations` | Redirect sang `/operations/jobs` | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R25 | `/operations/health` | Sức khỏe tích hợp; UP/DOWN/UNKNOWN/partial, thời điểm đọc | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R26 | `/operations/jobs` | Tác vụ nền, trạng thái/filter/phân trang, nguồn dữ liệu; không dựng command retry/cancel chưa có contract | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R27 | `/operations/deliveries` | Giao thông báo, trạng thái/lần thử/phân trang; giữ riêng tư recipient/device/content | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R28 | `/operations/media` | Tổng hợp quét media và missing/error; không suy quyền đọc binary | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R29 | `/configuration` | F01, dialog xác nhận/reason/step-up, expected-state conflict, audit | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| R30 | `*` và `/operations/:kind` không hợp lệ | Fallback redirect / state nguồn không hợp lệ; không suy có route sản phẩm mới | U0 | CHƯA GIAO | CHƯA KIỂM / CHƯA KIỂM |
| S01 | Shell dùng chung | Navigation desktop/mobile, menu tài khoản/logout, banner privileged access, permission denied/session, focus/keyboard, loading/error/empty | B1-09–17: shared states/formatters/modal/focus/scroll/picker | 1 | TỰ ĐỘNG PASS / UI PASS đại diện |

Khi một đợt được giao, ghi rõ route/modal/state nào được chọn, gắn finding có bằng chứng vào cột vấn đề và cập nhật đúng các hàng đó. Không tự chuyển các hàng khác sang “đang làm”.
## H1 — Bằng chứng trước quy trình đợt mới: ADM216

Đây là ghi nhận lịch sử từ báo cáo đã có, **không phải kiểm lại trong lượt khởi tạo** và không tự được tính là đợt UX mới hoàn thành.

- Source cuối: `6a9e36187296de36311a6ce448c42e3ca5d03338`. Browser đã thao tác trên bản sửa đầu `45bd44f6f3a163f40435c96b08c2d1eb1540530e`; guard denied-read/cache bổ sung ở head cuối chỉ có kiểm tự động/API tại lượt đó.
- Tệp thay đổi của công việc cũ: xem [manifest 20 tệp](../../qa-reports/20261204-admin-findings-1796353292999/changed-files-final.txt). Không stage/commit lại các thay đổi cũ.
- Evidence: [báo cáo cũ](../../qa-reports/20261204-admin-findings-1796353292999/RESULT.md), [test summary](../../qa-reports/20261204-admin-findings-1796353292999/automated-summary.json), [timeline Browser](../../qa-reports/20261204-admin-findings-1796353292999/browser-observed-timeline.json), [CI đúng head](../../qa-reports/20261204-admin-findings-1796353292999/ci-final.json), [source/runtime](../../qa-reports/20261204-admin-findings-1796353292999/SOURCE-RUNTIME.json). Các đường dẫn này trỏ tới thư mục QA ngoài worktree; không ghi đè evidence cũ.

| Finding | Đã kiểm tự động/API trước đây | Đã thao tác UI trước đây | Bị chặn / chưa kiểm UI |
|---|---|---|---|
| ADM216-01 | Empty 200/204, JSON-required, invalidation/readback và denied cache; audit không lặp | Review/publish/archive empty 200, ACTIVE không reload, GET503 sau archive rồi GET-only recovery | Browser guard 401/403 ở head cuối chưa chạy |
| ADM216-02 | Field/enum/transition; note tiếng Việt; đóng case giữ timestamp/history; permission/step-up | NO_ACTION giữ OPEN; IN_REVIEW không note; RESOLVED có note | Browser CLOSED/reload và matrix cuối chưa hoàn tất; API cleanup không phải UI PASS |
| ADM216-03 | Semantic token/label; source contrast tính 4,912:1 | AX đọc tên “Trạng thái mới” | Chưa đo computed contrast, keyboard/focus và moderation viewport matrix cuối |

Lệnh/kết quả lịch sử (không chạy lại trong lượt khởi tạo):

| Lệnh / kiểm tra | Kết quả đã ghi | Giới hạn |
|---|---|---|
| `npm test -- --maxWorkers=1 --reporter=dot` tại `apps/admin-web` | 27 suite / 189 test PASS | Không thay UI acceptance |
| `./mvnw.cmd -B '-DargLine=-Xmx384m -XX:+UseSerialGC' '-Dtest=AdminSupportModerationAuditIntegrationTest,ContentManagementIntegrationTest' test` | 34 test PASS | Test DB riêng, không phải Browser |
| `npm run build:admin`, `npm run lint:admin`, `node ../devb-gymstar-v310-integration/node_modules/@redocly/cli/bin/cli.js lint contracts/openapi/openapi.yaml`, `npm run validate:ux-docs` tại worktree | PASS | Build/typecheck không chứng minh UX hoàn tất |
| CI run `47262036258` trên head `6a9e361…` | 6/6 job SUCCESS; Backend 2.276 test, 0 failure/error, **5 SKIP** | 5 SKIP giữ riêng, không tính PASS |

Ảnh lịch sử: [Knowledge ACTIVE 1440](../../qa-reports/20261204-admin-findings-1796353292999/knowledge-published-1440.jpg), [readback lỗi sau commit](../../qa-reports/20261204-admin-findings-1796353292999/knowledge-committed-readback-error-1440.jpg); `knowledge-archived-{1440,1280,1024,768,390}.jpg` cùng thư mục. Không có ảnh chứng minh computed contrast/focus cuối.

Blocker Browser trước đây: “Local browser access is unavailable for this chat”. **Chưa kiểm lại khả năng Browser trong lượt này**; không mặc định blocker vẫn còn hoặc đã được gỡ. Logout/tab/viewport cleanup cuối lượt cũ chưa xác minh.

Các gap lịch sử về expiry/revocation, mất quyền, correction scope/stale/replay/concurrency, Knowledge hash/review/replay, F01 lost-response, nutrition lifecycle/history/race, user/Trainer/certificate/exercise/support và full accessibility vẫn giữ nguyên cho tới khi có bằng chứng mới. Không tự mở các gap đó thành phạm vi đợt hiện tại.

## Nhật ký khởi tạo hồ sơ — 04/12/2026

| Mục | Ghi nhận |
|---|---|
| Phạm vi được yêu cầu | Lập checklist duy nhất và áp dụng nguyên tắc làm theo từng đợt; chưa có danh sách route/vấn đề của đợt mới |
| HEAD | `6a9e36187296de36311a6ce448c42e3ca5d03338` |
| Thay đổi có sẵn | Working tree sạch trước thao tác |
| Tệp thay đổi | Chỉ `docs/admin-ux-progress.md` |
| Đọc/đối chiếu | AGENTS; core/UI/Admin Web/governance; router, form/modal source; báo cáo/evidence ADM216 cũ |
| Lệnh kiểm | `git status --short`, `git branch --show-current`, `git rev-parse HEAD`, tìm route/modal bằng `rg`, `git diff --check`; kiểm tệp UTF-8 và inventory |
| Kết quả | UTF-8/whitespace đạt; 31 ID inventory không trùng; các link evidence tồn tại; `git status` chỉ có tệp checklist mới. Chưa sửa app, chưa chạy lại test sản phẩm |
| UI / ảnh mới | CHƯA KIỂM / không có ảnh mới; lượt này chỉ sửa tài liệu |
| Còn thiếu | Phạm vi owner giao cho đợt hiện tại |
| Git / runtime / dữ liệu | Không stage/commit/push/deploy, đổi runtime, sửa Word hoặc ghi dữ liệu |

## Mẫu ghi cho mỗi đợt được giao

Chỉ điền bản ghi mới khi owner đã giao phạm vi; mẫu này không tự tạo đợt tiếp theo.

1. **Đợt / ngày / phạm vi owner giao:** route, màn con/modal/state, tiêu chí nghiệm thu và phần ngoài phạm vi.
2. **Trước sửa:** branch, HEAD, working tree; thay đổi người dùng cần giữ; hướng dẫn đã đọc.
3. **Vấn đề đã xác minh:** repro, thông tin nghiệp vụ/nguồn/quyền liên quan, ảnh trước sửa nếu có; tách giả thuyết khỏi finding.
4. **Đã sửa:** tệp, hành vi mới, quyết định contract/lifecycle/compatibility nếu bị ảnh hưởng; cập nhật hàng inventory tương ứng.
5. **Tự động:** lệnh chính xác, HEAD/source delta, PASS/FAIL/SKIP và log; không cộng các lượt overlap.
6. **UI:** runtime/source/actor, route/state, bước đã thao tác, viewport thực, ảnh; PASS/FAIL/MỘT PHẦN riêng từng ca.
7. **Bị chặn / chưa kiểm:** blocker cụ thể, thời điểm, phần độc lập đã tiếp tục; không nâng trạng thái bằng build/API.
8. **Preservation / cleanup:** quyền/audit/version/history/provenance, fixture có thay đổi; chỉ dọn session/resource chắc chắn do mình tạo.
9. **Bàn giao:** đã sửa gì, kết quả thực tế, phần chưa kiểm, hướng dẫn owner thao tác ngắn gọn; dừng sau đợt này. Không tự commit/push/deploy.

## Tệp thay đổi đợt 1

Danh sách đầy đủ từ working tree; snapshot/hash trong source-manifest.json của evidence. Thay đổi duy nhất có sẵn trước đợt là checklist chưa được theo dõi; các tệp còn lại là thay đổi đợt 1.

- `apps/admin-web/src/components/AdminActionDialog.tsx`
- `apps/admin-web/src/components/AdminFoundation.test.tsx`
- `apps/admin-web/src/components/ConfirmationDialog.tsx`
- `apps/admin-web/src/components/ManagedDialog.tsx`
- `apps/admin-web/src/components/QueryErrorPanel.tsx`
- `apps/admin-web/src/components/README.md`
- `apps/admin-web/src/components/StatePanel.tsx`
- `apps/admin-web/src/components/TechnicalDetails.tsx`
- `apps/admin-web/src/components/UserSelect.tsx`
- `apps/admin-web/src/components/adminErrors.ts`
- `apps/admin-web/src/components/adminPresentation.ts`
- `apps/admin-web/src/components/dialogFocus.ts`
- `apps/admin-web/src/features/audit/AuditLogListPage.tsx`
- `apps/admin-web/src/features/auth/ProtectedRoute.tsx`
- `apps/admin-web/src/features/dashboard/DashboardPage.tsx`
- `apps/admin-web/src/features/data-correction/DataCorrectionEditorPage.test.tsx`
- `apps/admin-web/src/features/data-correction/DataCorrectionEditorPage.tsx`
- `apps/admin-web/src/features/exercise/exercisePresentation.ts`
- `apps/admin-web/src/features/moderation/ModerationCaseListPage.tsx`
- `apps/admin-web/src/features/moderation/ModerationControls.test.tsx`
- `apps/admin-web/src/features/privileged-access/PrivilegedAccessPage.tsx`
- `apps/admin-web/src/features/support/SupportCaseDetailPage.tsx`
- `apps/admin-web/src/features/support/SupportCaseListPage.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerApplicationDetailPage.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerApplicationListPage.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerApplicationPages.test.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerApplicationResilience.test.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerDocumentPreview.test.tsx`
- `apps/admin-web/src/features/trainer-applications/TrainerDocumentPreview.tsx`
- `apps/admin-web/src/features/users/UserDetailPage.tsx`
- `apps/admin-web/src/features/users/UserListPage.tsx`
- `apps/admin-web/src/features/users/UserPages.test.tsx`
- `apps/admin-web/src/index.css`
- `apps/admin-web/src/services/trainerApplicationApi.ts`
- `apps/admin-web/src/types/trainerApplication.ts`
- `contracts/openapi/openapi.yaml`
- `docs/06-ui-ux/component-specifications.md`
- `docs/admin-ux-progress.md`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/AdminTrainerApplicationController.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/dto/AdminTrainerApplicationHistoryResponse.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/in/web/dto/AdminTrainerApplicationResponse.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/adapter/out/persistence/TrainerApplicationPersistenceAdapter.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/port/in/GetAdminTrainerApplicationDetailUseCase.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/port/out/TrainerApplicationPort.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/application/service/AdminTrainerVerificationService.java`
- `services/backend/src/main/java/com/fitnesscoaching/platform/modules/trainer/domain/TrainerApplicationHistory.java`
- `services/backend/src/test/java/com/fitnesscoaching/platform/AdminTrainerApplicationIntegrationTest.java`
- `services/backend/src/test/java/com/fitnesscoaching/platform/modules/trainer/application/service/AdminTrainerVerificationServiceUnitTest.java`
